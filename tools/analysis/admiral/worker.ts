import {
  playPairedMatch,
  type MatchConfig,
  type PairedMatchResult,
  type SeatPolicy,
} from "./env";

export type WorkerRequest = Readonly<{
  readonly id: number;
  readonly policyA: SeatPolicy;
  readonly policyB: SeatPolicy;
  readonly config: MatchConfig;
}>;

export type WorkerResponse =
  | Readonly<{
      readonly id: number;
      readonly ok: true;
      readonly result: PairedMatchResult;
    }>
  | Readonly<{
      readonly id: number;
      readonly ok: false;
      readonly error: string;
    }>;

declare const self: {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse): void;
};

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    const result = playPairedMatch(req.policyA, req.policyB, req.config);
    self.postMessage({ id: req.id, ok: true, result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    self.postMessage({ id: req.id, ok: false, error: message });
  }
};
