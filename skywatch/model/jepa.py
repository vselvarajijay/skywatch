"""The whole model: online encoder, context encoder, predictor, and the EMA target encoder."""
from __future__ import annotations

import torch
from torch import nn
from torch.nn import functional as fn

from skywatch.data.window import F
from skywatch.model import ema
from skywatch.model.blocks import Block, init_weights
from skywatch.model.context import ContextEncoder
from skywatch.model.forecast import Forecaster, Heads
from skywatch.data.forecast import HORIZONS_MIN
from skywatch.model.predictor import Predictor
from skywatch.model.window_encoder import WindowEncoder

PER_WINDOW = ("tokens", "mask", "state", "airport", "category", "weather", "apt_geo", "apt_mask")
WHERE = [F[f] for f in ("x_km", "y_km", "alt_kft", "apt_e", "apt_n")]


def windows(b: dict, sl: slice) -> dict:
    """Windows sl of each sample, with sample and window axes merged."""
    return {k: b[k][:, sl].flatten(0, 1) for k in PER_WINDOW}


def first_seen(tokens: torch.Tensor) -> torch.Tensor:
    """[B, N, 5]: where each aircraft was at its first valid step."""
    i = (tokens[..., F["valid"]] > 0).to(torch.uint8).argmax(-1)
    return tokens[..., WHERE].gather(2, i[..., None, None].expand(-1, -1, 1, len(WHERE))).squeeze(2)


def choose_hidden(where: torch.Tensor, airport: torch.Tensor, mask: torch.Tensor, fraction: tuple[float, float],
                  random_share: float, g: torch.Generator) -> torch.Tensor:
    """[B, N] true for the aircraft to hide: 30-50% of each window. Mostly one contiguous block, either the
    neighbourhood of a random aircraft or a wedge of sky around an airport, else scattered."""
    B, N = mask.shape
    dev = mask.device
    noise = torch.rand(B, N, device=dev, generator=g)
    anchor = noise.masked_fill(~mask, -1).argmax(1)
    xy, rel = where[..., :2], where[..., 3:5]
    near = (xy - xy[torch.arange(B, device=dev), anchor][:, None]).norm(dim=-1)
    bearing = torch.atan2(rel[..., 0], rel[..., 1])
    off = (bearing - bearing[torch.arange(B, device=dev), anchor][:, None] + torch.pi) % (2 * torch.pi) - torch.pi
    same = airport == airport[torch.arange(B, device=dev), anchor][:, None]
    wedge = off.abs() + (~same) * 10.0
    kind = torch.rand(B, 1, device=dev, generator=g)
    score = torch.where(kind < random_share, noise, torch.where(kind < (1 + random_share) / 2, near, wedge))
    rank = score.masked_fill(~mask, torch.inf).argsort(1).argsort(1)
    frac = fraction[0] + (fraction[1] - fraction[0]) * torch.rand(B, 1, device=dev, generator=g)
    n = mask.sum(1, keepdim=True)
    return mask & (rank < (n * frac).round()) & (n > 1)


