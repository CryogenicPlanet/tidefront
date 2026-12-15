"""CPU pilot. The engine sends projected observations before either side commits."""

from collections import Counter
import argparse
import json
import random
from pathlib import Path

import numpy as np
import torch
from exchange import decode
from torch.nn import functional as F

from arena import practice, simulate, fallback
from net import reservations, replay_logits, allowed, Fleet, encode, load, policy, save


def examples(frames, seat):
    final = frames[-1][1]["winner"]
    z = 0 if final not in (0, 1) else (1 if seat == final else -1)
    for i, (frame, r) in enumerate(frames):
        future = frames[min(i + 2, len(frames) - 1)][1]
        targets = [
            (future[key][seat] - future[key][1 - seat]) / scale
            for key, scale in (("ports", 13), ("points", 100))
        ]
        yield frame, r["labels"], z, targets


def batch(rows):
    obs, actions, outcomes, targets = zip(*rows)
    x = encode(obs)
    labels = torch.full(x[2].shape[:2], -1, dtype=torch.long)
    for i, a in enumerate(actions):
        if a:
            labels[i, : len(a)] = torch.tensor(a)
    return x, labels, torch.tensor(outcomes, dtype=torch.float32), torch.tensor(targets)


def take(data, idx):
    x, labels, outcomes, targets = data
    return [t[idx] for t in x], labels[idx], outcomes[idx], targets[idx]


def imitate(net, data):
    x, labels, _, _ = data
    logits, _, _ = net(*x)
    # Veteran usually wins these teacher games. Learn the value head from
    # the learner's own returns instead of assuming every state is winning.
    ce = F.cross_entropy(
        logits.flatten(0, 1), labels.flatten(), ignore_index=-1, reduction="sum"
    )
    return ce / (labels >= 0).sum().clamp(min=1)


def compete(
    net, specs, backbone, sample=False, roll=0, search=False, coordinated=False
):
    return simulate(
        specs,
        backbone,
        policy(net, sample, search) if net else fallback,
        roll,
        coordinated or bool(net and net.coordinated),
        swaps=bool(net and net.swaps),
    )


def report(name, specs, logs):
    diffs, scores, failures = [], [], 0
    overrides = opportunities = 0
    failed_kinds = Counter()
    for (_, _, t), game in zip(specs, logs):
        end = game[-1][-1]
        w = end["winner"]
        scores.append(0.5 if w not in (0, 1) else int(w == t))
        diffs.append(end["points"][t] - end["points"][1 - t])
        overrides += sum(sum(a > 0 for a in choices[t]) for _, choices, _ in game)
        opportunities += sum(sum(f[t]["eligible"]) for f, _, _ in game)
        failed_kinds.update(k for _, _, r in game for k in r["failedKinds"][t])
        failures += sum(r["failed"][t] for _, _, r in game)
    print(
        json.dumps(
            dict(
                name=name,
                score=np.mean(scores),
                margin=np.mean(diffs),
                failures=failures,
                failed_kinds=failed_kinds,
                overrides=overrides,
                opportunities=opportunities,
                scores=scores,
                vp=diffs,
            )
        ),
        flush=True,
    )
    return np.mean(scores), np.mean(diffs)


