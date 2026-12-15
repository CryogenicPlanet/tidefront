"""Fixed paired comparisons with native CPU and the frozen heuristic."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import torch
from arena import practice
from net import load
from train import compete, report


def evaluate(checkpoint, specs, backbone, search):
    net = load(checkpoint) if checkpoint not in ("baseline", "control") else None

    def play(batch):
        return compete(
            net, batch, backbone, search=search, coordinated=checkpoint == "control"
        )

    with ThreadPoolExecutor(max_workers=6) as workers:
        logs = [
            game
            for group in workers.map(
                play, [specs[i : i + 8] for i in range(0, len(specs), 8)]
            )
            for game in group
        ]
    return report(
        f"{specs[0][1]}/{Path(checkpoint).stem}" + ("-search" if search else ""),
        specs,
        logs,
    )


if __name__ == "__main__":
    torch.set_num_threads(1)
    parser = argparse.ArgumentParser()
    parser.add_argument("split", choices=["practice", "test", "replication"])
    parser.add_argument("backbone")
    parser.add_argument("checkpoints", nargs="+")
    parser.add_argument("--search", action="store_true")
    args = parser.parse_args()
    training = args.split == "practice"
    seeds = (
        practice()
        if training
        else [
            (8300047 if args.split == "replication" else 6100037) + i * 7919
            for i in range(48)
        ]
    )
    for enemy in ["veteran"] if training else ["veteran", "standard", "frozen"]:
        specs = [
            (s, enemy, t) for s in seeds for t in ([0, 1] if enemy == "frozen" else [0])
        ]
        for path in args.checkpoints:
            evaluate(
                path,
                specs,
                args.backbone,
                args.search and path not in ("baseline", "control"),
            )
