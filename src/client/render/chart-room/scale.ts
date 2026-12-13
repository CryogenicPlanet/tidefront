// Chart-room units. Keep presentation, harbor clearance and wake sizes together.
type Hull = { scale: [number, number, number]; length: number; width: number };
export const hulls: Readonly<Record<string, Hull | undefined>> = {
  frigate: { scale: [0.7, 0.731, 0.85], length: 1.04, width: 0.19 },
  destroyer: { scale: [0.8, 0.745, 1.105], length: 1.71, width: 0.2 },
  cruiser: { scale: [0.89, 0.85, 1.105], length: 1.89, width: 0.43 },
  submarine: { scale: [0.82, 0.82, 1.09], length: 1.72, width: 0.164 },
  supply: { scale: [1.1, 1.02, 1.055], length: 1.68, width: 0.4 },
  landing: { scale: [0.94, 0.9, 1.2], length: 2.04, width: 0.39 },
  battleship: { scale: [1.06, 1.06, 1.06], length: 2.12, width: 0.43 },
  carrier: { scale: [1, 1, 1], length: 2.04, width: 0.47 },
  transport: { scale: [0.84, 0.86, 0.905], length: 1.08, width: 0.36 },
};
