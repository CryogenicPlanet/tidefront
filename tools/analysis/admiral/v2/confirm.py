"""Larger locked Veteran comparison. The same 256 map and dice pairs for all agents."""

import sys
from pathlib import Path

import torch
from eval import evaluate

if __name__ == "__main__":
    torch.set_num_threads(1)
    run = Path(sys.argv[1])
    specs = [(11000009 + i * 7919, "veteran", 0) for i in range(256)]
    for checkpoint in ["control", "128-rl3.pt", "128-bc.pt", "128-rl12.pt"]:
        evaluate(
            str(run / checkpoint) if checkpoint != "control" else checkpoint,
            specs,
            sys.argv[2],
            False,
        )
