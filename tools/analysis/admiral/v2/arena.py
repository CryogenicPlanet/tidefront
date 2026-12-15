"""Offline batch runner. Each episode has a private engine and seat memories."""

import json
import subprocess
from pathlib import Path


def simulate(specs, backbone, decide, roll=0, coordinated=False, swaps=False):
    cmd = ["bun", str(Path(__file__).with_name("bridge.ts"))]
    if backbone:
        cmd.append(str(backbone))
    with subprocess.Popen(
        cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
    ) as proc:

        def ask(data):
            print(json.dumps(data), file=proc.stdin, flush=True)
            line = proc.stdout.readline()
            if not line:
                raise RuntimeError(f"simulator exited with status {proc.wait()}")
            return json.loads(line)

        try:
            active = list(range(len(specs)))
            frames = ask({"start": specs, "roll": roll, "coordinated": coordinated})
            logs = [[] for _ in specs]
            while active:
                selected = [
                    (i, seat)
                    for i, idx in enumerate(active)
                    for seat in (0, 1)
                    if seat == specs[idx][2] or specs[idx][1] == "self"
                ]
                moves = [[[], []] for _ in active]
                for (i, t), action in zip(
                    selected, decide([frames[i][t] for i, t in selected]), strict=True
                ):
                    moves[i][t] = action
                # Swap the displaced ship onto the previous course. Keep the
                # sampled intent in logs so PPO can replay conditional choices.
                executed = [
                    [
                        exchange(f, a) if swaps else a
                        for f, a in zip(pair, orders, strict=True)
                    ]
                    for pair, orders in zip(frames, moves, strict=True)
                ]
                out = ask({"actions": executed})
                for idx, obs, a, reply in zip(active, frames, moves, out, strict=True):
                    logs[idx].append((obs, a, reply["result"]))
                active = [idx for idx, r in zip(active, out) if r["next"] is not None]
                frames = [r["next"] for r in out if r["next"] is not None]
            return logs
        finally:
            proc.stdin.close()


def exchange(frame, actions):
    defaults = frame["defaults"].copy()
    out = []
    for j, a in enumerate(actions):
        if a and a in defaults[j + 1 :]:
            k = defaults.index(a, j + 1)
            if not defaults[j]:
                raise ValueError("A non-port order cannot displace a capture")
            defaults[k] = defaults[j]
        out.append(a or (defaults[j] if defaults[j] != frame["defaults"][j] else 0))
    return out


def fallback(frames):
    return [[0] * len(f["ids"]) for f in frames]


def practice():
    return [100003 + 7919 * i for i in range(8)]


if __name__ == "__main__":
    import sys

    path = Path(sys.argv[1])
    path.mkdir(exist_ok=True, parents=True)
    for i, backbone in enumerate(sys.argv[2:]):
        logs = simulate([(s, "veteran", 0) for s in practice()], backbone, fallback)
        # Save projected teacher observations and outcomes only.
        data = [[(obs[1], r) for obs, _, r in log] for log in logs]
        (path / f"teacher-{i}.json").write_text(json.dumps(data))
        print(i, sum(map(len, logs)), flush=True)
