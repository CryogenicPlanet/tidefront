from pool import Arena, layouts
import math
import json
import random
import statistics
import pathlib
from contextlib import closing

bounds = dict(
    star=(0.2, 3, 0.8),
    neutral=(-1, 3, 1),
    keep=(0, 15, 3.5),
    limit=(-40, 0, -36),
    dist=(0.4, 2, 1.25),
    core=(3, 12, 4),
    factory=(0, 5, 0),
    stand=(10, 18, 17),
    car=(3, 13, 5),
    srange=(2, 15, 9),
    kite=(0, 5, 1),
    bfs=(0, 1.5, 1),
    centerBias=(0, 3, 1),
    watch=(0, 40, 10),
    recon=(0, 9, 5),
    scoutEnd=(0, 28, 20),
    quiet=(0, 7, 3),
    opening=(0.3, 2, 1),
    ahead=(0.4, 2, 1),
    behind=(0.3, 2, 1),
    risk=(0, 3, 1),
    capital=(0, 40, 14),
    wave=(0, 20, 7),
    retreat=(0, 0.7, 0.25),
)
integer = {"core", "factory", "kite", "recon", "scoutEnd", "quiet"}


def decode(z):
    return {
        k: (round if k in integer else lambda x: round(x, 4))(
            a + max(0, min(1, t)) * (b - a)
        )
        for (k, (a, b, _)), t in zip(bounds.items(), z, strict=True)
    }


def fitness(rows):
    def val(r):
        return (
            (0.2 if r["w"] == 0.5 and r["native"] else r["w"])
            + 0.06 * math.tanh(r["vp"] / 60)
            + 0.02 * (r["w"] == 1) * (55 - r["round"]) / 55
        )

    means = [statistics.mean(val(r) for r in rows if r["layout"] == m) for m in layouts]
    return 0.7 * statistics.mean(means) + 0.3 * min(means)


def train(N, path, *, rotate=False, start=None):
    path = pathlib.Path(path)
    path.mkdir(exist_ok=False)
    with closing(Arena(9)) as pool:
        evolve(N, path, pool, rotate, start)


def evolve(N, path, pool, rotate, start):
    rng = random.Random(54312 if not rotate else 819331)
    center = [(v - a) / (b - a) for a, b, v in bounds.values()]
    if start:
        policy = json.loads(pathlib.Path(start).read_text())["policy"]
        center = [(policy[k] - a) / (b - a) for k, (a, b, _) in bounds.items()]
        if decode(center) != policy:
            raise ValueError("Invalid starting strategy")
    hall = [decode(center)]
    momentum = [0] * len(bounds)
    for gen in range(N):
        sigma = 0.16 if gen < 25 else 0.09 if gen % 15 < 12 else 0.21
        eps = [[rng.gauss(0, 1) for _ in center] for i in range(8)]
        pop = [
            decode([a + sign * sigma * e for a, e in zip(center, d)])
            for d in eps
            for sign in [1, -1]
        ] + [decode(center)]
        opponents = ["v2", hall[0], hall[-1], rng.choice(hall)]
        if rotate:
            # Avoid pairing a particular layout with the same opponent every time.
            shift = gen % 4
            opponents = opponents[shift:] + opponents[:shift]
        batches = []
        for j in range(12):
            seed = 14000011 + 7919 * ((gen * 12 + j) % 512)
            layout = layouts[(j + (gen // 4 if rotate else 0)) % 4]
            for seat in [0] if j < 8 else [0, 1]:
                for i, p in enumerate(pop):
                    batches.append(
                        (
                            i,
                            p,
                            seed,
                            layout,
                            "vet" if j < 8 else opponents[j - 8],
                            seat,
                            (gen + (501 if rotate else 1)) * 1033,
                        )
                    )
        rng.shuffle(batches)
        games = pool.run(batches)
        scores = [
            fitness([g for g in games if g["name"] == i]) for i in range(len(pop))
        ]
        ranks = [sum((s > x) - 0.5 * (s < x) for x in scores) for s in scores]
        for j in range(len(center)):
            direction = sum(
                (ranks[2 * i] - ranks[2 * i + 1]) * e[j] for i, e in enumerate(eps)
            ) / (8 * len(pop))
            momentum[j] = 0.65 * momentum[j] + 0.35 * direction
            center[j] = max(0, min(1, center[j] + 0.23 * momentum[j]))
        winner = scores.index(max(scores))
        promotion = []
        if gen % 4 == 3:
            if rotate:
                # Evaluate incumbent and challenger on identical fresh maps.
                # Require Veteran non-regression and a head-to-head majority.
                for i, candidate in enumerate([hall[-1], pop[winner]]):
                    for j in range(16):
                        seed = 41000003 + 7919 * (gen * 16 + j)
                        promotion.append((i, candidate, seed, layouts[j % 4], "vet", 0))
                        if i and j < 8:
                            for seat in (0, 1):
                                promotion.append(
                                    (i, candidate, seed, layouts[j % 4], hall[-1], seat)
                                )
                promotion = pool.run(promotion)
                wins = [
                    sum(
                        g["w"] == 1 for g in promotion if g["native"] and g["name"] == i
                    )
                    for i in [0, 1]
                ]
                if (
                    wins[1] >= wins[0]
                    and sum(g["w"] == 1 for g in promotion if not g["native"]) >= 10
                ):
                    hall.append(pop[winner])
            else:
                hall.append(pop[winner])
        checkpoint = path / f"{gen}.json"
        snapshot = dict(
            pop=pop,
            center=center,
            scores=scores,
            games=games,
            winner=winner,
            hall=hall,
            rotate=rotate,
            promotion=promotion,
            opponents=opponents,
            roll=(gen + (501 if rotate else 1)) * 1033,
        )
        tmp = checkpoint.with_suffix(".tmp")
        tmp.write_text(json.dumps(snapshot))
        tmp.replace(checkpoint)
        print(gen, round(scores[-1], 3), round(max(scores), 3), flush=True)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("generations", type=int)
    parser.add_argument("path")
    parser.add_argument("--rotate", action="store_true")
    parser.add_argument("--start")
    args = parser.parse_args()
    train(args.generations, args.path, rotate=args.rotate, start=args.start)
