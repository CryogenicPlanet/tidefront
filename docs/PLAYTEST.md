# Archipelago Domination playtest · December 11

[Watch from first contact](../public/assets/match-continuation.html#10) · [Browse recordings](../public/assets/replays.html) · [Reproduce the study](ARENA.md)

## Two-star update · follow-up

[Watch the new capital finish on seed 879](../public/assets/match-second-star-879-Opus.html#20) · [All paired results](../replays/second-star/results.json)

I reran seeds 178, 879 and 1580 with swapped seats and both mirrors per map. All 12 used the same scripts and starting seeds as before. A repeat after the order validation fix reproduced every measured result. The changes were bundled, so the numbers cannot isolate any one rule.

| Metric | Original | Updated |
| --- | ---: | ---: |
| Median first VP turn | 19.5 | 13 |
| Games with both players scoring | 2 of 12 | 6 of 12 |
| Median duration in turns | 32.5 | 31 |
| Median peak cash across 24 seats | 877.5 | 188.5 |
| Capital wins | 0 | 2 |

Two stars now earn two VP. Both sides can earn points without controlling the center. In the new Opus mirror on 879, West won by capital occupation while trailing 55–59. Neon still won all six mixed-policy games. The mirror matches account for five of the six games with both sides scoring. The next question is whether human players have more comeback options. The scripts were unchanged and do not request transfers or stand ground. Dedicated tests cover those commands.

Trade now pays one bonus per two partners beyond four. Level 3 shipyards launch veterans and level 4 yards train idle nearby crews. Airfield works restore 60 or 100 HP to idle planes at those levels. These bonuses reuse buildings and XP. The original design ideas below are historical, including proposals that have not been implemented.

---

## What I would change first

Give players a reason to care about their second star and a reason to bring a damaged fleet home. I would keep one currency, make the first big unlock happen at level 2, and give level 3 a choice that changes what a veteran can do. Leave level 4 for a standout project. I would hold off on extra currencies, a full research screen and a match-ending superweapon until recovery and scoring feel good.

## What happened in the live game

Opus played west and Neon east through 24 simultaneous turns on seed 2026. Each saw a private MCP brief. We resumed from turn 10 by replaying submitted orders. The model-authored scripts finished turns 25–38. The [live-only recording](../public/assets/match-opening.html) stops before that handoff.

- **Turn 10** — West had five cities, East six. Both held one supplied star. The scouting race had revealed where to go, but neither had scored.
- **Turns 11–22** — Both players kept returning to Meridian. Each saw capture percentages changing without knowing who owned the progress. West kept buying another destroyer for 24 instead of buying level 3 for the same cost. East took Sable to level 4 by turn 14 and kept expanding on the flanks.
- **Turn 22** — West lost its carrier. East had a depleted wing and wanted to bring replacements from home. West wanted a way to keep pressure on Meridian without abandoning its position. Neither player could explain all their losses from the brief.
- **Turn 24** — West still held seven cities, East twelve. Each had one supplied star. Meridian was neutral at 11% capture. The score was 0–0 despite a five-city gap and the loss of a flagship. East began scoring on turn 26 in the scripted continuation and won 104–0 on turn 38.

The contrast between the players is useful. West never saw a compelling upgrade. East saved 98 to check what was available and concluded it could not replace a carrier. A carrier costs 100 and unaffordable purchases disappear. The second production slot actually opens at level 3. Even the player using it thought it came from level 4. Show the whole catalog with price, missing prerequisite and completion turn, plus a before/after preview on upgrade.

## What the experiments say

96 automated games, separate from the live recording. The 32 multiplayer recordings use two SDK clients through the private WebSocket server. Each script receives only its own view. Independent check reproduced all 2,098 scripted seat decisions. The other 64 games have metrics only.

| Experiment | Result | Interpretation |
| --- | --- | --- |
| 12 seeds, swap sides, 24 games | Neon policy won 24. Median 28 turns. | Both seats could win. The policies differed in many ways. Neon issued 306 direct attack orders and Opus issued none, relying on automatic engagement. This measures strategies, not model skill. |
| Same policy on both sides, 8 games | West won 3. Median 48 turns. East won all four Neon mirrors. | Too few mirrors to clear turn priority or pathfinding of side bias. [Opus mirror, seed 879](../public/assets/match-879-Opus.html#27) shows both sides scoring. |
| 12 games per policy against solo AI | Neon won 12, Opus won zero. | A flat difficulty reduction could miss the gap between exploration, focused play and automatic engagement. |
| 16 solo games passing with default automatic actions | AI first scored on median turn 21 and won on median turn 34. It scouted with fighters in 16 and deployed AWACS in zero. | It is expanding under fog. 81 of 96 first destinations were outside its current sight. Its expansion planner reads city locations directly. Test equal chart knowledge and AWACS use together. |
| Suppress one side's purchases of upgrades beyond level 2, 12 seeds per side | All 24 matched the baseline winner, VP totals and turn count. | West was Opus throughout. The filter removes submitted purchases, allows captured high-level cities and leaves the policy to spend future funds normally. No dedicated reinvestment strategy. Other matchups could differ. |

Across all 32 multiplayer games, all 64 seats took their first supplied star on turn 5. Each still held exactly one at turn 10. The loser finished on zero in 30 games. Of 38,218 submitted orders, 509 failed at resolution. These include movement failures after validation. See [match metrics](../replays/findings.json), [solo audit](../solo-audit.json) and [upgrade trial](../replays/progression.json).

**Map test.** Across 128 generated maps, the water paths from the opening destroyers to the nearest neutral, stars and capitals matched on both sides. Median nearest three star distances were 14, 47 and 53 water steps to capture range, ignoring traffic. That jump is the problem I would test before adding speed. On all 128 maps the opening saw one neutral and no stars. Launching AWACS over the carrier still revealed zero stars. Sending it 14 hexes east revealed exactly one every time. Symmetric distances do not guarantee equal play.

**Economy.** In paired games the median peak treasury was 394.5 for Neon and 83 for Opus. Neon only reached level 4 twice in 24 games. Opus reached it 22 times and lost all 24. Compare a player funding a replacement ship every turn with one that already has more money than jobs. A global income cut would hurt the first player too.

## Next playable experiment

1. **Make the second objective matter.** Test 0 / 2 / 5 / 8 / 11 VP per turn for one through five supplied stars. Keep the first star as a foothold. Show “1 more supplied star for +2” and the reason a captured star is offline. Separately test moving one outer pair closer to center. Keep fog over terrain. Compare first score, time in contention, lead changes, comeback wins and match length on the same side-swapped seeds. Change one variable at a time.
2. **Give fleets a second act.** Bring solo plane transfers to the duel interface. Preview healing and available hangar space. Try a level-2 shipyard tender that can service a displaced wing or repair a veteran away from port. It occupies production and requires supply. This gives the losing player a recovery choice and the winning player a reason to protect a route.
3. **One fork per city.** At level 2 show the next choice on the building card. At level 3 an airfield can refit an existing wing as interceptors or bombers. A shipyard can refit a veteran for escort or fast capture. Preserve XP, spend one production turn and use existing credits. A captured city keeps its buildings. Its new owner chooses the next refit. At level 4 allow one national project, such as a long-range expedition wing or a floating repair base. Show the alternative cost in ordinary ships. Test whether players pick both branches and whether the first refit sees action before the winner is clear.
4. **Two short modes.** In Convoy, score deliveries along a route that can be rerouted through a level-2 hub. In Breakwater, one player has a damaged fleet and must reconnect two isolated ports before a turn limit. Swap roles and compare delivery turns. Both exercise logistics and recovery without needing dozens of new units.

## Control notes

The solo Enter queue now stops for available city strikes separately from purchases. Enter again skips the opportunity. The agent interface now accepts coordinates, shows visible capture ownership, known stars, income, available boosts and missing friendly units and aircraft. It avoids attributing hidden causes. Older recordings preserve the information available at the time.

Next priorities are an explicit “stay here and engage” order, a route preview with the first known obstruction, preflight budget and range errors, and an optional local event history. Keep that history out of the way during normal Enter navigation. Test a cheap scout boat only after checking whether better AWACS guidance solves discovery.
