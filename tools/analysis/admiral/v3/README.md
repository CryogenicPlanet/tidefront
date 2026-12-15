# Admiral V3

Offline compact Archipelago Domination experiments with varied starts and a 55-turn cap.
No deployed difficulty changes. Each player receives its own fogged seat view.
The native Veteran computer always plays seat 1. Archived opponents play both seats
with matching dice. Unresolvable orders are counted separately from rejected plans
and timeouts, which stop the run.

## Reproduce

From the Tidefront root with Bun and Python 3.10+, choose a fresh output directory.

```sh
export PYTHONDONTWRITEBYTECODE=1
d=tools/analysis/admiral/v3
r=$(mktemp -d)
python3 "$d/strategy.py" 48 "$r/evolution"
python3 "$d/select_policy.py" select "$r/evolution"
python3 "$d/benchmark.py" "$r/evolution" "$r/evolution" "$r/audit48"
python3 "$d/strategy.py" 152 "$r/rotated" --rotate --start "$r/evolution/selection.json"
python3 "$d/select_policy.py" select "$r/rotated"
python3 "$d/benchmark.py" "$r/rotated" "$r/evolution" "$r/audit200" --seed 51000121 --peer-seed 52000127
```

## What learns

This experiment uses evolutionary policy search. The V2 neural net could only
redirect destroyers. Here the controller has 24 adjustable values including
production timing, scouting, exposure, rally position, retreat and relative
priorities when leading or trailing. Sailing distances use charted land only.
The initial V3 strategy includes hand-written improvements. Measure training's
contribution against the initial V3 strategy as well as the older V2 control.

Each generation evaluates eight pairs of opposite Gaussian perturbations and the
center on identical maps and dice. Each member plays eight native games plus four
paired games against previous policies. Rank differences update the center via
momentum. Fitness weights the mean across layouts at 70% and the weakest at 30%.
Development reports count only outright wins. A draw contributes 0.2 in training
against Veteran and 0.5 against peers. Margin and win speed are small tiebreakers.

The first run archives a batch winner every four generations. The rotated run
changes opponent and map pairings, starts with fresh dice and tests archive admission
every four generations. A challenger must match or exceed the incumbent on 16
Veteran maps and win at least 10 of 16 head-to-head games. This gate only affects
archive admission. Candidate selection also considers unpromoted means and batch
winners. The separate benchmark checks for regressions against each older player.

## Evaluation

Selection screens every fourth generation on 32 maps, shortlists six for 128 maps,
then checks three against pooled previous opponents. Repeated selection can overfit
these maps. The independent benchmark uses 256 other maps and 64 paired maps per
archived opponent. Keep all development and audit results separate from the sealed
confirmation set. Reserve the latter for a frozen player above 93% development wins
and 90% on its weakest layout with decisive wins against older opponents in both
seats. The first milestone is 90% overall, 80% per layout and zero rejected plans.
The goal remains 100% against Veteran.