class JEPA(nn.Module):
    def __init__(self, cfg: dict, steps: int, airports: int, context: int, horizons: int):
        super().__init__()
        self.K = context
        self.online = WindowEncoder(cfg, steps, airports)
        self.context = ContextEncoder(cfg, context)
        self.predictor = Predictor(cfg, horizons)
        if self.online.patched:
            cfg = {**cfg, "tokenizer": {**cfg["tokenizer"], "n_patches": self.online.tokenizer.n_patches}}
        on = cfg.get("forecast") or {}
        self.forecaster = Forecaster(cfg) if on.get("enabled") else None
        self.heads = Heads(cfg)  # each part switchable
        if (self.forecaster is not None or self.heads.state is not None) and not self.online.patched:
            raise ValueError("the forecast and the decoding heads need the patch tokenizer")
        if any(h is not None for h in (self.heads.future, self.heads.mixture, self.heads.outcome)) and self.forecaster is None:
            raise ValueError("the future, mixture and outcome heads read the forecaster")
        self.apply(init_weights)
        self.target = ema.make_target(self.online)
        # Running mean of each forecast horizon's loss; the loss is divided by it.
        self.register_buffer("fc_scale", torch.ones(len(HORIZONS_MIN)))
        self.register_buffer("fc_seen", torch.zeros((), dtype=torch.long))

    def compile_parts(self) -> None:
        """Compile each transformer block in place; parameter names, and so checkpoints, stay the same.

        One block at a time on purpose. Compiling the tokenizer as a whole gave a non-finite gradient for
        its last norm (torch 2.14, aarch64) where eager is fine; test_compiled_gradients guards this."""
        for m in self.modules():
            if isinstance(m, Block):
                m.compile(dynamic=True)

    def encode(self, enc: WindowEncoder, b: dict) -> tuple[torch.Tensor, torch.Tensor]:
        return enc(enc.tokenize(b), b["mask"], b["weather"], b["apt_geo"], b["apt_mask"])

    def forward(self, b: dict, hide: tuple[float, float], random_share: float, g: torch.Generator) -> dict:
        """Predictions and (LayerNorm-ed, gradient-free) targets for both objectives."""
        B, K = b["mask"].shape[0], self.K
        past = windows(b, slice(0, K))
        per_aircraft = self.forecaster is not None or self.heads.state is not None
        if per_aircraft:
            tok, patches, pvalid = self.online.tokenize_patches(past)
        else:
            tok = self.online.tokenize(past)
        summary, air = self.online(tok, past["mask"], past["weather"], past["apt_geo"], past["apt_mask"])
        ctx = self.context(summary.unflatten(0, (B, K)), b["context"][:, :K])
        future = self.predictor.future(ctx)

        last = windows(b, slice(K - 1, K))
        where = first_seen(last["tokens"])
        hidden = choose_hidden(where, last["airport"], last["mask"], hide, random_share, g)
        visible = last["mask"] & ~hidden
        s, a = self.online(tok.unflatten(0, (B, K))[:, -1], visible, last["weather"], last["apt_geo"], last["apt_mask"])
        seen = torch.cat([s, a], 1)
        planes = self.predictor.aircraft(seen, torch.cat([visible.new_ones(s.shape[:2]), visible], 1), where, hidden)

        with torch.no_grad():
            ts, ta = self.encode(self.target, windows(b, slice(K - 1, None)))
            ts = ts.float().unflatten(0, (B, -1))
            ta = ta.unflatten(0, (B, -1))[:, 0].float()
            norm = lambda t: fn.layer_norm(t, t.shape[-1:])
        out = {"future": future.float(), "future_target": norm(ts[:, 1:]), "now_target": norm(ts[:, :1]), "planes": planes.float(),
               "planes_target": norm(ta), "hidden": hidden, "summary": summary.float(), "target_summary": ts}
        if per_aircraft:
            out |= self.aircraft_outputs(b, summary.unflatten(0, (B, K))[:, -1], air.unflatten(0, (B, K))[:, -1],
                                         patches.unflatten(0, (B, K))[:, -1], pvalid.unflatten(0, (B, K))[:, -1])
        return out

    def aircraft_outputs(self, b: dict, summary, air, patches, pvalid) -> dict:
        """Forecast and heads for every aircraft of the last past window, flattened to [M, ...] (sel [B, N])."""
        K = self.K
        sel = b["mask"][:, K - 1]
        bi = sel.nonzero()[:, 0]
        ph, pv, at = patches[sel], pvalid[sel], air[sel]
        o = {"sel": sel, "mixture_horizons": self.heads.mixture_horizons}
        o["patch_tokens"], o["patch_valid"] = ph, pv
        if self.heads.state is not None:
            o["state_pred"] = self.heads.state(torch.cat([self.online.tokenizer.latest(ph, pv), at], -1)).float()
        if self.forecaster is not None:
            pred, hid = self.forecaster(ph, pv, at, summary[bi])
            idx = torch.tensor([m - 1 for m in HORIZONS_MIN], device=ph.device)
            with torch.no_grad():
                tp, tv = self.target.tokenizer.patches(b["fut_tokens"][sel])
                o["fc_target"] = fn.layer_norm(tp[:, idx].float(), tp.shape[-1:])
                o["fc_valid"] = tv[:, idx] & b["fut_has"][sel][:, None]
            o["fc_pred"] = pred.float()
            if not self.training:
                # Two trivial guesses the forecast must beat: the aircraft's last past patch token (EMA tokenizer,
                # as the targets) at every horizon, and the average target token of the batch.
                with torch.no_grad():
                    cp, cv = self.target.tokenizer.patches(b["tokens"][:, K - 1][sel])
                    o["fc_last_guess"] = fn.layer_norm(self.target.tokenizer.latest(cp, cv).float(), cp.shape[-1:])
            if self.heads.future is not None:
                o["future_state_pred"] = self.heads.future(hid).float()
            if self.heads.mixture is not None:
                o["mixture_pred"] = self.heads.mixture(hid[:, self.heads.mixture_horizons]).float()
            if self.heads.outcome is not None:
                o["outcome_pred"] = self.heads.outcome(hid).float()
        return o

    @torch.no_grad()
    def embed(self, b: dict) -> dict:
        """Frozen features for the probes: every window's embedding, the context, the predicted future."""
        B, K = b["mask"].shape[0], self.K
        s, _ = self.encode(self.target, windows(b, slice(0, None)))
        o, _ = self.encode(self.online, windows(b, slice(0, K)))
        ctx = self.context(o.unflatten(0, (B, K)), b["context"][:, :K])
        return {"window": s.float().unflatten(0, (B, -1)).mean(2), "context": ctx.float().unflatten(1, (K, -1))[:, -1].mean(1),
                "predicted": self.predictor.future(ctx).float().mean(2),
                "window_normed": fn.layer_norm(s.float(), s.shape[-1:]).unflatten(0, (B, -1)).mean(2)}


def parameter_counts(m: JEPA) -> dict[str, float]:
    n = {k: sum(p.numel() for p in v.parameters()) / 1e6 for k, v in
         {"tokenizer": m.online.tokenizer, "window encoder": m.online, "context encoder": m.context, "predictor": m.predictor,
          "forecaster": m.forecaster or torch.nn.Module(), "heads": m.heads, "target (EMA copy)": m.target}.items()}
    n["window encoder"] -= n["tokenizer"]
    n["trained"] = sum(p.numel() for p in m.parameters() if p.requires_grad) / 1e6
    return {k: round(v, 2) for k, v in n.items()}


def load_weights(model: JEPA, state: dict) -> None:
    """Load a checkpoint; one from before the physics experiments lacks only the forecast loss scale buffers."""
    missing, unexpected = model.load_state_dict(state, strict=False)
    if unexpected or set(missing) - {"fc_scale", "fc_seen"}:
        raise RuntimeError(f"checkpoint does not fit the model: missing {missing}, unexpected {unexpected}")
