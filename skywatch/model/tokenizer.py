"""One aircraft's 15 minutes (steps x features) to one token."""
import torch
from torch import nn

from skywatch.data.clean import CATEGORIES
from skywatch.data.window import FEATURES, NO_AIRPORT, STATES, F
from skywatch.model.blocks import Transformer


class TrackTokenizer(nn.Module):
    def __init__(self, steps: int, out_dim: int, dim: int, layers: int, heads: int, mlp_ratio: int):
        super().__init__()
        self.inp = nn.Linear(len(FEATURES), dim)
        self.pos = nn.Parameter(torch.randn(steps, dim) * 0.02)
        self.body = Transformer(dim, layers, heads, mlp_ratio)
        self.out = nn.Linear(dim, out_dim)
        self.state = nn.Embedding(len(STATES), out_dim)
        # Near a primary airport or not. Which one is not an input: that would not carry to unseen airports;
        # apt_e, apt_n and agl_kft say where the aircraft is relative to it.
        self.airport = nn.Embedding(2, out_dim)
        self.category = nn.Embedding(len(CATEGORIES), out_dim)
        self.drop_state = False

    def forward(self, x: torch.Tensor, state: torch.Tensor, airport: torch.Tensor, category: torch.Tensor) -> torch.Tensor:
        """x [M, steps, features], every row a real aircraft with at least one valid step."""
        valid = x[..., F["valid"]] > 0
        h = self.body(self.inp(x) + self.pos, valid)
        w = valid.unsqueeze(-1).to(h.dtype)
        h = (h * w).sum(1) / w.sum(1).clamp(min=1)
        e = self.state(state)
        e = e.mean(0, keepdim=True).expand_as(e) if self.drop_state else e
        return self.out(h) + e + self.airport((airport != NO_AIRPORT).long()) + self.category(category)


class PatchTokenizer(nn.Module):
    """One aircraft's 15 minutes as time patches (patch_steps grid steps each, 1 minute at 10 s), causal in time.

    Patch p sees only patches up to p, so its token holds nothing reported after the patch ends; forecast
    targets rely on this. patches() gives the patch tokens; pool() makes the one aircraft token the set
    transformer and the existing probes take: the latest valid patch token (where the aircraft is now,
    unblurred) beside a learned attention pool over all its valid patch tokens (how it got there).

    state_embedding: add the 6-way flight-phase label (enroute, approach, climbout, landed, took_off,
    surface; skywatch/data/window.py) to the token. It holds no position, altitude, speed or heading values; it
    is derived from them (on the ground at the start and end, climb over the window, within 15 nm and 6,000 ft
    of an airport). drop_state, set at evaluation only, replaces it by its mean over the batch."""

    def __init__(self, steps: int, out_dim: int, dim: int, layers: int, heads: int, mlp_ratio: int,
                 patch_steps: int, state_embedding: bool = True):
        super().__init__()
        if steps % patch_steps:
            raise ValueError(f"{steps} steps do not split into patches of {patch_steps}")
        self.patch_steps, self.n_patches, self.dim = patch_steps, steps // patch_steps, dim
        self.inp = nn.Linear(patch_steps * len(FEATURES), dim)
        self.pos = nn.Parameter(torch.randn(self.n_patches, dim) * 0.02)
        self.body = Transformer(dim, layers, heads, mlp_ratio)
        self.att = nn.Linear(dim, heads)                     # learned attention pool, one query per head
        self.heads = heads
        self.out = nn.Linear(2 * dim, out_dim)               # [latest valid patch, attention pool]
        self.state = nn.Embedding(len(STATES), out_dim) if state_embedding else None
        self.drop_state = False
        # Near a primary airport or not, as in TrackTokenizer: which one is not an input.
        self.airport = nn.Embedding(2, out_dim)
        self.category = nn.Embedding(len(CATEGORIES), out_dim)
        self.register_buffer("causal", torch.ones(self.n_patches, self.n_patches, dtype=torch.bool).tril(), persistent=False)

    def patches(self, x: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        """x [M, steps, features] -> tokens [M, P, dim], valid [M, P] (a patch with at least one valid step)."""
        M = x.shape[0]
        xp = x.reshape(M, self.n_patches, self.patch_steps, x.shape[-1])
        valid = (xp[..., F["valid"]] > 0).any(-1)
        # A query sees earlier valid patches and always itself, so no row of the mask is empty.
        eye = torch.eye(self.n_patches, dtype=torch.bool, device=x.device)
        mask = self.causal & (valid[:, None, :] | eye)
        h = self.body(self.inp(xp.flatten(2)) + self.pos, mask=mask[:, None])
        return h, valid

    @staticmethod
    def latest(h: torch.Tensor, valid: torch.Tensor) -> torch.Tensor:
        """[M, P, d] -> [M, d]: each aircraft's last valid patch token."""
        last = valid.shape[1] - 1 - valid.flip(1).to(torch.uint8).argmax(1)
        return h[torch.arange(len(h), device=h.device), last]

    def attend(self, h: torch.Tensor, valid: torch.Tensor) -> torch.Tensor:
        """Learned attention pool over the valid patches, per head on its slice of the channels."""
        M, P, d = h.shape
        a = self.att(h).float().masked_fill(~valid[..., None], -torch.inf).softmax(1).to(h.dtype)   # [M, P, heads]
        return (a[..., None] * h.view(M, P, self.heads, d // self.heads)).sum(1).flatten(1)

    def pool(self, h: torch.Tensor, valid: torch.Tensor, state, airport, category) -> torch.Tensor:
        t = self.out(torch.cat([self.latest(h, valid), self.attend(h, valid)], -1)) + self.airport((airport != NO_AIRPORT).long()) + self.category(category)
        if self.state is not None:
            e = self.state(state)
            t = t + (e.mean(0, keepdim=True).expand_as(e) if self.drop_state else e)
        return t

    def forward(self, x: torch.Tensor, state: torch.Tensor, airport: torch.Tensor, category: torch.Tensor) -> torch.Tensor:
        return self.pool(*self.patches(x), state, airport, category)
