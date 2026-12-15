import { unitAudio } from "../../unit-audio";
import * as T from "three";
import { fogOrder } from "./fog";
import type { PlaySound } from "../../game-audio";
import type { State } from "../../../game/isles";

function glowMap() {
  const size = 64,
    pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = (2 * ((i % size) + 0.5)) / size - 1,
      y = (2 * (Math.floor(i / size) + 0.5)) / size - 1;
    const r = Math.hypot(x, y);
    pixels.fill(255, i * 4, i * 4 + 3);
    pixels[i * 4 + 3] = 255 * Math.max(0, 1 - r) ** 3.6;
  }
  const map = new T.DataTexture(pixels, size, size);
  map.magFilter = map.minFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function samDisplay(scene: T.Scene, g: State, play?: PlaySound) {
  const flights = new WeakMap<
    object,
    { age: number; time: number; position: T.Vector3; fade: number }
  >();
  // Store one frame of visible samples only. A lethal hit removes its aircraft
  // before the effect draws, and a concealed contact must never be extrapolated.
  const audible: { fade: number }[] = [];
  const previousPlanes = new Map<number, T.Vector3>();
  const rod = new T.CylinderGeometry(1, 1, 1, 8);
  const spark = glowMap();
  const up = new T.Vector3(0, 1, 0),
    start = new T.Vector3(),
    end = new T.Vector3(),
    dir = new T.Vector3(),
    local = new T.Vector3();
  function create() {
    const group = new T.Group();
    const optics = {
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      toneMapped: false,
    } as const;
    const beam = (color: number) =>
      new T.Mesh(rod, new T.MeshBasicMaterial({ ...optics, color }));
    const glow = (color: number) =>
      new T.Sprite(new T.SpriteMaterial({ ...optics, map: spark, color }));
    const beams = [beam(0xff9474), beam(0xff3e20), beam(0xff280b)];
    const flash = [
      glow(0xfff0cd),
      glow(0xff4316),
      glow(0xff9440),
      glow(0xffbf56),
    ];
    for (const part of [...beams, ...flash]) {
      part.layers.set(1);
      part.renderOrder = fogOrder + 2;
      group.add(part);
    }
    scene.add(group);
    return { group, beams, flash };
  }
  const pool: ReturnType<typeof create>[] = [];
  const smooth = T.MathUtils.smoothstep;
  const tracked = new WeakMap<T.Object3D, number>();
  function aim(
    head: T.Object3D,
    point: T.Vector3 | undefined,
    now: number,
    locked: boolean,
  ) {
    if (!head.parent) return;
    const previous = tracked.get(head) ?? now - 0.05;
    const ease = locked
      ? 1
      : 1 - Math.exp(-13 * Math.min(0.12, Math.max(0, now - previous)));
    tracked.set(head, now);
    if (point) head.parent.worldToLocal(local.copy(point)).sub(head.position);
    const yaw = point ? Math.atan2(local.x, local.z) : 0;
    const delta = yaw - head.rotation.y;
    const tilt = point ? Math.atan2(local.y, Math.hypot(local.x, local.z)) : 0;
    head.rotation.set(
      T.MathUtils.lerp(head.rotation.x, -Math.min(0.54, tilt), ease),
      head.rotation.y + Math.atan2(Math.sin(delta), Math.cos(delta)) * ease,
      0,
      "YXZ",
    );
  }
  return {
    draw(
      objects: ReadonlyMap<string, T.Object3D>,
      planes: ReadonlyMap<number, T.Object3D>,
      dt: number,
      scale: number,
      planning: boolean,
    ) {
      const now = g.remote?.playbackTime ?? g.settling?.now ?? g.time;
      // Anticipate the strike using only aircraft already visible on this board.
      // Drive the hinge before contact so the flash and the damage start together.
      for (const u of g.units) {
        if (u.kind !== "armor" || u.hp <= 0) continue;
        const vehicle = objects.get("u" + u.id);
        const head = vehicle?.getObjectByName("optics");
        if (!head || !vehicle?.visible) continue;
        let closest: T.Object3D | undefined,
          best = 12 * 12;
        for (const plane of planes.values()) {
          if (
            !plane.visible ||
            !plane.userData.airborne ||
            plane.userData.aircraftTeam === u.team
          )
            continue;
          const d = vehicle.position.distanceToSquared(plane.position);
          if (d < best) {
            best = d;
            closest = plane;
          }
        }
        aim(head, closest?.getWorldPosition(end), now, false);
      }
      // A replay may drop a sample entirely between frames.
      for (const previous of audible) previous.fade = 0;
      audible.length = 0;
      let count = 0;
      for (const event of g.samEffects ?? []) {
        // Replay events are already sight-filtered at the firing tick. A
        // newly revealed source may have no hull in the opening snapshot.
        if (!g.remote && event.source !== undefined && !objects.has("u" + event.source))
          continue;
        let flight = flights.get(event);
        const fresh = !flight;
        if (!flight) {
          const last =
            event.plane === undefined
              ? undefined
              : previousPlanes.get(event.plane);
          flight = {
            age: Math.max(0, now - event.time),
            time: now,
            fade: 0,
            position:
              last?.clone() ??
              new T.Vector3(
                event.to.x,
                event.plane === undefined ? 0.51 : 1.4,
                event.to.z,
              ),
          };
          flights.set(event, flight);
        } else {
          // At settlement the simulation rewinds to the turn boundary, then
          // pauses for orders. A flash cannot rewind or live forever there.
          flight.age +=
            planning || now < flight.time ? Math.max(0, dt) : now - flight.time;
          flight.time = now;
        }
        const t = flight.age;
        if (t >= (event.gun ? 0.32 : 0.87)) continue;
        const plane =
          event.plane === undefined ? undefined : planes.get(event.plane);
        if (plane?.visible) plane.getWorldPosition(flight.position);
        end.copy(flight.position);
        const vehicle = objects.get("u" + event.source);
        const optics = vehicle?.getObjectByName("optics");
        if (optics?.parent) {
          aim(optics, end, now, true);
          optics.localToWorld(start.set(0.092, 0, 0.297));
        } else start.set(event.from.x, 0.48, event.from.z);
        const fade = event.gun
          ? 1 - smooth(t, 0.19, 0.32)
          : 1 - smooth(t, 0.68, 0.87);
        flight.fade = fade;
        audible.push(flight);
        if (fresh) {
          if (event.gun) play?.("aa", start.x, start.z);
          else play?.(unitAudio.armor.action.attack, start.x, start.z, flight);
        }
        const { group, beams, flash } = (pool[count] ??= create());
        count++;
        group.visible = true;
        dir.subVectors(end, start);
        const length = dir.length();
        dir.normalize();
        const pulse = fade * (0.92 + 0.08 * Math.sin(t * 61));
        beams.forEach((part, i) => {
          if (event.gun) {
            const f = (t * 5 + i / 3) % 1;
            part.position.lerpVectors(start, end, 0.05 + f * 0.9);
            part.quaternion.setFromUnitVectors(up, dir);
            const w = Math.max(0.009, 0.75 / scale);
            part.scale.set(w, length * 0.09, w);
            part.material.color.setHex(0xffce77);
            part.material.opacity = fade;
            return;
          }
          part.material.color.setHex([0xff9474, 0xff3e20, 0xff280b][i]);
          part.position.lerpVectors(start, end, 0.5);
          part.quaternion.setFromUnitVectors(up, dir);
          const width = Math.max(
            [0.004, 0.009, 0.021][i] * pulse,
            [0.7, 1.15, 1.95][i] / Math.max(1, scale),
          );
          part.scale.set(width, length, width);
          part.material.opacity = [1, 0.46, 0.095][i] * fade;
        });
        flash.forEach((part, i) => {
          part.position.copy(i === 2 ? end : start);
          const initial = 1 + 0.58 * Math.exp(-15 * t);
          const radius = [0.17, 0.43, 0.28, 0.32][i] * pulse * initial;
          part.scale.set(radius, i === 3 ? 0.035 : radius, 1);
          part.material.opacity = (i === 1 ? 0.69 : 1) * fade;
        });
      }
      for (const id of previousPlanes.keys()) {
        if (!planes.get(id)?.visible) previousPlanes.delete(id);
      }
      for (const [id, plane] of planes) {
        if (!plane.visible) continue;
        const point = previousPlanes.get(id) ?? new T.Vector3();
        previousPlanes.set(id, plane.getWorldPosition(point));
      }
      for (let i = count; i < pool.length; i++) pool[i].group.visible = false;
    },
    dispose() {
      for (const previous of audible) previous.fade = 0;
      audible.length = 0;
      previousPlanes.clear();
      for (const { group, beams, flash } of pool) {
        scene.remove(group);
        for (const part of [...beams, ...flash]) part.material.dispose();
      }
      rod.dispose();
      spark.dispose();
    },
  };
}
