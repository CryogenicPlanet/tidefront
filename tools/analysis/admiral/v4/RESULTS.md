# Admiral V4 evaluation

This is offline Archipelago Domination research. The game still offers Standard and Veteran. The decision policy is a deterministic controller with per-match memory and a map-size-dependent opening. Its parameters were selected through paired experiments. See [the training audit](RESEARCH.md) for the neural results and proposed next experiment.

## How to reproduce

Run from the Tidefront repository with Bun and Python 3. Each invocation requires a new output path. Reduce the worker count for smaller machines.

```sh
d=tools/analysis/admiral/v4
bun test tests/unit/admiral-v4.test.ts
python3 -B "$d/evaluate.py" primary.jsonl --confirm --workers 12
python3 -B "$d/evaluate.py" legacy.jsonl --legacy --workers 12
python3 -B "$d/evaluate.py" lobby.jsonl --lobby --workers 12
python3 -B "$d/evaluate.py" trials.jsonl --trials --workers 12
```

Use --previous to reproduce the V4.1 player and its original seed schedule. The compact suites are identical for both versions.

The final report checks every seed, opponent, roll and seat against the scheduled matrix. The unit tests check opening fog isolation, per-seat memory, a change in orders when a parameter changes, legality, determinism and the default lobby dice path.

## Protocol

The targets are at least 90% outright wins against native Veteran and at least 80% against the frozen V3 Admiral. No rejected plans or engine timeouts. Draws and reaching the turn cap both count as non-wins. Individual commands can fail when they execute, for example when a destination is blocked. The two policies receive separate seat views and no extra resources.

The primary test uses 384 distinct map seeds. Each of the 24 combinations of size, layout and starting style gets 16 seeds. Each seed runs with three combat rolls. Compact, Large and Vast have 13, 27 and 35 ports and caps of 55, 85 and 100 turns respectively. Layouts are Classic, Fjords, Atolls and Locks. Both varied and fixed-edge starts are included. Fleet trials are off. The map bootstrap resamples whole seeds, keeping rolls and seats together. Reported intervals describe sampling uncertainty on this distribution and exclude uncertainty due to model selection.

Native Veteran is always seat 1 in the solo engine. The frozen V3 opponent uses the selected policy from the 48-generation run (winner35, copied to [prior.json](prior.json)). It plays both seats under simultaneous multiplayer resolution. Results against these opponents are separate because initiative rules differ. The previous generation refers to V3, not an intermediate V4 tuning candidate.

Two supplementary samples are reported separately. The legacy suite uses 64 compact maps per layout with varied starts and one roll. The lobby sample uses compact Classic with varied starts, Fleet trials enabled and the solo seed as the dice cursor. This approximates a new solo Veteran game. The multiplayer command interface still limits which trial-only units Admiral can buy. These runs do not measure other game modes, human difficulty or enjoyment.

## Iteration history

The first full V4 test used seeds 99000089 + 7919i and dice offsets 0, 1211 and 4937. It scored 1,013/1,152 against Veteran and 2,030/2,304 against V3. An earlier port with accidentally removed decision logic was discarded before this measurement.

The second version keeps the main group near the center before major contacts and gives early reconnaissance a stronger central bias. On one development batch it scored 219/240 against Veteran versus 214/240 for the base. On another it scored 180/192. Sending a destroyer immediately toward inferred mirrored objectives scored 125/144 versus 134/144 for that experiment's control and was dropped. The integrated controller matched the prototype’s results, turn counts and order counts across 48 development games. The second independent test used seeds 151000109 + 7919i and dice offsets 117, 3301 and 23779. No test result was pooled with development scores.

## Frozen V4.1 results

| Independent test | Wins / games | Outright | 95% map bootstrap | Mean VP margin |
| --- | ---: | ---: | ---: | ---: |
| Veteran, primary | 1,011 / 1,152 | 87.8% | 85.2–90.2% | +58.3 |
| V3, primary | 2,049 / 2,304 | 88.9% | 87.0–90.8% | +61.5 |
| Veteran, compact legacy | 242 / 256 | 94.5% | 91.8–97.3% | +76.4 |
| Veteran, solo lobby configuration | 232 / 256 | 90.6% | 86.7–94.1% | +72.2 |

The primary Veteran result misses the 1,037-win threshold by 26. The two full tests used different maps. Neither provides evidence of a reproducible 90% Veteran win rate across the full distribution. V3 clears the opponent target on both seats (1,028 and 1,021 wins in 1,152 games each).

