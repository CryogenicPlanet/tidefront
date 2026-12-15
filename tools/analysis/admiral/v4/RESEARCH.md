# Admiral learning audit

## What was actually learning

V2 trained a neural policy with PPO. The policy could redirect a subset of destroyer orders. The rest of a turn came from the controller. The policy saw 288 games on eight training maps in the replica experiment. The 12-update checkpoint and the unmodified controller each won 146 of the same 256 Veteran games. Per-turn advantage was terminal outcome minus predicted value, so a long sequence of port decisions shared one terminal signal. Recent code already masks forced choices and normalizes by turn. Preserve both properties.

V3 used rank-based evolutionary search on 24 global coefficients. Its quiet setting encoded three independent choices in one integer. A small numeric step from 3 to 4 flips all three. The modulo-512 seed schedule repeated maps, while only the dice and sometimes the layout changed. The long run added just three opponents to its archive. Selection picked a subset on 32 maps, then ranked six on 128 more. Pooling results across past opponents can conceal losses to the strongest. The observed 199 vs 209 Veteran wins on 256 shared maps is inconclusive. There were 21 maps only the new player won and 31 only the old player won.

Neon's independent controller accepted a genome argument without reading it. V4 starts from that controller and uses explicit strategy parameters. It has been tuned by paired simulation experiments. Its results measure controller quality. They do not demonstrate a neural training gain.

## Research to use next

1. [Gym-μRTS](https://arxiv.org/abs/2105.13807) studies low-cost full-game RTS training. Predict high-impact decisions, use the existing command checker for legal actions, and compare executed actions to proposed ones. Include port assignment, fleet grouping, scouting, production and timing. Record how often the model changes each decision and whether the change survives execution.
2. [KataGo](https://arxiv.org/abs/1902.10565) uses auxiliary training targets. Predict supplied star ownership, fleet survival and income four turns ahead alongside terminal victory. Train an ablation without these auxiliary losses. Keep the win objective unchanged. A Go-style search over the true hidden board at inference would leak information.
3. [AlphaStar](https://deepmind.google/blog/alphastar-mastering-the-real-time-strategy-game-starcraft-ii/) and [policy-space response oracles](https://arxiv.org/abs/1711.00832) motivate a league of strategically diverse opponents. Keep native Veteran, the frozen V3 policy, prior V4 checkpoints and opponents specialized against the incumbent. Track a matchup matrix with both seats where supported. Limit weak repeat opponents and retain challenging opponents even if they lose on average.
4. [Unbiased asymmetric reinforcement learning](https://arxiv.org/abs/2105.11674) describes risks of state-only critics under partial observation. Condition the actor and critic on observation history. Start with a visible-only critic and compare a training-only critic with additional state. Never expose hidden information to execution.
5. [Procgen](https://proceedings.mlr.press/v119/cobbe20a.html) motivates held-out procedural levels. Keep map seeds disjoint across training, selection and final measurement. Keep every combat roll and swapped seat for a map together when estimating uncertainty. Report default lobby play separately.

## Cheapest discriminating experiment

Freeze this controller. On training maps only, take matched branches from the same simulation state and RNG cursor at turns 4, 8, 12 and 16. Vary one decision group per branch. Run each continuation to the terminal outcome against the same opponent. Learn a small shared scorer of candidate plans using only information available to the acting seat. Start with pairwise outcome differences and auxiliary targets. Fall back to the controller on uncertain decisions. First prove improvement over the frozen controller and a random decision baseline on a disjoint development set, then use on-policy self-play for further improvement. A higher training score alone cannot promote a player.
