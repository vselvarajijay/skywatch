"""A set of aircraft plus the weather to one window's embedding."""
import torch
from torch import nn

from skywatch.data import weather
from skywatch.data.dataset import APT_GEO
from skywatch.model.blocks import Transformer
from skywatch.model.tokenizer import PatchTokenizer, TrackTokenizer


class WindowEncoder(nn.Module):
    """Tokenizer and set transformer. The target encoder is an EMA copy of this whole module."""

    def __init__(self, cfg: dict, steps: int, airports: int):
        """airports: the number of weather slots (config.MAX_AIRPORTS); empty ones are masked."""
        super().__init__()
        w, d = cfg["window"], cfg["window"]["dim"]
        self.n_summary, self.use_weather = w["summary_tokens"], cfg["weather_tokens"]
        self.n_prefix = self.n_summary + (airports if self.use_weather else 0)
        tk = dict(cfg["tokenizer"])
        self.patched = tk.get("patch_steps") is not None      # time-patch tokens
        if not self.patched:
            tk.pop("patch_steps", None)
        self.tokenizer = (PatchTokenizer if self.patched else TrackTokenizer)(steps, d, **tk, mlp_ratio=cfg["mlp_ratio"])
        self.summary = nn.Parameter(torch.randn(self.n_summary, d) * 0.02)
        if self.use_weather:
            self.weather = nn.Sequential(nn.Linear(len(weather.FIELDS), d), nn.GELU(), nn.Linear(d, d))
            # Which airport a report is from, as where it is and what it is like, not as a learned identity.
            self.weather_airport = nn.Sequential(nn.Linear(len(APT_GEO), d), nn.GELU(), nn.Linear(d, d))
        self.body = Transformer(d, w["layers"], w["heads"], cfg["mlp_ratio"])

    def tokenize(self, b: dict) -> torch.Tensor:
        """[W, N, dim], zero where there is no aircraft. Only real aircraft go through the tokenizer."""
        m = b["mask"]
        t = self.tokenizer(b["tokens"][m], b["state"][m], b["airport"][m], b["category"][m])
        out = t.new_zeros(*m.shape, t.shape[-1])
        out[m] = t
        return out

    def tokenize_patches(self, b: dict) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        """As tokenize, plus each aircraft's patch tokens [W, N, P, tok_dim] and their validity [W, N, P]."""
        m = b["mask"]
        h, valid = self.tokenizer.patches(b["tokens"][m])
        t = self.tokenizer.pool(h, valid, b["state"][m], b["airport"][m], b["category"][m])
        out = t.new_zeros(*m.shape, t.shape[-1])
        out[m] = t
        ph = h.new_zeros(*m.shape, *h.shape[1:])
        ph[m] = h
        pv = valid.new_zeros(*m.shape, valid.shape[-1])
        pv[m] = valid
        return out, ph, pv

    def forward(self, tokens: torch.Tensor, keep: torch.Tensor, wx: torch.Tensor, apt_geo: torch.Tensor,
                apt_mask: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        """tokens [W, N, dim], keep [W, N], wx [W, airports, fields], apt_geo [W, airports, 4], apt_mask
        [W, airports] -> summary [W, S, dim], aircraft [W, N, dim]."""
        W = tokens.shape[0]
        pre, seen = [self.summary.expand(W, -1, -1).to(tokens.dtype)], [keep.new_ones(W, self.n_summary)]
        if self.use_weather:
            pre.append((self.weather(wx) + self.weather_airport(apt_geo)).to(tokens.dtype))
            seen.append(apt_mask)
        x = torch.cat([*pre, tokens], 1)
        x = self.body(x, torch.cat([*seen, keep], 1))
        return x[:, :self.n_summary], x[:, self.n_prefix:]
