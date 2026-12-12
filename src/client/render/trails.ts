import * as T from "three";

// One dynamic mesh for all foam and condensation ribbons. Samples are bounded
// by real playback time so a fast turn never leaves a route across the map.
type Sample = { x: number; y: number; z: number; yaw: number; time: number };
type Track = { samples: Sample[]; air: boolean; power: number; seen: number };
export function trails(scene: T.Scene) {
  const tracks = new Map<number, Track>();
  const geometry = new T.BufferGeometry();
  const limit = 32768;
  const positions = new T.BufferAttribute(
    new Float32Array(limit * 3),
    3,
  ).setUsage(T.DynamicDrawUsage);
  const colors = new T.BufferAttribute(new Float32Array(limit * 4), 4).setUsage(
    T.DynamicDrawUsage,
  );
  geometry.setAttribute("position", positions);
  geometry.setAttribute("color", colors);
  const indices = [];
  for (let i = 0; i < limit; i += 4)
    indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
  geometry.setIndex(indices);
  const mesh = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
    }),
  );
  mesh.frustumCulled = false;
  scene.add(mesh);
  function sample(id: number, p: Sample, air: boolean, power: number) {
    let track = tracks.get(id);
    if (!track) {
      track = { samples: [], air, power, seen: p.time };
      tracks.set(id, track);
    }
    track.seen = p.time;
    const last = track.samples.at(-1);
    if (last && p.time - last.time < 0.024) return;
    if (last && Math.hypot(last.x - p.x, last.z - p.z) > 3)
      track.samples.length = 0;
    track.samples.push(p);
  }
  function draw(time: number) {
    let n = 0;
    for (const [id, { samples, air, power, seen }] of tracks) {
      if (seen !== time) {
        tracks.delete(id);
        continue;
      }
      const life = air ? 0.48 : 0.86;
      while (samples.length && time - samples[0].time > life) samples.shift();
      for (let i = 1; i < samples.length && n + 8 <= limit; i++) {
        const a = samples[i - 1],
          b = samples[i];
        const speed = Math.min(
          1,
          Math.hypot(a.x - b.x, a.z - b.z) /
            ((b.time - a.time) * (air ? 3 : 1.2)),
        );
        if (speed < 0.05) continue;
        for (const side of [-1, 1]) {
          for (const p of [a, b]) {
            const age = (time - p.time) / life;
            const width = air ? 0.057 : 0.055 + 0.085 * age;
            const offset = side * (air ? 0.21 : power * (0.21 + 0.72 * age));
            const sin = Math.sin(p.yaw),
              cos = Math.cos(p.yaw);
            const back = air ? 0.24 : 0.32 * power;
            for (const edge of [-1, 1]) {
              const out = offset + edge * width;
              positions.setXYZ(
                n,
                p.x - sin * back + cos * out,
                p.y,
                p.z - cos * back - sin * out,
              );
              colors.setXYZW(
                n++,
                0.7,
                0.96,
                1,
                (1 - age) ** 1.6 * speed * (air ? 0.72 : 0.68),
              );
            }
          }
        }
      }
    }
    geometry.setDrawRange(0, (n / 4) * 6);
    mesh.visible = n > 0;
    if (n)
      for (const attr of [positions, colors]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, n * attr.itemSize);
        attr.needsUpdate = true;
      }
  }
  return { sample, draw };
}
