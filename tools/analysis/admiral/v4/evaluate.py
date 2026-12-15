"""Fresh maps per size, layout and start. Pair seats against frozen V3."""

import sys
from pathlib import Path
import json
import random
from contextlib import closing
import argparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "v3"))
from pool import Arena, layouts

prior = json.loads(Path(__file__).with_name("prior.json").read_text())


def tasks(player, base, n, rolls):
    for size in ("compact", "large", "vast"):
        for varied in [True, False]:
            for layout in layouts:
                for _ in range(n):
                    for roll in rolls:
                        for enemy, seat in [("vet", 0), (prior, 0), (prior, 1)]:
                            yield (
                                "candidate",
                                player,
                                base,
                                layout,
                                enemy,
                                seat,
                                roll,
                                size,
                                varied,
                            )
                    base += 7919


def report(rows):
    for native in (True, False):
        g = [r for r in rows if r["native"] == native]
        if not g:
            continue
        wins = sum(r["w"] == 1 for r in g)
        print(
            "Veteran" if native else "Prior",
            wins,
            len(g),
            round(100 * wins / len(g), 2),
            "draws",
            sum(r["w"] == 0.5 for r in g),
            flush=True,
        )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("path", type=Path)
    selection = p.add_mutually_exclusive_group()
    for flag in ("confirm", "lobby", "legacy", "trials"):
        selection.add_argument("--" + flag, action="store_true")
    p.add_argument("--workers", type=int, default=12)
    p.add_argument(
        "--previous",
        action="store_true",
        help="Reproduce V4.1 with its original seed schedule",
    )
    args = p.parse_args()
    version = "v4.1" if args.previous else "v4"
    if args.trials:
        batch = [
            (
                "candidate",
                version,
                (201000371 if args.previous else 281000213) + i * 7919,
                layouts[i % 4],
                "vet",
                0,
                0,
                ("compact", "large", "vast")[i % 3],
                True,
                True,
            )
            for i in range(576)
        ]
    elif args.legacy or args.lobby:
        base = 171000133 if args.lobby else 23000017
        batch = [
            (
                "candidate",
                version,
                base + i * 7919,
                "classic" if args.lobby else layouts[i % 4],
                "vet",
                0,
                0,
                "compact",
                True,
                args.lobby,
            )
            for i in range(256)
        ]
    elif args.confirm:
        batch = list(
            tasks(version, 151000109, 16, [117, 3301, 23779])
            if args.previous
            else tasks(version, 251000183, 16, [819, 13011, 41213])
        )
    else:
        batch = list(tasks(version, 82000037, 8, [713]))
    if not args.trials:
        random.Random(371).shuffle(batch)
    rows = []
    with args.path.open("x") as out, closing(Arena(args.workers)) as pool:
        for i in range(0, len(batch), 384):
            chunk = batch[i : i + 384]
            g = pool.run(chunk)
            assert len(g) == len(chunk)
            rows.extend(g)
            for r in g:
                print(json.dumps(r), file=out)
            out.flush()
            report(rows)

    # Pair every roll and seat from one map as a cluster. A run that dropped or
    # duplicated games must never generate a passing score.
    def identity(row):
        return (
            row["seed"],
            row["layout"],
            row["native"],
            row["seat"],
            row["roll"],
            row["preset"],
            row["variedStarts"],
            row["lobby"],
        )

    expected = {
        (
            seed,
            layout,
            enemy == "vet",
            seat,
            roll,
            size,
            varied,
            bool(extra and extra[0]),
        )
        for _, _, seed, layout, enemy, seat, roll, size, varied, *extra in batch
    }
    if len(rows) != len(expected) or {identity(r) for r in rows} != expected:
        raise ValueError("incomplete or mispaired benchmark")
    for native in (True, False):
        games = [r for r in rows if r["native"] == native]
        if not games:
            continue
        clusters = {}
        for r in games:
            clusters.setdefault(r["seed"], []).append(r["w"] == 1)
        import statistics

        rates = [statistics.mean(g) for g in clusters.values()]
        rng = random.Random(477)
        samples = sorted(
            sum(rng.choices(rates, k=len(rates))) / len(rates) for _ in range(5000)
        )
        print(
            "Veteran" if native else "Prior",
            "95% map bootstrap",
            samples[125],
            samples[4874],
        )
        for key in ("preset", "layout", "seat", "variedStarts", "roll"):
            for label in sorted(set(r[key] for r in games)):
                group = [r for r in games if r[key] == label]
                print(key, label, sum(r["w"] == 1 for r in group), len(group))
        print(
            "failed orders",
            sum(r["failed"] for r in games),
            "of",
            sum(r["orders"] for r in games),
        )
