"""Sequential ship-to-port assignment, shared by live sampling and PPO replay."""

import torch


def decode(logits, frames, sample=False, actions=None):
    b, n, p = logits.shape
    active = torch.zeros((b, n), dtype=torch.bool)
    defaults = torch.zeros((b, n), dtype=torch.long)
    used = torch.zeros((b, p), dtype=torch.bool)
    for i, f in enumerate(frames):
        k = len(f["ids"])
        active[i, :k] = torch.tensor(f["eligible"], dtype=torch.bool)
        defaults[i, :k] = torch.tensor(f["defaults"], dtype=torch.long)
        used[i, 1 : len(f["tiles"]) + 1] = torch.tensor(f["occupied"], dtype=torch.bool)
    # Preserve deliberately reinforced ports. Only unique destinations can trade.
    counts = torch.nn.functional.one_hot(defaults, p).sum(1)
    used |= counts > 1
    used[:, 0] = False
    picks = []
    rows = []
    for j in range(n):
        d = defaults[:, j].clone()
        busy = used.clone()
        later = defaults[:, j + 1 :]
        # Keep non-port courses and repeated or held objectives out of exchanges.
        immovable = (d == 0) | used.gather(1, d[:, None]).squeeze(1)
        busy.scatter_(1, later, busy.gather(1, later) | immovable[:, None])
        busy.scatter_(1, d[:, None], True)
        busy[:, 0] = False
        raw = logits[:, j]
        # The original teacher's score for the current assignment supports keep.
        keep = torch.logaddexp(
            raw[:, 0], raw.gather(1, d[:, None]).squeeze(1).masked_fill(d == 0, -1e8)
        )
        scores = torch.cat([keep[:, None], raw[:, 1:]], 1).masked_fill(busy, -1e8)
        rows.append(scores)
        if actions is not None:
            pick = actions[:, j].clamp(min=0)
        else:
            pick = (
                torch.distributions.Categorical(logits=scores).sample()
                if sample
                else scores.argmax(-1)
            )
        pick = pick.masked_fill(~active[:, j], 0)
        picks.append(pick)
        defaults[:, j + 1 :] = torch.where(
            (later == pick[:, None]) & (pick[:, None] > 0), d[:, None], later
        )
        used.scatter_(1, torch.where(pick > 0, pick, d)[:, None], True)
        used[:, 0] = False
    return torch.stack(picks, 1), torch.stack(rows, 1)
