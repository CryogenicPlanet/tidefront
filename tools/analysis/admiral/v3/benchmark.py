"""Independent paired development audit. Never consumes final confirmation maps."""

import argparse
import json
from contextlib import closing
from pathlib import Path

from pool import Arena
from select_policy import contest


def benchmark(pool, source, reference, destination, seed, peer_seed):
    chosen = json.loads((source / "selection.json").read_text())
    first = json.loads((reference / "selection.json").read_text())
    previous = json.loads((reference / "11.json").read_text())["hall"][-1]
    destination.mkdir(exist_ok=False)
    players = {"v2": "v2", "opening": first["archived"], "trained": chosen["policy"]}
    if reference != source:
        players["prior"] = first["policy"]
    print("Veteran", contest(pool, players, ["vet"], 256, seed, destination / "native"))
    peers = {"v2": "v2", "opening": first["archived"], "gen11": previous}
    if reference != source:
        peers["prior"] = first["policy"]
    for key, peer in peers.items():
        results = contest(
            pool,
            {"trained": chosen["policy"]},
            [peer],
            64,
            peer_seed,
            destination / key,
        )
        print(key, results, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("reference", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--seed", type=int, default=29731931)
    parser.add_argument("--peer-seed", type=int, default=32000229)
    args = parser.parse_args()
    with closing(Arena()) as arena:
        benchmark(
            arena,
            args.source,
            args.reference,
            args.destination,
            args.seed,
            args.peer_seed,
        )
