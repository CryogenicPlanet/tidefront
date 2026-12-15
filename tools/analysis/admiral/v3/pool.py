from pathlib import Path
import subprocess
import json
import concurrent.futures


class Arena:
    def __init__(self, n=8, script="league.ts"):
        self.workers = [
            subprocess.Popen(
                ["bun", str(Path(__file__).with_name(script))],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                text=True,
            )
            for i in range(n)
        ]

    def run(self, tasks):
        def job(pair):
            p, batch = pair
            print(json.dumps(batch), file=p.stdin, flush=True)
            return json.loads(p.stdout.readline())

        batches = [tasks[i :: len(self.workers)] for i in range(len(self.workers))]
        with concurrent.futures.ThreadPoolExecutor(len(batches)) as e:
            return [
                r for group in e.map(job, zip(self.workers, batches)) for r in group
            ]

    def close(self):
        for p in self.workers:
            p.stdin.close()
            p.wait()


layouts = ["classic", "fjords", "atolls", "canal"]
