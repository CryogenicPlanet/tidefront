"""One global encoder per board, shared ship/port scorer and three output heads."""

import numpy as np
import torch
from torch import nn
from exchange import decode


def encode(frames):
    b = len(frames)
    n = max(1, max(len(f["ids"]) for f in frames))
    m = max(1, max(len(f["tiles"]) for f in frames))
    pairs = np.zeros((b, n, m, 18), dtype=np.float32)
    mask = np.zeros((b, n, m), dtype=bool)
    for i, f in enumerate(frames):
        k, p = len(f["ids"]), len(f["tiles"])
        if k and p:
            pairs[i, :k, :p] = f["pairs"]
            mask[i, :k, :p] = True
    return (
        torch.tensor([f["global"] for f in frames], dtype=torch.float32),
        torch.from_numpy(pairs),
        torch.from_numpy(mask),
    )


class Fleet(nn.Module):
    def __init__(self, width, coordinated=False, swaps=False):
        self.swaps = swaps
        self.coordinated = coordinated
        super().__init__()
        self.width = width
        self.pair = nn.Sequential(
            nn.Linear(18, 48), nn.SiLU(), nn.Linear(48, 32), nn.SiLU()
        )
        self.trunk = nn.Sequential(
            nn.Linear(44, width),
            nn.SiLU(),
            nn.Linear(width, width),
            nn.SiLU(),
            nn.Linear(width, 32),
            nn.SiLU(),
        )
        self.port = nn.Sequential(nn.Linear(64, 32), nn.SiLU(), nn.Linear(32, 1))
        self.delegate = nn.Linear(64, 1)
        self.value = nn.Linear(32, 1)
        self.forecast = nn.Sequential(
            nn.Linear(32 + 18, 64), nn.SiLU(), nn.Linear(64, 2)
        )

    def forward(self, state, pairs, mask):
        h = self.pair(pairs) * mask.unsqueeze(-1)
        ships = h.sum(2) / mask.sum(2, keepdim=True).clamp(min=1)
        pooled = ships.sum(1) / mask.any(2).sum(1, keepdim=True).clamp(min=1)
        z = self.trunk(torch.cat([state, pooled], -1))
        scores = self.port(torch.cat([h, z[:, None, None].expand_as(h)], -1)).squeeze(
            -1
        )
        default = self.delegate(torch.cat([ships, z[:, None].expand_as(ships)], -1))
        logits = torch.cat([default, scores.masked_fill(~mask, -1e8)], -1)
        return logits, self.value(z).squeeze(-1).tanh(), z

    def predict(self, z, pairs, choices):
        # Each candidate plan is a set of directed ship-to-port assignments.
        # Zero / unused uses the baseline, encoded as an empty assignment.
        chosen = pairs.gather(
            2, (choices - 1).clamp(min=0)[..., None, None].expand(-1, -1, 1, 18)
        ).squeeze(2)
        pooled = (chosen * (choices > 0).unsqueeze(-1)).sum(1) / 6
        return self.forecast(torch.cat([z, pooled], -1))


def load(path):
    ck = torch.load(path, map_location="cpu", weights_only=True)
    net = Fleet(ck["width"], ck.get("coordinated", False), ck.get("swaps", False))
    net.load_state_dict(ck["weights"])
    return net.eval()


def save(net, path):
    temp = path.with_suffix(".tmp")
    torch.save(
        {
            "coordinated": net.coordinated,
            "swaps": net.swaps,
            "width": net.width,
            "weights": net.state_dict(),
        },
        temp,
    )
    temp.replace(path)


def allowed(pairs, logits):
    # Avoid sending ships to an uncontested friendly port or a distant
    # objective already covered by two closer destroyers.
    quiet = (pairs[..., 2] > 0) & (pairs[..., 6] == 0) & (pairs[..., 9] == 0)
    covered = (pairs[..., 17] >= 2 / 6) & (pairs[..., 14] == 0)
    return torch.cat(
        [logits[..., :1], logits[..., 1:].masked_fill(quiet | covered, -1e8)], -1
    )


def reservations(frames, ports):
    mask = torch.zeros((len(frames), ports + 1), dtype=torch.bool)
    for i, f in enumerate(frames):
        reserved = f.get("reserved", [])
        mask[i, 1 : 1 + len(reserved)] = torch.tensor(reserved, dtype=torch.bool)
    return mask


def replay_logits(logits, actions, reserved):
    # Teacher-force the same prefix used at sampling time for each ship.
    chosen = torch.nn.functional.one_hot(actions.clamp(min=0), logits.size(-1))
    previous = (chosen.cumsum(1) - chosen) > 0
    previous[..., 0] = False
    return logits.masked_fill(previous | reserved[:, None, :], -1e8)


def allocate(logits, active, reserved, sample):
    used = reserved.clone()
    result = []
    for j in range(logits.size(1)):
        scores = logits[:, j].masked_fill(used, -1e8)
        pick = (
            torch.distributions.Categorical(logits=scores).sample()
            if sample
            else scores.argmax(-1)
        )
        pick = pick.masked_fill(~active[:, j], 0)
        used.scatter_(1, pick[:, None], True)
        used[:, 0] = False
        result.append(pick)
    return torch.stack(result, 1)


def policy(net, sample=False, search=False):
    @torch.no_grad()
    def choose(frames):
        x = encode(frames)
        logits, _, z = net(*x)
        logits = allowed(x[1], logits)
        active = torch.zeros(logits.shape[:2], dtype=torch.bool)
        for i, f in enumerate(frames):
            active[i, : len(f["ids"])] = torch.tensor(f["eligible"], dtype=torch.bool)
        if net.coordinated:
            if search:
                raise ValueError("Forecast reranking cannot preserve reservations")
            if net.swaps:
                picks, _ = decode(logits, frames, sample)
            else:
                picks = allocate(
                    logits, active, reservations(frames, logits.size(-1) - 1), sample
                )
        elif sample:
            picks = torch.distributions.Categorical(logits=logits).sample()
        else:
            picks = logits.argmax(-1)
        if search:
            # Evaluate joint alternatives using the learned three-turn model.
            # Beam contains the greedy plan, fallback and top one-ship changes.
            top = logits.topk(2, dim=-1)
            candidates = [picks, torch.zeros_like(picks)]
            for j in range(picks.shape[1]):
                alt = picks.clone()
                alt[:, j] = torch.where(
                    top.values[:, j, 1] > -1e7, top.indices[:, j, 1], picks[:, j]
                )
                candidates.append(alt)
            plans = torch.stack(candidates).masked_fill(~active, 0)
            k, b, n = plans.shape
            future = net.predict(
                z.repeat(k, 1), x[1].repeat(k, 1, 1, 1), plans.reshape(k * b, n)
            ).reshape(k, b, 2)
            penalty = (plans != picks).logical_and(active).sum(-1) * 0.015
            score = future[..., 0] + future[..., 1] - penalty
            picks = plans[score.argmax(0), torch.arange(b)]
        return [
            row[: len(f["ids"])]
            for row, f in zip(picks.masked_fill(~active, 0).tolist(), frames)
        ]

    return choose
