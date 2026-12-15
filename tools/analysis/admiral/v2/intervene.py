"""Practice-only causal ablation of neural overrides by game phase."""

import sys
from concurrent.futures import ThreadPoolExecutor

import torch
from arena import practice, simulate, fallback
from net import load, policy
from train import report


def intervene(backbone, checkpoint):
    net = load(checkpoint)
    decide = policy(net)
    specs = [(s, "veteran", 0) for s in practice()]
    # Round is zero-based. Only gate decisions on the visible turn number.
    for start, end in [(0, 0), (0, 10), (10, 55), (0, 55)]:

        def choose(frames):
            moves = fallback(frames)
            active = [
                i
                for i, f in enumerate(frames)
                if start <= round(f["global"][0] * 40) < end
            ]
            if active:
                for i, action in zip(
                    active, decide([frames[i] for i in active]), strict=True
                ):
                    moves[i] = action
            return moves

        def run(roll):
            return simulate(
                specs, backbone, choose, roll, net.coordinated, swaps=net.swaps
            )

        with ThreadPoolExecutor(max_workers=4) as workers:
            logs = [
                g for group in workers.map(run, [907, 1907, 2907, 3907]) for g in group
            ]
        report(f"{start}-{end}", specs * 4, logs)


if __name__ == "__main__":
    torch.set_num_threads(1)
    intervene(*sys.argv[1:])
