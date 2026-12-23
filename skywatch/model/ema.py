"""The target encoder: a slow-moving average of the online one."""
import copy
import math

import torch
from torch import nn


def make_target(online: nn.Module) -> nn.Module:
    return copy.deepcopy(online).requires_grad_(False).eval()


def momentum(step: int, steps: int, start: float, end: float) -> float:
    """Cosine from start to end over training."""
    return end - (end - start) * (math.cos(math.pi * min(1.0, step / steps)) + 1) / 2


@torch.no_grad()
def update(target: nn.Module, online: nn.Module, m: float) -> None:
    t, o = list(target.parameters()), list(online.parameters())
    torch._foreach_lerp_(t, o, 1.0 - m)
    for a, b in zip(target.buffers(), online.buffers()):
        a.copy_(b)
