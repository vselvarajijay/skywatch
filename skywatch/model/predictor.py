"""Narrow transformer that fills in embeddings it is asked about: future windows, or hidden aircraft."""
import torch
from torch import nn

from skywatch.model.blocks import Transformer

WHERE = 5      # x, y, altitude and airport-relative east/north at the aircraft's first report


class Predictor(nn.Module):
    def __init__(self, cfg: dict, horizons: int):
        super().__init__()
        d, p = cfg["window"]["dim"], cfg["predictor"]
        self.inp, self.out = nn.Linear(d, p["dim"]), nn.Linear(p["dim"], d)
        self.horizon = nn.Parameter(torch.randn(horizons, 1, p["dim"]) * 0.02)
        self.slot = nn.Parameter(torch.randn(1, cfg["window"]["summary_tokens"], p["dim"]) * 0.02)
        self.where = nn.Sequential(nn.Linear(WHERE, p["dim"]), nn.GELU(), nn.Linear(p["dim"], p["dim"]))
        self.hidden = nn.Parameter(torch.randn(p["dim"]) * 0.02)
        self.body = Transformer(p["dim"], p["layers"], p["heads"], cfg["mlp_ratio"])

    def future(self, context: torch.Tensor) -> torch.Tensor:
        """context [B, L, dim] -> [B, horizons, S, dim]."""
        B, L, _ = context.shape
        q = self.horizon + self.slot
        x = torch.cat([self.inp(context), q.flatten(0, 1).expand(B, -1, -1)], 1)
        return self.out(self.body(x)[:, L:]).unflatten(1, q.shape[:2])

    def aircraft(self, seen: torch.Tensor, keep: torch.Tensor, where: torch.Tensor, hidden: torch.Tensor) -> torch.Tensor:
        """Predict each hidden aircraft from the visible tokens and where it was first heard.

        seen [B, L, dim] with keep [B, L]; where [B, N, 5]; hidden [B, N] -> [B, N, dim]."""
        x = torch.cat([self.inp(seen), self.where(where) + self.hidden], 1)
        return self.out(self.body(x, torch.cat([keep, hidden], 1))[:, seen.shape[1]:])
