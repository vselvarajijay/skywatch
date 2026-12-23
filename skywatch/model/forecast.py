"""Per-aircraft forecast in embedding space and the small physical decoding heads.

Forecaster: for each aircraft heard in the last past window, a short transformer over its own patch tokens,
its token from the set transformer (which has seen the other aircraft and the weather), the window's summary
tokens and one query per horizon. Each query predicts the target encoder's patch token for that aircraft at
that horizon. Everything it reads is from before the cutoff.

Heads (one hidden layer each):
  state     context tokens -> the aircraft's state at the cutoff
  future    each predicted horizon -> state then, position and altitude as corrections to dead reckoning
  mixture   at the mixture horizons -> K possible positions with probabilities
  outcome   each predicted horizon -> airborne in the area, on the ground, left, lost coverage
"""
from __future__ import annotations

import math

import torch
from torch import nn

from skywatch.data.forecast import HORIZONS_MIN, OUTCOMES, STATE
from skywatch.model.blocks import Transformer


def head(i: int, o: int, hidden: int = 256) -> nn.Module:
    return nn.Sequential(nn.Linear(i, hidden), nn.GELU(), nn.Linear(hidden, o))


class Forecaster(nn.Module):
    def __init__(self, cfg: dict):
        super().__init__()
        d, t, f = cfg["window"]["dim"], cfg["tokenizer"]["dim"], cfg["forecast"]
        p = f["dim"]
        self.patch_in, self.token_in, self.summary_in = nn.Linear(t, p), nn.Linear(d, p), nn.Linear(d, p)
        n_patches = cfg["tokenizer"]["n_patches"]
        self.patch_pos = nn.Parameter(torch.randn(n_patches, p) * 0.02)
        self.horizon = nn.Parameter(torch.randn(len(HORIZONS_MIN), p) * 0.02)
        self.kind = nn.Parameter(torch.randn(3, p) * 0.02)       # aircraft token, summary token, query
        self.body = Transformer(p, f["layers"], f["heads"], cfg["mlp_ratio"])
        self.out = nn.Linear(p, t)

    def forward(self, patches, patch_valid, token, summary) -> tuple[torch.Tensor, torch.Tensor]:
        """patches [M, P, t], patch_valid [M, P], token [M, d], summary [M, S, d] -> predicted target patch
        tokens [M, H, t] and the hidden states the heads read [M, H, p]."""
        M, P = patch_valid.shape
        H = self.horizon.shape[0]
        x = torch.cat([self.patch_in(patches) + self.patch_pos, (self.token_in(token) + self.kind[0])[:, None],
                       self.summary_in(summary) + self.kind[1], (self.horizon + self.kind[2]).expand(M, -1, -1)], 1)
        keep = torch.cat([patch_valid, patch_valid.new_ones(M, 1 + summary.shape[1] + H)], 1)
        h = self.body(x, keep)[:, -H:]
        return self.out(h), h


class Heads(nn.Module):
    def __init__(self, cfg: dict):
        super().__init__()
        d, t, f = cfg["window"]["dim"], cfg["tokenizer"]["dim"], cfg.get("forecast") or {}
        on = cfg.get("heads") or {}
        p = f.get("dim", 0)
        self.k = on.get("mixture_components", 5)
        self.mixture_horizons = [HORIZONS_MIN.index(m) for m in on.get("mixture_horizons", (5, 10, 15))]
        self.state = head(t + d, len(STATE)) if on.get("state") else None
        self.future = head(p, len(STATE)) if on.get("future") else None
        self.mixture = head(p, self.k * 4) if on.get("mixture") else None
        self.outcome = head(p, len(OUTCOMES)) if on.get("outcome") else None


def mixture_nll(params: torch.Tensor, target: torch.Tensor) -> torch.Tensor:
    """params [..., K*4] (mean x, mean y, log sigma, logit per component), target [..., 2] -> NLL [...].
    Isotropic 2-D Gaussians, in the scaled units the caller chose."""
    p = params.unflatten(-1, (-1, 4))
    mu, log_s, logit = p[..., :2], p[..., 2].clamp(-4, 3), p[..., 3]
    d2 = ((target[..., None, :] - mu) ** 2).sum(-1)
    log_n = -d2 / (2 * torch.exp(2 * log_s)) - 2 * log_s - math.log(2 * math.pi)
    return -torch.logsumexp(logit.log_softmax(-1) + log_n, -1)
