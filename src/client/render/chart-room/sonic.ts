import type { Vector3 } from "three";
import type { effects } from "./effects";

type Stamp = ReturnType<typeof effects>["stamp"];

// The threshold is in board units per replay second. Latch once per fast
// pass so easing around the threshold doesn't produce a string of rings.
export class SonicPass {
  private x = 0;
  private z = 0;
  private last = -Infinity;
  private speed = 0;
  private armed = true;
  private start = -Infinity;
  private origin = { x: 0, y: 0, z: 0 };
  private angle = 0;
  private size = 0;

  sample(p: Vector3, time: number, clock: number, lift: number, size: number) {
    const dt = time - this.last;
    if (dt === 0) return;
    const dx = p.x - this.x,
      dz = p.z - this.z;
    this.x = p.x;
    this.z = p.z;
    this.last = time;
    if (dt < 0 || dt > 0.25 || lift < 0.6) {
      this.speed = 0;
      this.armed = true;
      this.start = -Infinity;
      return;
    }
    const speed = Math.hypot(dx, dz) / dt;
    this.speed += (speed - this.speed) * (1 - Math.exp(-dt * 12));
    if (this.speed < 4.5) this.armed = true;
    if (!this.armed || this.speed < 7.25 || clock - this.start < 1.35) return;
    this.start = clock;
    this.armed = false;
    this.origin = { x: p.x, y: p.y, z: p.z };
    this.angle = Math.atan2(-0.8 * dz, dx);
    this.size = size;
    return true;
  }

  draw(stamp: Stamp, p: Vector3, yaw: number, clock: number) {
    const age = clock - this.start;
    if (age < 0 || age >= 0.86) return;
    const t = age / 0.86;
    const radius = this.size * (1.2 + 5.2 * t);
    const o = this.origin;
    stamp(
      o.x,
      o.y,
      o.z,
      radius * 0.47,
      radius,
      this.angle,
      16,
      t,
      0,
      0,
      (1 - t) ** 2,
    );
    if (age >= 0.56) return;
    const a = Math.atan2(-0.8 * Math.cos(yaw), Math.sin(yaw));
    const spread = this.size * (1.3 + 0.95 * Math.min(1, age * 8));
    stamp(
      p.x,
      p.y,
      p.z,
      spread,
      spread,
      a,
      15,
      age,
      0,
      0,
      Math.sin(Math.PI * (age / 0.56) ** 0.66),
    );
  }
}
