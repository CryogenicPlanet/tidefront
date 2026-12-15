"""Run with python -m unittest discover -s tools/analysis/admiral/v2."""

import tempfile
import unittest
from pathlib import Path
import torch

from exchange import decode
from arena import exchange, fallback, simulate
from net import allocate, replay_logits, Fleet, encode, load, policy, save
from train import batch, examples, ppo


def board(n, m):
    return dict(
        ids=list(range(n)),
        tiles=list(range(m)),
        eligible=[True] * n,
        pairs=[[[0.01 * (1 + i + j)] * 18 for j in range(m)] for i in range(n)],
        **{"global": [0.0] * 12},
    )


class FleetTests(unittest.TestCase):
    def setUp(self):
        torch.manual_seed(123)
        torch.set_num_threads(1)
        self.net = Fleet(48)

    def test_mask_and_padding(self):
        small = board(2, 3)
        large = board(6, 13)
        empty = board(0, 0)
        for search in [False, True]:
            choose = policy(self.net, search=search)
            self.assertEqual(choose([empty, small, large])[1], choose([small])[0])
            self.assertEqual(choose([empty]), [[]])
        a = self.net(*encode([small]))
        b = self.net(*encode([small, large]))
        torch.testing.assert_close(a[0][0], b[0][0, :2, :4])
        torch.testing.assert_close(a[1][0], b[1][0])
        self.assertTrue((b[0][0, :, 4:] < -1e6).all())

    def test_roundtrip_and_joint_policy(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "pilot.pt"
            save(self.net, path)
            restored = load(path)
        f = board(3, 2)
        f["eligible"][1] = False
        self.assertEqual(policy(self.net)([f]), policy(restored)([f]))
        for actions in policy(restored, sample=True)([f] * 10):
            self.assertEqual(actions[1], 0)
            self.assertTrue(all(0 <= a <= 2 for a in actions))

    def test_discount_free_terminal_targets(self):
        rows = [
            (
                board(1, 1),
                dict(
                    labels=[0],
                    ports=[1, 1],
                    points=[i, 0],
                    winner=1 if i == 4 else None,
                ),
            )
            for i in range(5)
        ]
        data = list(examples(rows, 1))
        self.assertEqual(data[0][2:], (1, [0, -0.02]))
        self.assertEqual(data[4][2:], (1, [0, -0.04]))

    def test_reservations_in_sampling_and_ppo(self):
        logits = torch.tensor([[[1.0, 4.0, 6.0, 3.0]] * 5])
        reserved = torch.tensor([[False, False, True, False]])
        active = torch.tensor([[True, False, True, True, True]])
        chosen = allocate(logits, active, reserved, False)
        self.assertEqual(chosen.tolist(), [[1, 0, 3, 0, 0]])
        actions = chosen.masked_fill(~active, -1)
        replay = replay_logits(logits, actions, reserved)
        self.assertTrue(torch.equal(replay.argmax(-1).masked_fill(~active, 0), chosen))
        for _ in range(20):
            choices = allocate(logits, active, reserved, True)
            self.assertFalse((choices == 2).any())
            assigned = choices[choices != 0]
            self.assertEqual(len(assigned), len(assigned.unique()))
            replay = replay_logits(logits, choices, reserved)
            self.assertTrue((replay.gather(-1, choices.unsqueeze(-1)) > 0).all())

    def test_port_swaps(self):
        f = dict(
            eligible=[True] * 4,
            defaults=[1, 2, 3, 0],
            occupied=[False, False, False, True],
            ids=[1, 2, 3, 4],
            tiles=[11, 22, 33, 44],
        )
        scores = torch.tensor(
            [
                [
                    [1.0, 2.0, 9.0, 5.0, 10.0],
                    [1.0, 4.0, 5.0, 8.0, 10.0],
                    [1.0, 2.0, 3.0, 4.0, 10.0],
                    [1.0, 2.0, 3.0, 4.0, 10.0],
                ]
            ],
            requires_grad=True,
        )
        picks, masked = decode(scores, [f])
        self.assertEqual(picks.tolist(), [[2, 3, 0, 0]])
        self.assertEqual(exchange(f, picks[0].tolist()), [2, 3, 1, 0])
        for sample in [False, True]:
            picks, masked = decode(scores, [f], sample)
            _, replay = decode(scores, [f], actions=picks)
            torch.testing.assert_close(masked, replay)
            replay.log_softmax(-1).gather(-1, picks.unsqueeze(-1)).sum().backward()
            self.assertTrue(torch.isfinite(scores.grad).all())
        f["defaults"] = [0, 1, 2, 3]
        picks, _ = decode(scores, [f])
        self.assertEqual(picks[0, 0].item(), 0)
        f["defaults"] = [1, 2, 2, 3]
        _, masked = decode(scores, [f])
        self.assertTrue((masked[..., 2] < -1e7).all())
        self.assertTrue((masked[..., 4] < -1e7).all())

    def test_coordinated_paired_matches(self):
        backbone = Path(__file__).with_name("backbone.json")
        specs = [(100003, "frozen", 0), (100003, "frozen", 1)]
        control = simulate(specs, backbone, fallback, coordinated=True)
        self.assertEqual(control, simulate(specs, backbone, fallback, coordinated=True))
        net = Fleet(128, coordinated=True)
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "team.pt"
            save(net, path)
            restored = load(path)
        self.assertTrue(restored.coordinated)
        games = simulate(
            specs, backbone, policy(restored, sample=True), coordinated=True
        )
        for game, (_, _, seat) in zip(games, specs):
            for frames, actions, _ in game:
                picks = [i for i in actions[seat] if i]
                self.assertEqual(len(picks), len(set(picks)))
                self.assertTrue(all(not frames[seat]["reserved"][i - 1] for i in picks))
        stats = ppo(
            net,
            torch.optim.AdamW(net.parameters(), lr=0.0002),
            specs,
            games,
            batch(
                list(
                    examples(
                        [(f[seat], dict(r, labels=a[seat])) for f, a, r in games[-1]],
                        seat,
                    )
                )
            ),
        )
        self.assertGreater(stats["effective_actions"], 0)
        self.assertGreater(stats["sampled_kl"], 0)

    def test_real_games_and_gradient(self):
        specs = [(100003, "self", 0), (107922, "veteran", 0)]
        logs = simulate(specs, None, policy(self.net, sample=True))
        self.assertTrue(all(g[-1][2]["done"] for g in logs))
        teachers = batch(list(examples([(f[1], r) for f, _, r in logs[1]], 1)))
        before = {k: v.clone() for k, v in self.net.named_parameters()}
        ppo(self.net, torch.optim.AdamW(self.net.parameters()), specs, logs, teachers)
        for k, v in self.net.named_parameters():
            self.assertTrue(torch.isfinite(v).all(), k)
            self.assertFalse(torch.equal(v, before[k]), k)
        repeat = simulate([specs[1]], None, fallback)
        self.assertEqual(repeat, simulate([specs[1]], None, fallback))
