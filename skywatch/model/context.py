"""The past windows' summaries, related over time."""
import torch
from torch import nn

from skywatch.data.window import CONTEXT
from skywatch.model.blocks import Transformer


class ContextEncoder(nn.Module):
    def __init__(self, cfg: dict, n_windows: int):
        super().__init__()
        d = cfg["window"]["dim"]
        self.index = nn.Parameter(torch.randn(n_windows, 1, d) * 0.02)
        self.slot = nn.Parameter(torch.randn(1, cfg["window"]["summary_tokens"], d) * 0.02)
        self.clock = nn.Sequential(nn.Linear(len(CONTEXT), d), nn.GELU(), nn.Linear(d, d))
        self.body = Transformer(d, cfg["context"]["layers"], cfg["context"]["heads"], cfg["mlp_ratio"])

    def forward(self, summary: torch.Tensor, clock: torch.Tensor) -> torch.Tensor:
        """summary [B, K, S, dim], clock [B, K, 5] -> [B, K*S, dim]."""
        return self.body((summary + self.index + self.slot + self.clock(clock)[:, :, None]).flatten(1, 2))
