"""Export a dynamic single-board policy and a reference fixture for browser checks."""

import json
from pathlib import Path
import sys
import torch
from net import Fleet, load, allowed


class Player(torch.nn.Module):
    def __init__(self, net):
        super().__init__()
        self.net = net

    def forward(self, state, pairs, mask):
        scores, value, context = self.net(state, pairs, mask)
        scores = allowed(pairs, scores)
        return scores, value, self.net.predict(context, pairs, scores.argmax(-1))


if __name__ == "__main__":
    torch.manual_seed(1234)
    path = Path(sys.argv[1])
    model = Fleet(int(sys.argv[2])) if sys.argv[2].isdigit() else load(sys.argv[2])
    player = Player(model).eval()
    x = (
        torch.rand(1, 12),
        torch.rand(1, 8, 13, 18),
        torch.ones(1, 8, 13, dtype=torch.bool),
    )
    torch.onnx.export(
        player,
        x,
        str(path),
        input_names=["state", "pairs", "mask"],
        output_names=["scores", "value", "forecast"],
        opset_version=18,
        dynamo=False,
        dynamic_axes={
            "pairs": {1: "ships", 2: "ports"},
            "mask": {1: "ships", 2: "ports"},
        },
    )
    with torch.inference_mode():
        fixture = [t.flatten().tolist() for t in (*x[:2], *player(*x))]
    path.with_suffix(".json").write_text(json.dumps(fixture))