| Slice | Veteran | V3 |
| --- | ---: | ---: |
| Compact | 351 / 384 | 617 / 768 |
| Large | 336 / 384 | 707 / 768 |
| Vast | 324 / 384 | 725 / 768 |
| Varied starts | 534 / 576 | 1,008 / 1,152 |
| Fixed edge | 477 / 576 | 1,041 / 1,152 |
| Classic | 258 / 288 | 521 / 576 |
| Fjords | 245 / 288 | 495 / 576 |
| Atolls | 270 / 288 | 510 / 576 |
| Locks | 238 / 288 | 523 / 576 |

All 3,968 games finished without rejected plans or engine timeouts. One primary Veteran match scored a draw or reached the turn cap. The primary tests recorded 9,513 failed commands out of 525,605 against Veteran and 15,083 out of 986,964 against V3. The candidate took about 0.76 ms per turn under concurrent simulation.

The compact legacy gate of 90% overall and 80% per layout passed. Out of 64 per layout, Admiral won 57 on Classic (+67.2 VP), 60 on Fjords (+75.0), 61 on Atolls (+78.7) and 64 on Locks (+84.5). Varied starts match current lobby placement, while fixed-edge starts still matter for earlier maps and robustness. The single compact lobby sample does not establish 90% across all Fleet trials configurations.

A subsequent external-validity test kept the frozen player, varied starts, default dice and Fleet trials on. It used 48 new maps for each size and layout combination (201000371 + 7919i). Veteran lost 517/576 games (89.76%, 95% map bootstrap 87.2–92.2%). Two draws or capped games counted as non-wins. This missed the 519-win target by two. Compact, Large and Vast were 176, 171 and 170 wins out of 192 each. Classic, Fjords, Atolls and Locks were 132, 129, 138 and 118 wins out of 144 each.

## V4.2 opening

The current player directs its two nearest available capture ships toward the near approach to the center on Vast. It returns to ordinary port assignment when the center is charted. This uses the acting seat's map dimensions, chart and home position. The map generator is symmetric. The controller gets no seed, hidden ownership, rival orders or extra sight. On Locks the game displays the status of the central lock to human players and Veteran knows its location. The multiplayer seat API omits the city until discovered, so the controller approaches a likely objective without reading the status.

On 192 additional fixed-edge Vast development games the new opening won 168 versus 153 for the previous controller. There were 31 games it alone won and 16 only the old player won. Across another 384 development maps the change helped on Vast (116 versus 109 wins out of 128) and hurt on Compact and Large. This determined the size restriction before evaluation. Thirty-six replay checks verified parity with the prototype on Vast and the prior version on smaller maps.

The V4.2 confirmation is independent of the earlier samples. The primary suite starts at seed 251000183 with stride 7919 and combat offsets 819, 13011 and 41213. The additional Fleet trials sample starts at 281000213 with the same stride. The previous compact samples remain unchanged. V4.1 and V4.2 use different primary seed sets, so their difference in raw win rates cannot be interpreted as a paired improvement.

| V4.2 primary outcome | Veteran | Frozen V3 |
| --- | ---: | ---: |
| Outright wins | 1,029 / 1,152 (89.32%) | 2,100 / 2,304 (91.15%) |
| 95% map bootstrap | 87.0–91.5% | 89.5–92.7% |
| Mean VP margin | +60.3 | +64.7 |
| Compact | 351 / 384 | 674 / 768 |
| Large | 345 / 384 | 719 / 768 |
| Vast | 333 / 384 | 707 / 768 |
| Varied starts | 530 / 576 | 1,057 / 1,152 |
| Fixed edge | 499 / 576 | 1,043 / 1,152 |
| Classic | 256 / 288 | 510 / 576 |
| Fjords | 268 / 288 | 525 / 576 |
| Atolls | 261 / 288 | 521 / 576 |
| Locks | 244 / 288 | 544 / 576 |
| Failed commands | 8,062 / 495,649 | 12,305 / 911,358 |

The V3 target passed on each seat (1,037 and 1,063 wins out of 1,152). Six draws or capped games against Veteran counted as non-wins. No plan was rejected and no engine timeout occurred. The Veteran target missed by eight wins. The varied-start slice meets 90%, but fixed-edge starts and Locks remain weaknesses. Keep this as an offline baseline. The next experiment should test credit assignment across decisions rather than reselecting on these seeds.

The V4.2 varied-start Fleet trials sample also missed, with 510/576 wins (88.54%, map bootstrap 85.8–91.1%, +59.5 VP). Compact won 173/192, Large 175/192 and Vast 162/192. Two draws or capped matches counted as non-wins. No plans were rejected across those 576 games, with 4,243 commands failing during execution out of 229,631. A preliminary priority for the next player is parity with the solo Fleet trials production choices.
