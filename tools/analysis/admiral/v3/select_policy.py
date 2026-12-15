"""Select on development maps only. Seal the winner before running confirm."""

from pathlib import Path
import argparse
import json
import random
import statistics
from pool import Arena, layouts


def contest(pool, players, opponents, n, offset, tag):
    tasks = [
        (key, p, offset + j * 7919, layouts[j % 4], opponent, s)
        for j in range(n)
        for key, p in players.items()
        for opponent in opponents
        for s in ([0] if opponent == "vet" else [0, 1])
    ]
    random.Random(301).shuffle(tasks)
    rows = pool.run(tasks)
    if len(rows) != len(tasks):
        raise RuntimeError("Incomplete sample")

    def summary(key):
        matches = [r for r in rows if r["name"] == key]

        def wins(subset):
            return statistics.mean(x["w"] == 1 for x in subset)

        rates = {m: wins([r for r in matches if r["layout"] == m]) for m in layouts}
        vp = statistics.mean(r["vp"] for r in matches)
        rates_by_seat = [
            wins([r for r in matches if r["seat"] == seat])
            for seat in sorted({x["seat"] for x in matches})
        ]
        return dict(
            n=len(matches),
            wins=sum(r["w"] == 1 for r in matches),
            draws=sum(r["w"] == 0.5 for r in matches),
            rate=wins(matches),
            layouts=rates,
            by_seat=rates_by_seat,
            vp=vp,
            failed=sum(r["failed"] for r in matches),
            orders=sum(r["orders"] for r in matches),
            ms=sum(r["time"] for r in matches) / sum(r["round"] for r in matches),
        )

    results = {k: summary(k) for k in players}
    tag.with_suffix(".json").write_text(
        json.dumps(
            dict(players=players, results=results, games=rows, opponents=opponents)
        )
    )
    return results


def ranking(results):
    def score(k):
        r = results[k]
        return 0.7 * r["rate"] + 0.3 * min(r["layouts"].values()) + 0.0003 * r["vp"]

    return sorted(results, key=score, reverse=True)


def select(pool, path):
    files = sorted(
        (f for f in path.glob("*.json") if f.stem.isdigit()), key=lambda p: int(p.stem)
    )
    candidates = {}
    for f in files:
        generation = json.loads(f.read_text())
        if int(f.stem) % 4 == 3:
            candidates["winner" + f.stem] = generation["pop"][generation["winner"]]
            candidates["mean" + f.stem] = generation["pop"][-1]
    candidates["opening"] = json.loads(files[0].read_text())["pop"][-1]
    first = contest(pool, candidates, ["vet"], 32, 19000013, path / "shortlist")
    shortlist = {k: candidates[k] for k in ranking(first)[:6]}
    scores = contest(
        pool, shortlist, ["vet"], 128, 14000011 + 512 * 7919, path / "validation"
    )
    for k in ranking(scores):
        print(k, scores[k], flush=True)
    top = {k: shortlist[k] for k in ranking(scores)[:3]}
    previous = contest(
        pool, top, ["v2", candidates["opening"]], 32, 20000117, path / "past"
    )
    eligible = [k for k in top if min(previous[k]["by_seat"]) > 0.5]
    winner = (eligible or list(top))[0]
    print(winner, previous[winner], flush=True)
    (path / "selection.json").write_text(
        json.dumps(
            dict(
                name=winner,
                policy=top[winner],
                archived=candidates["opening"],
                passes=bool(eligible),
            ),
            indent=2,
        )
    )


def confirm(pool, path):
    chosen = json.loads((path / "selection.json").read_text())
    if (path / "confirmation.json").exists():
        raise ValueError("Already evaluated")
    player = {chosen["name"]: chosen["policy"]}
    print(
        contest(pool, player, ["vet"], 256, 23000017, path / "confirmation"), flush=True
    )
    for name, enemy in [("v1", "v1"), ("v2", "v2"), ("opening", chosen["archived"])]:
        print(
            name,
            contest(pool, player, [enemy], 64, 24000041, path / ("paired-" + name)),
            flush=True,
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["select", "confirm"])
    parser.add_argument("path", type=Path)
    args = parser.parse_args()
    pool = Arena()
    try:
        (select if args.action == "select" else confirm)(pool, args.path)
    finally:
        pool.close()
