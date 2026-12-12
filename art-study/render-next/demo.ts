import { convoy } from "./convoy";
import { scenes, prepare, sceneFrame } from "./sequences";
import { bake } from "./sky";
import { buildVesselGeometry } from "./src/client/render/chart-room/vessels";
import { create, specialties } from "./src/game/isles";
import { board } from "./src/client/render/archipelago";
import type { WebGLRenderer } from "three";
import { intel, setDive } from "./src/game/missions";
declare global {
  interface Window {
    renderer: WebGLRenderer;
    study: ReturnType<typeof setup>;
  }
}
declare const STUDY_QUALITY: "low" | "high" | "ultra";
function setup() {
  const g = create("domination");
  const start = performance.now();
  const b = board(g, STUDY_QUALITY);
  const r = window.renderer;
  r.info.autoReset = false;
  const build = performance.now() - start;
  const draw = (time = 3.2, dt = 1 / 60) => {
    r.info.reset();
    b.draw(time, dt, g.time, false);
  };
  let movement: ReturnType<typeof convoy> | undefined;
  function view(name: string) {
    b.home();
    if (
      name === "shelf-swap" ||
      name === "shelf-fresh" ||
      name === "shelf-old"
    ) {
      const op = g.op!;
      const water = [...op.chart]
        .map((id) => g.grid.tiles[id])
        .filter((t) => !t.land);
      b.recenter(-92, 0);
      b.magnify(1.65);
      for (const tile of water) tile.littoral = name === "shelf-fresh";
      draw(1, 1);
      // A new snapshot can change tile data without changing visibility.
      op.chart = new Set(op.chart);
      op.visionVersion++;
      if (name === "shelf-swap") for (const tile of water) tile.littoral = true;
    }
    if (name === "growth" || name === "growth-full") {
      const op = g.op!;
      const known = op.chart;
      op.chart = new Set([...known].filter((id) => g.grid.tiles[id].x < -95));
      b.recenter(-95, 1);
      b.magnify(2.1);
      draw(1, 1);
      const copy = r.copyTextureToTexture.bind(r);
      let uploads = 0;
      r.copyTextureToTexture = (...args) => {
        uploads++;
        if (name === "growth-full") args[1].needsUpdate = true;
        else copy(...args);
      };
      op.chart = known;
      draw(2, 1);
      r.copyTextureToTexture = copy;
      if (!uploads)
        throw Error("Reveal did not exercise partial depth uploads");
    }
    if (name.startsWith("convoy") || name === "underway")
      movement = convoy(g, b, name);
    if (scenes.includes(name)) prepare(g, b, name);
    if (name === "strait" || name === "strait-play") {
      const berths = [
        [-89.5, -1.74],
        [-86.94, -0.55],
        [-84.74, 1.78],
        [-85.63, -3.42],
        [-92.1, -2.9],
        [-93.9, 1.42],
        [-81.1, 1.3],
        [-81.84, -1.41],
        [-83.34, -3.97],
        [-82.81, 3.3],
        [-83.19, -0.37],
        [-81.79, 5.6],
      ];
      for (const [i, [x, z]] of berths.entries()) {
        const u = g.units[i];
        u.x = x;
        u.z = z;
        u.revealedUntil = 10;
      }
      intel(g);
      g.op!.visionVersion++;
      if (name === "strait") b.magnify(3.3);
      b.recenter(-86.9, -0.17);
    }

    if (name === "air" || name === "orbit") {
      g.remote = {
        lit: g.op!.chart,
        detected: new Set(),
        warnings: new Set(),
        canBlock: new Set(),
        echoes: [],
        planes: [
          {
            id: 12000,
            x: -80,
            y: 2.6,
            z: 2,
            size: 1.17,
            team: 0,
            lift: 1,
            model: "awacs",
          },
          {
            id: 12001,
            x: -81.85,
            y: 2.5,
            z: 1.3,
            size: 1.15,
            team: 0,
            lift: 1,
            model: "multirole",
          },
          {
            id: 12002,
            x: -78.25,
            y: 2.65,
            z: 2.85,
            size: 1.15,
            team: 1,
            lift: 1,
            model: "multirole",
          },
        ],
      };
      b.magnify(7.15);
      b.recenter(-80, 0);
      draw(2.5, 1);
      for (const p of g.remote.planes!) {
        p.x += 0.21;
        p.z -= 0.19;
      }
    }
    if (name.startsWith("port")) {
      const city = g.cities[0];
      if (!name.endsWith("live")) g.units[5].x = -90;
      for (const f of g.air.fighters) if (f.home < 0) f.grounded = true;
      city.level = Number(name[4]);
      city.buildings =
        name === "port3combined"
          ? ["walls", "aviation", "battery"]
          : name.startsWith("port4combined")
            ? ["walls", "aviation", "battery", "shipyard"]
            : specialties.some((v) => name.endsWith(v))
              ? specialties.filter((v) => name.endsWith(v))
              : name.endsWith("a")
                ? ["aviation", "shipyard", "factory", "tower"]
                : name.endsWith("b")
                  ? ["market", "depot", "battery", "walls"]
                  : [];
      g.op!.ports.set(city.tile, { team: 0, level: city.level });
      b.magnify(2.54);
      b.recenter(-95.25, 1.2);
    }
    if (name === "dive") {
      const u = g.units.find((v) => !v.team && v.kind === "submarine")!;
      b.magnify(9);
      b.recenter(u.x, u.z);
    }
    if (name === "harbor") {
      const city = g.cities[0];
      city.level = 4;
      city.buildings = ["aviation", "shipyard", "factory", "tower"];
      g.op!.ports.set(city.tile, { level: 4, team: 0 });
      b.magnify(4.56);
      b.recenter(-94.64, 1.07);
    }
    if (name === "town") {
      b.magnify(4.5);
      b.recenter(-95, 1);
    }
    if (name === "close") {
      b.magnify(1.65);
      b.recenter(-92, 0);
    }
    if (name === "islands") {
      b.magnify(1.65);
      b.recenter(-69, 0);
    }
    if (["lost", "erased", "tracked"].includes(name)) {
      const u = g.units.find((v) => v.team && v.kind === "submarine")!;
      u.x = -81.13;
      u.z = -1.38;
      u.submerged = true;
      u.revealedUntil = 9;
      b.magnify(3.4);
      b.recenter(u.x, u.z);
      draw(3.17, 1);
      if (name === "erased") g.units.splice(g.units.indexOf(u), 1);
      if (name === "lost") u.revealedUntil = 0;
    }
    if (["hidden", "removed", "revealed"].includes(name)) {
      const u = g.units[9];
      u.x = -81.13;
      u.z = -1.38;
      if (name === "removed") g.units.splice(9, 1);
      else if (name === "revealed") u.revealedUntil = 9;
      b.magnify(1.65);
      b.recenter(-81, 0);
    }
    if (name === "full" || name === "survey") {
      for (const c of g.cities)
        g.op!.ports.set(c.tile, { team: c.team, level: c.level });
      g.op!.chart = new Set(g.grid.tiles.map((t) => t.id));
      g.remote = {
        lit: g.op!.chart,
        detected: new Set(),
        warnings: new Set(),
        canBlock: new Set(),
        echoes: [],
      };
      b.magnify(name === "survey" ? 0.59 : 0.01);
      b.recenter(0, 0);
    }
    if (name === "vast") {
      b.magnify(0.01);
      b.recenter(0, 0);
    }
    if (name === "fleet" || name === "fleet-play") {
      g.units[9].revealedUntil = 10;
      const row = [0, 4, 1, 3, 5];
      for (const team of [0, 1]) {
        row.forEach((j, i) => {
          const u = g.units[j + team * 6];
          u.x = -85 + i * 2.6;
          u.z = -1.4 + team * 2.8;
        });
        const other = g.units[2 + team * 6];
        other.x = -88;
        other.z = 6 + team * 4;
      }
      intel(g);
      g.op!.visionVersion++;
      if (name === "fleet") b.magnify(3.2);
      b.recenter(-79.8, 0);
    }
    draw(3.2, 1);
    if (name === "air" || name === "orbit") draw(3.2, 1);
    if (name === "orbit") {
      b.magnify(1.8);
      b.recenter(-79.8, -0.19);
      draw(3.2, 1);
    }
    return {
      firstDraw: performance.now() - start - build,
      hex: b.scale * Math.sqrt(3),
      build,
      calls: r.info.render.calls,
      triangles: r.info.render.triangles,
      geometries: r.info.memory.geometries,
    };
  }
  async function bench() {
    const gl = r.getContext() as WebGL2RenderingContext;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const gpu = info
      ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
      : "unknown";
    const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    const raf = () =>
      new Promise<number>((resolve) => requestAnimationFrame(resolve));
    const cpu: number[] = [],
      times: number[] = [],
      frames: number[] = [],
      q: WebGLQuery[] = [];
    // Warm a real formation and include the tick, visibility and trail
    // updates. GPU timer queries exclude the JPEG encoder and readback.
    if (movement) for (let i = 0; i < 100; i++) movement(i);
    let last = await raf();
    for (let i = -12; i < 60; i++) {
      const t = await raf();
      const query = ext && i >= 0 ? gl.createQuery() : null;
      if (query) {
        q.push(query);
        gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      }
      const a = performance.now();
      if (movement) {
        r.info.reset();
        movement(i + 112);
      } else draw(4 + i / 60);
      const elapsed = performance.now() - a;
      if (query) gl.endQuery(ext.TIME_ELAPSED_EXT);
      if (i >= 0) {
        cpu.push(elapsed);
        frames.push(t - last);
      }
      last = t;
    }
    if (ext) {
      for (
        let i = 0;
        i < 60 && !gl.getQueryParameter(q.at(-1)!, gl.QUERY_RESULT_AVAILABLE);
        i++
      )
        await raf();
      const valid = !gl.getParameter(ext.GPU_DISJOINT_EXT);
      for (const v of q) {
        if (valid && gl.getQueryParameter(v, gl.QUERY_RESULT_AVAILABLE))
          times.push(gl.getQueryParameter(v, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(v);
      }
    }
    const stats = (v: number[]) => {
      v.sort((a, b) => a - b);
      return {
        n: v.length,
        median: v[Math.floor(v.length / 2)],
        p95: v[Math.floor(v.length * 0.95)],
      };
    };
    return {
      gpu,
      lastCalls: r.info.render.calls,
      lastTriangles: r.info.render.triangles,
      cpu: stats(cpu),
      gpuTime: stats(times),
      frame: stats(frames),
    };
  }

  function frame(kind: string, index: number) {
    const hz = ["dive", "harbor", "orbit"].includes(kind) ? 60 : 30;
    const t = index / hz,
      dt = 1 / hz;
    if (movement) {
      movement(index);
      return b.canvas.toDataURL("image/jpeg", 0.96).split(",")[1];
    }
    if (scenes.includes(kind)) sceneFrame(g, b, kind, index);
    else if (kind === "dive") {
      const u = g.units.find((v) => !v.team && v.kind === "submarine")!;
      if ((index === 48 || index === 232) && !setDive(g, u.id, index === 48))
        throw Error("Could not change depth");
    } else if (kind === "harbor") {
      const drift = 0.5 - 0.5 * Math.cos((Math.PI * index) / 539);
      b.recenter(-95.86 + 1.71 * drift, -1.96 + 3.11 * drift);
    } else if (kind === "orbit") {
      const plane = g.remote!.planes![0];
      const a = t * 0.94 + 0.87;
      plane.x = -80 + 0.813 * Math.cos(a);
      plane.z = 2 + 0.813 * Math.sin(a);
      plane.y = 2.6 + Math.sin(t * 1.4) * 0.071;
      if (index === 0) {
        g.remote!.planes = [plane];
        draw(3.199, 1);
      }
      b.recenter(plane.x, plane.z - plane.y * 0.75);
    } else {
      const carrier = g.units[0],
        escort = g.units[1],
        cruiser = g.units[4],
        target = g.units[7];
      if (index === 0) {
        g.units[2].x = -80.33;
        g.units[2].z = 3.18;
        g.units[3].z = -5.56;
        g.units[8].x = -78.2;
        g.units[9].z = 4.35;
        g.units[10].x = -79.96;
      }
      const turn = Math.max(0, t - 0.68);

      b.recenter(-86.9 + t * 0.31, -0.26);
      carrier.x = -90.93 + turn * 0.88;
      carrier.z = -2.61 + 0.13 * turn - 0.38 * Math.sin(turn);
      escort.x = -89.14 + turn * 1.18;
      escort.z = -0.97 + 0.12 * turn + 0.72 * Math.sin(turn * 1.13);
      cruiser.x = -88.11 + turn * 0.92;
      cruiser.z = -4.02 + 0.18 * turn;
      target.x = -82.8 - turn * 0.57;
      target.z = 2.47 + 0.39 * Math.sin(t * 1.1);
      if (index === 1) escort.path = [g.grid.nearest(-84, 0).id];
      if (index === 21) escort.path = [];
      if (index === 71) b.shot(escort, target);
      if (index === 82) b.burst(target.x, target.z, false);

      g.time = t;
      const f = g.air.fighters[0];
      if (index === 0) {
        draw(1, 1);
        draw(2, 1);
        draw(3.18, 1);
        f.scout = {
          x: -82,
          z: 1,
          start: 0,
          challenged: false,
          returning: null,
        };
      }
    }
    b.draw(3.2 + t, dt, g.time, kind === "strait" && index < 21);
    return b.canvas.toDataURL("image/jpeg", 0.96).split(",")[1];
  }
  return {
    frame,
    view,
    bench,
    draw,
    g,
    b,
    trace() {
      const model = buildVesselGeometry("carrier", 0);
      const t = performance.now();
      const { rays, vertices } = bake(model, 48);
      return { rays, vertices, ms: performance.now() - t };
    },
  };
}
window.study = setup();
