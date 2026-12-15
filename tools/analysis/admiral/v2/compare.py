"""Report comparisons on paired seed clusters. Pass the two eval.py test logs."""

import json
from pathlib import Path
import sys
import numpy as np


def intervals(model, control):
    delta = np.asarray(model) - np.asarray(control)
    samples = np.random.default_rng(872).choice(delta, (20000, len(delta)))
    return [
        float(delta.mean()),
        *np.quantile(samples.mean(axis=1), [0.025, 0.975]).tolist(),
    ]


def summarize(paths):
    records = {}
    for path in paths:
        for line in Path(path).read_text().splitlines():
            item = json.loads(line)
            enemy, agent = item["name"].split("/")
            if agent in records.setdefault(enemy, {}):
                raise ValueError("duplicate row")
            scores = item["scores"]
            n = 2 if enemy == "frozen" else 1
            if len(scores) != 48 * n or len(item["vp"]) != len(scores):
                raise ValueError("incomplete benchmark")
            records[enemy][agent] = item
    results = {}
    for enemy, rows in records.items():
        paired = {
            k: np.asarray(row["scores"]).reshape(48, -1).mean(axis=1)
            for k, row in rows.items()
        }
        results[enemy] = {
            k: dict(
                score=float(paired[k].mean()),
                wdl=[row["scores"].count(x) for x in [1, 0.5, 0]],
                margin=row["margin"],
                failed=row["failures"],
                vs_baseline=intervals(paired[k], paired["baseline"]),
                vs_control=intervals(paired[k], paired["control"]),
            )
            for k, row in rows.items()
        }
    return results


def confirm(path):
    rows = [json.loads(line) for line in Path(path).read_text().splitlines()]
    agents = {r["name"].split("/")[1]: r for r in rows}
    if (
        len(rows) != 4
        or set(agents) != {"control", "128-bc", "128-rl3", "128-rl12"}
        or any(
            len(row["scores"]) != 256 or not row["name"].startswith("veteran/")
            for row in rows
        )
    ):
        raise ValueError("incomplete confirmation")
    return {
        k: dict(
            score=row["score"],
            wdl=[row["scores"].count(x) for x in (1, 0.5, 0)],
            margin=row["margin"],
            failures=row["failures"],
            failed_kinds=row["failed_kinds"],
            vs_control=intervals(row["scores"], agents["control"]["scores"]),
            vs_bc=intervals(row["scores"], agents["128-bc"]["scores"]),
        )
        for k, row in agents.items()
    }


if __name__ == "__main__":
    result = (
        confirm(sys.argv[2]) if sys.argv[1] == "--confirm" else summarize(sys.argv[1:])
    )
    print(json.dumps(result, indent=2))
