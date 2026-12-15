import {
  playPairedMatch,
  type MatchConfig,
  type PairedMatchResult,
  type SeatPolicy,
} from "./env";
import type { WorkerRequest, WorkerResponse } from "./worker";

export type PairedTask = Readonly<{
  readonly policyA: SeatPolicy;
  readonly policyB: SeatPolicy;
  readonly config: MatchConfig;
}>;

export type MatchPool = {
  readonly size: number;
  runPairedBatch(tasks: readonly PairedTask[]): Promise<PairedMatchResult[]>;
  close(): void;
};

export function createMatchPool(workerCount: number): MatchPool {
  const count = Math.max(1, Math.trunc(workerCount));
  if (count === 1) {
    return {
      size: 1,
      async runPairedBatch(tasks) {
        return tasks.map((t) =>
          playPairedMatch(t.policyA, t.policyB, t.config),
        );
      },
      close() {},
    };
  }

  const workerUrl = new URL("./worker.ts", import.meta.url).href;
  const workers: Worker[] = [];
  const idle: number[] = [];
  let nextId = 1;
  let closed = false;

  type PendingJob = {
    readonly req: WorkerRequest;
    readonly resolve: (value: PairedMatchResult) => void;
    readonly reject: (reason: Error) => void;
  };

  const queue: PendingJob[] = [];
  const active = new Map<number, PendingJob>();

  const pump = () => {
    while (!closed && idle.length > 0 && queue.length > 0) {
      const workerIdx = idle.pop();
      const job = queue.shift();
      if (workerIdx === undefined || !job) break;
      active.set(job.req.id, job);
      workers[workerIdx].postMessage(job.req);
    }
  };

  for (let i = 0; i < count; i++) {
    const w = new Worker(workerUrl);
    w.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      const job = active.get(msg.id);
      active.delete(msg.id);
      idle.push(i);
      if (job) {
        if (msg.ok) job.resolve(msg.result);
        else job.reject(new Error(msg.error));
      }
      pump();
    };
    w.onerror = (event: ErrorEvent) => {
      const err = new Error(event.message || "Admiral worker error");
      for (const [, job] of active) job.reject(err);
      active.clear();
    };
    workers.push(w);
    idle.push(i);
  }

  const submit = (task: PairedTask): Promise<PairedMatchResult> =>
    new Promise((resolve, reject) => {
      if (closed) {
        reject(new Error("MatchPool is closed"));
        return;
      }
      const req: WorkerRequest = {
        id: nextId++,
        policyA: task.policyA,
        policyB: task.policyB,
        config: task.config,
      };
      queue.push({ req, resolve, reject });
      pump();
    });

  return {
    size: count,
    runPairedBatch(tasks) {
      return Promise.all(tasks.map((t) => submit(t)));
    },
    close() {
      if (closed) return;
      closed = true;
      for (const w of workers) w.terminate();
      workers.length = 0;
      idle.length = 0;
    },
  };
}