def ppo(net, opt, specs, logs, teachers):
    rows = []
    for (_, enemy, seat), game in zip(specs, logs):
        for t in [0, 1] if enemy == "self" else [seat]:
            trajectory = []
            for obs, moves, r in game:
                f = obs[t]
                a = [
                    x if enabled else -1 for x, enabled in zip(moves[t], f["eligible"])
                ]
                trajectory.append((f, dict(r, labels=a)))
            rows.extend(examples(trajectory, t))
    data = batch(rows)
    x, actions, outcomes, _ = data
    frames = [r[0] for r in rows]
    reserved = reservations([r[0] for r in rows], x[1].size(2))
    with torch.no_grad():
        logits, value, _ = net(*x)
        if net.swaps:
            _, logits = decode(allowed(x[1], logits), frames, actions=actions)
        elif net.coordinated:
            logits = replay_logits(logits, actions, reserved)
        old = (
            F.log_softmax(allowed(x[1], logits), -1)
            .gather(-1, actions.clamp(min=0).unsqueeze(-1))
            .squeeze(-1)
        )
        advantage = outcomes - value
        decisions = (actions >= 0) & (allowed(x[1], logits)[..., 1:].amax(-1) > -1e7)
        valid = decisions.any(1)
        if valid.any():
            advantage = (advantage - advantage[valid].mean()) / advantage[valid].std(
                unbiased=False
            ).clamp(min=0.1)
    # Clip conditional ratios per ship so a long fleet does not dominate updates.
    for _ in range(3):
        for idx in torch.randperm(len(rows)).split(96):
            inputs, a, z, targets = take(data, idx)
            logits, pred, context = net(*inputs)
            future = net.predict(context, inputs[1], a)
            logits = allowed(inputs[1], logits)
            if net.swaps:
                _, logits = decode(logits, [frames[i] for i in idx.tolist()], actions=a)
            elif net.coordinated:
                logits = replay_logits(logits, a, reserved[idx])
            dist = torch.distributions.Categorical(logits=logits)
            mask = decisions[idx].float()
            mask = mask / mask.sum(1, keepdim=True).clamp(min=1)
            log_ratio = dist.log_prob(a.clamp(min=0)) - old[idx]
            ratio = log_ratio.clamp(-10, 10).exp()
            adv = advantage[idx, None]
            pg = -(
                torch.minimum(ratio * adv, ratio.clamp(0.8, 1.2) * adv) * mask
            ).sum() / mask.sum().clamp(min=1)
            entropy = (dist.entropy() * mask).sum() / mask.sum().clamp(min=1)
            teacher = take(teachers, torch.randint(len(teachers[1]), (48,)))
            loss = (
                pg
                + 0.5 * F.mse_loss(pred, z)
                + 0.2 * F.mse_loss(future, targets)
                + 0.08 * imitate(net, teacher)
                - 0.01 * entropy
            )
            opt.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(
                net.parameters(), 0.5, error_if_nonfinite=True
            )
            opt.step()
    with torch.no_grad():
        logits, value_after, _ = net(*x)
        updated = allowed(x[1], logits)
        if net.swaps:
            _, updated = decode(updated, frames, actions=actions)
        elif net.coordinated:
            updated = replay_logits(updated, actions, reserved)
        chosen = (
            F.log_softmax(updated, -1)
            .gather(-1, actions.clamp(min=0).unsqueeze(-1))
            .squeeze(-1)
        )
        change = (chosen - old)[decisions]
        return dict(
            effective_actions=int(change.numel()),
            sampled_kl=float((change.exp() - 1 - change).mean())
            if change.numel()
            else 0.0,
            clip_fraction=float(((change.exp() - 1).abs() > 0.2).float().mean())
            if change.numel()
            else 0.0,
            value_mse_before=float(F.mse_loss(value, outcomes)),
            value_mse_after=float(F.mse_loss(value_after, outcomes)),
        )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("run", type=Path)
    parser.add_argument("backbone", type=Path)
    parser.add_argument("--width", type=int, default=448)
    parser.add_argument("--epochs", type=int, default=12)
    parser.add_argument("--iterations", type=int, default=6)
    parser.add_argument("--coordinated", action="store_true")
    parser.add_argument("--swaps", action="store_true")
    parser.add_argument("--start", type=Path)
    args = parser.parse_args()
    torch.manual_seed(872)
    random.seed(872)
    torch.set_num_threads(2)
    run = args.run
    games = [
        g for p in sorted(run.glob("teacher-*.json")) for g in json.loads(p.read_text())
    ]
    if not games:
        parser.error("Generate teacher logs with arena.py in this run directory first")
    teachers = batch([row for g in games for row in examples(g, 1)])
    net = load(args.start) if args.start else Fleet(args.width, args.coordinated)
    net.coordinated = net.coordinated or args.coordinated or args.swaps
    net.swaps = net.swaps or args.swaps
    print(
        "params",
        sum(p.numel() for p in net.parameters()),
        "teacher turns",
        len(teachers[1]),
        flush=True,
    )
    practice_games = [(s, "veteran", 0) for s in practice()]

    def test(label):
        save(net, run / f"{net.width}-{label}.pt")
        report(label, practice_games, compete(net, practice_games, args.backbone))

    if not args.start:
        opt = torch.optim.AdamW(net.parameters(), lr=0.002)
        for epoch in range(args.epochs):
            for idx in torch.randperm(len(teachers[1])).split(64):
                loss = imitate(net, take(teachers, idx))
                opt.zero_grad()
                loss.backward()
                opt.step()
            print("epoch", epoch + 1, round(loss.item(), 3), flush=True)
        test("bc")
    opt = torch.optim.AdamW(net.parameters(), lr=0.0002)
    for i in range(args.iterations):
        specs = [
            (s, enemy, 0 if enemy in ("veteran", "standard") else (j + i) % 2)
            for j, s in enumerate(practice())
            for enemy in ("self", "veteran", ("standard", "frozen", "initial")[i % 3])
        ]
        logs = compete(net, specs, args.backbone, True, roll=(i + 1) * 1033)
        stats = ppo(net, opt, specs, logs, teachers)
        print("update", i + 1, json.dumps(stats), flush=True)
        if (i + 1) % 3 == 0 or i + 1 == args.iterations:
            test(f"rl{i + 1}")


if __name__ == "__main__":
    main()
