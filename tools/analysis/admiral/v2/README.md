# Admiral V2 offline pilot

The neural player ranks port assignments for free destroyers with a movement order. Everything else, including exploration when the network delegates, comes from a deterministic Admiral player. Each seat receives only its own projected View. No learned weights or dependencies ship with Tidefront.

## Reproduce

Use Bun with the repo dependencies and an isolated Python 3.12 environment with PyTorch and NumPy. Run from the Tidefront root. Use a fresh output directory outside the repo. The small JSON files are the frozen generation 298 backbone and five V1 practice opponents.

```sh
v=tools/analysis/admiral/v2
out=../.admiral-runs/reproduction
python -m unittest discover -s "$v"
bun test tests/unit/admiral-v2.test.ts
python "$v/arena.py" "$out" "$v/backbone.json" "$v"/opponents/*.json
python -u "$v/train.py" "$out" "$v/backbone.json" --swaps --width 128 --iterations 12 > "$out/train.log"
python "$v/eval.py" practice "$v/backbone.json" baseline control "$out"/128-*.pt
```

Pick the checkpoint with the highest practice score against Veteran, breaking ties by mean VP margin. Freeze the selection before testing. Use a new, disjoint test block for future experiments. This pilot already used both the test and replication blocks in eval.py. The replication block starts at 8300047. Include the imitation and final RL checkpoints once each when comparing them with an intermediate winner.

```sh
python "$v/eval.py" replication "$v/backbone.json" baseline control "$checkpoint" > "$out/test.jsonl"
python "$v/compare.py" "$out/test.jsonl"
```

Optional latency checks require Chrome, ONNX and onnxruntime-web (tested with 1.31.1 installed in a separate directory).

```sh
python "$v/bench.py"
python "$v/export.py" "$out/model.onnx" "$checkpoint"
bun "$v/web-bench.ts" "$runtime/node_modules/onnxruntime-web/dist" "$out/model.onnx"
```

The export provides network scores, value and an auxiliary prediction on the independent greedy choices. The forecast summarizes sampled requests and does not account for inherited courses. Coordinated action allocation runs outside the graph. The Chrome fixture uses synthetic inputs for eight ships and thirteen ports, one WASM thread, 15 warmups and 100 measurements. It excludes downloads, engine work, feature computation and allocation.

## Learning signal and limits

- Eight compact Domination practice maps with varied starts, no trials, map seeds 100003 + 7919i. Each update uses fresh combat dice on the same maps. The league plays eight simultaneous self-play games, eight against Veteran and eight against a rotating opponent (Standard, frozen generation 298, initial Admiral). Both seats train in self-play.
- The first 12 supervised epochs use weak Veteran route labels inferred at turn boundaries. Retaining references to sunk ships preserves their last known destination. These are proxies for intent. A non-port route means defer to the backbone, which can choose a different route. The teacher's CPU acts after submitted orders are applied. Native CPU comparisons always put Admiral in seat zero.
- The shared ship/port encoder feeds an assignment policy, terminal value estimate and a three-turn forecast of port and VP difference. Outcomes are +1/-1 or zero for draws and the 55-turn cap. Full-state totals are evaluation and training targets only. The policy never consumes them. The forecast is trained only during RL. Reranking is disabled by default.
- The initial coordinated decoder (--coordinated) reserves every original target. The second decoder (--swaps) lets one ship take a later ship’s unique port assignment and passes its previous order to the displaced ship. Keeping a route combines the score of that port with the delegate score. Already reinforced ports, fixed orders from other unit types and held ports are unavailable for swaps. The engine gets the resulting moves. PPO sees the original sampled actions. PPO replays the same masks, normalizes terminal advantages and clips conditional per-ship ratios. This is a factorized approximation to joint PPO. The critic uses undiscounted match returns. Checkpoints store inference weights. The start flag warm-starts a fresh optimizer.
- Held-out compact seeds 6100037 + 7919i for i from 0 to 47. Standard and Veteran each play one match per seed. The frozen V1 opponent plays both seats per seed. Count draws as half. Resample paired maps 20,000 times, keeping both seats together. Count individual failed commands separately from rejected plans, which abort the run.
- A candidate qualifies for more testing at a ten percentage point gain over V1 against Veteran and over 50% against frozen V1. Attribute gains to the network only if the paired 95% interval against its own control excludes zero on the positive side. This tests strength on compact maps only. It says nothing about how enjoyable these opponents are for a human.

## Practice diagnostics

Run `python "$v/intervene.py" "$v/backbone.json" "$checkpoint"` to compare no neural overrides, overrides in the first ten rounds only, later overrides only and play throughout. Each uses identical practice maps with four new combat RNG offsets. Treat these as diagnostics. These maps also provided the training examples.

Each training update prints a sampled KL estimate and clipping fraction on the actual recorded decisions, plus critic MSE on that same batch before and after fitting. Forced decisions are excluded from the policy loss and KL metrics. The value function still learns on those turns. Each turn gets equal weight across its meaningful choices. A better fit to a batch does not establish a stronger player. Soft execution failures are counted in the engine's execution order, which moves individual attacks to the end of the list.

## Independent confirmation

After the 48-map replication, freeze the coordination-only, imitation, PPO update 3 (practice selection) and PPO update 12 agents. The following runs 1,024 more games against native Veteran on a third set of 256 maps (11000009 + 7919i). It compares each result to both coordination alone and imitation. Require positive lower 95% paired bounds for the practice selection against both before claiming added RL strength. No selecting another winner from these results.

```sh
python "$v/confirm.py" "$out" "$v/backbone.json" > "$out/confirm.jsonl"
python "$v/compare.py" --confirm "$out/confirm.jsonl"
```

## Results on the M4 Max

The frozen V1 benchmark and an initial 1,004,597-parameter player each beat Veteran 8 times on the first 48 test maps. The first coordinated rules won 18. That study used an earlier controller and conservative assignment masks. Keep its numbers separate from the replication.

On the replication block, the final coordinated rules won 21 of 48 against Veteran, compared with 5 for V1. Imitation and the practice-selected PPO update 3 each won 25. Update 12 won 27. Against frozen V1, the final rules won 58 of 96 and the selected policy won 61. The paired intervals for the neural gains over coordination alone included zero.

The independent 256-map confirmation against Veteran gave coordination alone 146 wins, imitation 140, update 3 142 and update 12 146. The selected policy gained 0.8 points over imitation (95% paired interval −2.7 to +4.3) and lost 1.6 points against coordination alone (−7.8 to +4.3). There were no rejected plans. For the selected policy 3,302 individual commands failed at execution, including 2,295 moves. The control had 3,198 failures. Frequency per order needs a denominator before comparing reliability.

Keep coordination as the baseline. Before investing in a larger trunk, give the network route feasibility, approach congestion and whole-fleet plan alternatives, then measure them with matched outcomes. More training could still help. The swap run covered only 288 matches and one training seed. Its 34,485-parameter exported network measured 0.1 ms median and 0.2 ms p95 in the Chrome fixture.
