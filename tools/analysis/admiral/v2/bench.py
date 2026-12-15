"""Warm single-board CPU inference at a fixed 8 destroyers x 13 observed ports."""

from time import perf_counter_ns
import numpy as np
import torch
from net import Fleet


@torch.inference_mode()
def bench(width):
    net = Fleet(width).eval()
    inputs = (
        torch.rand(1, 12),
        torch.rand(1, 8, 13, 18),
        torch.ones(1, 8, 13, dtype=torch.bool),
    )
    for _ in range(30):
        net(*inputs)
    samples = []
    for _ in range(300):
        t = perf_counter_ns()
        net(*inputs)
        samples.append((perf_counter_ns() - t) / 1e6)
    print(
        width,
        sum(p.numel() for p in net.parameters()),
        np.percentile(samples, [50, 95, 99]),
    )


if __name__ == "__main__":
    torch.set_num_threads(2)
    for width in (448, 960, 2192):
        bench(width)
