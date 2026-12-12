import type { Command, View } from "../../src/multiplayer/duel";

export type Replay = {
  names: [string, string];
  liveTurns?: number;
  seed: number;
  frames: [View, View][];
  orders: [Command[], Command[]][];
  failed: [number[], number[]][];
};

// This function travels with the recording. Keep it free of module references.
function watch(recording: Replay) {
  const { frames, names, orders, failed } = recording;
  const el = (id: string) => document.getElementById(id)!;
  const canvas = document.querySelector("canvas")!,
    ctx = canvas.getContext("2d")!;
  const slider = document.querySelector("input")!,
    speed = document.querySelector("select")!;
  const { width: w, height: h } = frames[0][0];
  const last = frames.length - 1;
  const teams = [0, 1] as const;
  type Seat = (typeof teams)[number];
  type Point = { x: number; z: number };
  type Port = View["cities"][number];
  type Ship = View["units"][number];
  const aqua = "#6edcff",
    red = "#ff9279",
    paper = "#fff6d9",
    gold = "#ffd074",
    ink = "#091b28";
  const paint = (side: number) =>
    side === 0 ? aqua : side === 1 ? red : paper;
  const codes = {
    supply:"SU", landing:"LA",
    frigate: "F",
    battleship: "B",
    destroyer: "D",
    carrier: "CV",
    cruiser: "CR",
    submarine: "S",
    armor: "T",
  };
  const unitName = (u: Ship) =>
    (u.kind === "armor" ? "tank" : u.kind) + " " + u.id;
  const tile = (i: number) => ({
    x: ((i % w) + 0.5 * (Math.floor(i / w) % 2) - (w - 1) / 2) * Math.sqrt(3),
    z: (Math.floor(i / w) - (h - 1) / 2) * 1.5,
  });
  const coords = Array.from({ length: w * h }, (_, i) => tile(i));
  let index = 0,
    seat: Seat | null = null,
    timer: number | undefined;
  const cam = { x: 0, z: 0, zoom: 1 };
  let scale = 1;
  const center = (p: Point) => {
    cam.x = p.x;
    cam.z = p.z;
    cam.zoom = Math.max(cam.zoom, 2.6);
    draw();
  };
  const reset = () => {
    cam.x = cam.z = 0;
    cam.zoom = 1;
    draw();
  };
  const point = (p: Point) => ({
    x: canvas.clientWidth / 2 + (p.x - cam.x) * scale,
    y: canvas.clientHeight / 2 + (p.z - cam.z) * scale,
  });
  const markers: { x: number; y: number; label: string }[] = [];
  function groups(frame: [View, View]) {
    const cities = new Map<number, Port>();
    const units: Ship[] = [];
    for (const t of teams) {
      if (seat !== null && seat !== t) continue;
      for (const city of frame[t].cities) {
        const prior = cities.get(city.tile);
        if (!prior || city.own || (!prior.live && city.live))
          cities.set(city.tile, city);
      }
      for (const u of frame[t].units) if (seat !== null || u.own) units.push(u);
    }
    return { cities, units };
  }
  function draw() {
    const frame = frames[index];
    const { cities, units } = groups(frame);
    const views = seat === null ? frame : [frame[seat]];
    const W = canvas.clientWidth,
      H = canvas.clientHeight,
      dpr = Math.min(window.devicePixelRatio, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.scale(dpr, dpr);
    el("hover").textContent = "";
    markers.length = 0;
    scale =
      Math.min((W - 22) / ((w + 1) * Math.sqrt(3)), (H - 22) / (h * 1.5 + 2)) *
      cam.zoom;
    const land = new Set(views.flatMap((v) => v.land)),
      chart = new Set(views.flatMap((v) => v.chart));
    const sight = views.flatMap((v) => v.sight);
    const lit = views[0].lit ? new Set(views.flatMap((v) => v.lit)) : null;
    const mountains = new Set(views.flatMap((v) => v.mountains ?? [])),
      shelf = new Set(views.flatMap((v) => v.littoral ?? []));
    const fog = new Set<number>();
    const hex = new Path2D();
    for (let a = 0; a < 6; a++)
      hex.lineTo(Math.sin((a * Math.PI) / 3), Math.cos((a * Math.PI) / 3));
    hex.closePath();
    ctx.save();
    ctx.translate(W / 2 - cam.x * scale, H / 2 - cam.z * scale);
    ctx.scale(scale, scale);
    const hexAt = (i: number, size: number, color: string) => {
      const p = coords[i];
      ctx.save();
      ctx.translate(p.x, p.z);
      ctx.scale(size, size);
      ctx.fillStyle = color;
      ctx.fill(hex);
      ctx.restore();
    };
    for (const [i, p] of coords.entries()) {
      if (
        Math.abs(p.x - cam.x) * scale > W / 2 + scale ||
        Math.abs(p.z - cam.z) * scale > H / 2 + scale
      )
        continue;
      const known = chart.has(i);
      const live =
        known &&
        (lit
          ? lit.has(i)
          : sight.some(
              (s) =>
                (s.x - p.x) ** 2 + (s.z - p.z) ** 2 <= s.radius ** 2 + 1e-5,
            ));
      if (!live) fog.add(i);
      hexAt(
        i,
        0.976,
        shelf.has(i)
          ? live
            ? "#249894"
            : "#1b545a"
          : live
            ? "#155575"
            : known
              ? "#17374d"
              : "#0b2335",
      );
    }
    for (const i of land) hexAt(i, 1.29, fog.has(i) ? "#294b54" : "#2b8791");
    for (const i of land) {
      hexAt(i, 1.02, fog.has(i) ? "#59706b" : "#e6ce91");
      hexAt(
        i,
        0.87,
        mountains.has(i)
          ? fog.has(i)
            ? "#7e8792"
            : "#eee7da"
          : fog.has(i)
            ? "#425956"
            : i % 4 === 0
              ? "#80ad83"
              : "#94bb88",
      );
    }
    for (const v of views) {
      for (const e of v.echoes ?? []) {
        const p = coords[e.tile];
        ctx.beginPath();
        ctx.arc(p.x, p.z, e.radius * Math.sqrt(3), 0, Math.PI * 2);
        ctx.setLineDash([3 / scale, 4 / scale]);
        ctx.strokeStyle = "#ffca64";
        ctx.lineWidth = 1.5 / scale;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      for (const u of v.units)
        if (u.area) {
          ctx.beginPath();
          ctx.arc(u.x, u.z, 3 * Math.sqrt(3), 0, Math.PI * 2);
          ctx.strokeStyle = "#ffaf48";
          ctx.lineWidth = 1.5 / scale;
          ctx.stroke();
        }
      const closed = new Set((v.blockades ?? []).flatMap((r) => r.path));
      ctx.globalAlpha = 0.75;
      for (const i of v.lanes) {
        const p = coords[i];
        ctx.fillStyle = closed.has(i) ? "#ffbc55" : paint(v.team);
        ctx.beginPath();
        ctx.arc(p.x, p.z, Math.max(0.1, 1.25 / scale), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    const label = (x: number, y: number, text: string, color: string) => {
      ctx.font = "bold 11px system-ui";
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      ctx.lineWidth = 4;
      ctx.lineJoin = "round";
      ctx.strokeStyle = ink;
      ctx.strokeText(text, x, y);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
    };
    const circle = (
      p: Point,
      r: number,
      fill: string,
      border: string,
      line = 1.2,
    ) => {
      const { x, y } = point(p);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = line;
      ctx.strokeStyle = border;
      ctx.stroke();
    };
    if (index > 0) {
      const prior = frames[index - 1];
      for (const v of views) {
        const t = v.team,
          old = prior[t];
        for (const order of orders[index - 1]?.[t] ?? []) {
          if (!("target" in order)) continue;
          const from =
            order.kind === "attack"
              ? old.units.find((u) => u.id === order.id)
              : coords[order.id];
          const to = old.units.find((u) => u.id === order.target);
          if (!from || !to) continue;
          const a = point(from),
            b = point(to);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 - 14, b.x, b.y);
          ctx.strokeStyle = gold;
          ctx.lineWidth = 1.8;
          ctx.setLineDash([5, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
          circle(to, 14, "#ffb73322", gold);
        }
        for (const u of v.units) {
          if (!u.own) continue;
          const prev = old.units.find((p) => p.id === u.id);
          if (!prev) continue;
          if (u.hp < prev.hp) circle(u, 13, "#ff604944", red);
          const a = point(prev),
            b = point(u);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = paint(t);
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }
    }
    for (const v of views)
      for (const f of v.planes) {
        if (!f.position) continue;
        const { x, y } = point(f.position),
          color = paint(v.team);
        if (f.model === "awacs") {
          ctx.setLineDash([3, 5]);
          circle(
            f.position,
            13 * Math.sqrt(3) * scale,
            color + "09",
            color + "a0",
          );
          ctx.setLineDash([]);
        }
        label(x, y, "✈", color);
        markers.push({
          x,
          y,
          label:
            names[v.team] +
            " · " +
            f.model.toUpperCase() +
            " · " +
            f.hp +
            " HP",
        });
      }
    for (const c of cities.values()) {
      const p = coords[c.tile],
        { x, y } = point(p),
        color = paint(c.team);
      ctx.globalAlpha = c.live ? 1 : 0.65;
      const big = c.star || c.capital;
      circle(p, big ? 10 : 5, ink, color, big ? 2 : 1.6);
      if (big) label(x, y, c.star ? "★" : "⚑", c.star ? gold : color);
      if (big || scale > 7) label(x, y - 17, c.name, color);
      if (c.own && !c.own.supplied) label(x + 9, y + 6, "!", red);
      ctx.globalAlpha = 1;
      markers.push({
        x,
        y,
        label:
          c.name +
          " · Lv " +
          c.level +
          " · " +
          (c.team === -1 ? "Neutral" : names[c.team]) +
          (c.star ? " · Star port" : "") +
          (c.live ? "" : " · Last seen"),
      });
    }
    for (const u of units) {
      const { x, y } = point(u),
        color = paint(u.team);
      const code = codes[u.kind];
      ctx.fillStyle = color;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(x - 9, y - 7, 18, 14, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.font = "bold 10px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(code, x, y);
      if (u.hp < u.max) {
        ctx.fillRect(x - 9, y + 8, 18, 3);
        ctx.fillStyle = u.hp / u.max < 0.4 ? red : "#93f4be";
        ctx.fillRect(x - 9, y + 8, (18 * u.hp) / u.max, 3);
      }
      markers.push({
        x,
        y,
        label:
          names[u.team] +
          " · " +
          unitName(u) +
          " · " +
          Math.ceil(u.hp) +
          "/" +
          u.max +
          " HP",
      });
    }
  }
  function show(n: number) {
    index = Math.max(0, Math.min(n, last));
    const frame = frames[index],
      old = frames[index - 1];
    slider.value = String(index);
    el("turn").textContent = index ? "Turn " + index : "Opening";
    if (recording.liveTurns !== undefined)
      el("seed").textContent =
        "Chart " +
        recording.seed +
        (index <= recording.liveTurns
          ? " · Live decisions through turn " + recording.liveTurns
          : " · Scripted from turn " + (recording.liveTurns + 1));
    const winner = frame[0].winner;
    el("result").textContent =
      winner === null
        ? index === last
          ? "Recording ends"
          : "100 VP or capital"
        : winner === -1
          ? "Draw"
          : names[winner] +
            (frame[0].points[winner] >= 100 ? " · VP win" : " · Capital win");
    const log = el("log");
    log.replaceChildren();
    log.scrollTop = 0;
    const entry = (text: string, t: number, p?: Point) => {
      const row = document.createElement("button");
      row.style.setProperty("--side", paint(t));
      row.textContent = text;
      if (p) {
        row.onclick = () => {
          pause();
          center(p);
        };
        row.title = "Locate on chart";
      } else row.disabled = true;
      log.append(row);
    };
    for (const t of teams) {
      const v = frame[t];
      el("pts" + t).textContent = String(v.points[t]) + " VP";
      el("bar" + t).style.width = Math.min(100, v.points[t]) + "%";
      const own = v.units.filter((u) => u.own),
        ports = v.cities.filter((c) => c.own);
      const reveal = seat === null || seat === t;
      el("stats" + t).textContent = reveal
        ? "★ " +
          v.controlled +
          "  ·  ◆ " +
          v.cash +
          "  ·  " +
          ports.length +
          (ports.length === 1 ? " port  ·  " : " ports  ·  ") +
          own.length +
          (own.length === 1 ? " unit" : " units")
        : "Private";
      if (!reveal) continue;
      if (!old) {
        entry(
          names[t] +
            " · " +
            own.length +
            " units at " +
            (ports.find((c) => c.capital)?.name ?? "home"),
          t,
          own[0],
        );
        continue;
      }
      const prev = old[t];
      for (const c of ports) {
        const p = prev.cities.find((p) => p.tile === c.tile)?.own;
        if (!p)
          entry("Captured " + c.name + (c.star ? " ★" : ""), t, tile(c.tile));
        else if (c.own!.supplied !== p.supplied)
          entry(
            c.name + (c.own!.supplied ? " resupplied" : " cut off"),
            t,
            tile(c.tile),
          );
      }
      for (const u of prev.units.filter((u) => u.own)) {
        const now = own.find((p) => p.id === u.id);
        if (!now) entry("Lost " + unitName(u), t, u);
        else if (now.hp < u.hp)
          entry(
            unitName(u) + "  −" + Math.round(u.hp - now.hp) + " HP",
            t,
            now,
          );
      }
      for (const u of own)
        if (!prev.units.some((p) => p.id === u.id))
          entry("Deployed " + unitName(u), t, u);
      for (const f of prev.planes)
        if (!v.planes.some((p) => p.id === f.id))
          entry("Lost " + f.model + " " + f.id, t, f.position ?? undefined);
      const gain = v.points[t] - prev.points[t];
      if (gain) entry(names[t] + "  +" + gain + " VP", t);
    }
    if (!log.childElementCount) entry("No change of control or losses", -1);
    if (old)
      for (const t of teams) {
        if (seat !== null && seat !== t) continue;
        const head = document.createElement("h3");
        head.textContent = names[t] + " · Orders";
        log.append(head);
        const list = orders[index - 1]?.[t] ?? [];
        if (!list.length) entry("Passed", t);
        const prev = old[t];
        list.forEach((o, i) => {
          const reject = failed[index - 1]?.[t]?.includes(i + 1);
          const isCity = ["air", "battery", "buy", "cancel"].includes(o.kind);
          const isPlane =
            o.kind === "rebase" || o.kind === "patrol" || o.kind === "scout";
          const actor = isCity
            ? prev.cities.find((c) => c.tile === o.id)?.name
            : isPlane
              ? "Plane " + o.id
              : codes[prev.units.find((u) => u.id === o.id)?.kind ?? "armor"] +
                o.id;
          const target =
            "target" in o
              ? prev.units.find((u) => u.id === o.target)
              : undefined;
          const dest =
            "base" in o
              ? o.base < 0
                ? coords[-1 - o.base]
                : prev.units.find((u) => u.id === o.base)
              : "tile" in o
                ? coords[o.tile]
                : (target ??
                  (isCity
                    ? coords[o.id]
                    : prev.units.find((u) => u.id === o.id)));
          const detail =
            "base" in o
              ? "→ " +
                (o.base < 0
                  ? prev.cities.find((c) => c.tile === -1 - o.base)?.name
                  : "Carrier #" + o.base)
              : "job" in o
                ? o.job
                : "tile" in o
                  ? "→ " + (o.tile % w) + ", " + Math.floor(o.tile / w)
                  : target
                    ? "→ " + unitName(target)
                    : "on" in o
                      ? o.on
                        ? "on"
                        : "off"
                      : "";
          entry(
            (reject ? "Failed · " : "") + actor + " · " + o.kind + " " + detail,
            t,
            dest,
          );
        });
      }
    draw();
  }
  function pause() {
    clearInterval(timer);
    timer = undefined;
    el("play").textContent = "▶ Play";
  }
  function play() {
    if (timer !== undefined) {
      pause();
      return;
    }
    if (index === last) show(0);
    el("play").textContent = "Ⅱ Pause";
    timer = window.setInterval(
      () => {
        show(index + 1);
        if (index === last) pause();
      },
      1500 / Number(speed.value),
    );
  }
  function jump(n: number) {
    pause();
    show(n);
  }
  el("play").onclick = play;
  el("prev").onclick = () => jump(index - 1);
  el("next").onclick = () => jump(index + 1);
  speed.onchange = () => {
    if (timer !== undefined) {
      pause();
      play();
    }
  };
  slider.max = String(last);
  slider.oninput = () => jump(Number(slider.value));
  el("total").textContent = "/ " + last;
  el("seed").textContent = "Chart " + recording.seed;
  for (const t of teams) {
    el("name" + t).textContent = names[t];
    el("seat" + t).textContent = names[t];
  }
  for (const t of [null, ...teams]) {
    const b = el("seat" + t);
    b.onclick = () => {
      seat = t;
      if (canvas.clientWidth < 600) {
        const focus =
          t === null ? undefined : frames[index][t].units.find((u) => u.own);
        cam.x = focus?.x ?? 0;
        cam.z = focus?.z ?? 0;
        cam.zoom = focus ? 3 : 1;
      }
      document
        .querySelectorAll("nav button")
        .forEach((e) => e.setAttribute("aria-pressed", String(e === b)));
      show(index);
    };
  }
  el("fit").onclick = reset;
  const zoom = (
    ratio: number,
    x = canvas.clientWidth / 2,
    y = canvas.clientHeight / 2,
  ) => {
    const next = Math.max(1, Math.min(9, cam.zoom * ratio));
    if (next === 1) return reset();
    const factor = (1 - cam.zoom / next) / scale;
    cam.x += (x - canvas.clientWidth / 2) * factor;
    cam.z += (y - canvas.clientHeight / 2) * factor;
    cam.zoom = next;
    draw();
  };
  el("in").onclick = () => zoom(1.5);
  el("out").onclick = () => zoom(1 / 1.5);
  canvas.onwheel = (e) => {
    e.preventDefault();
    zoom(Math.exp(-e.deltaY * 0.002), e.offsetX, e.offsetY);
  };
  let drag = false;
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = true;
  };
  canvas.onlostpointercapture = () => (drag = false);
  canvas.onpointermove = (e) => {
    if (drag) {
      cam.x -= e.movementX / scale;
      cam.z -= e.movementY / scale;
      draw();
    }
    const near = markers.filter(
      (m) => Math.hypot(e.offsetX - m.x, e.offsetY - m.y) < 13,
    );
    el("hover").textContent = near.map((m) => m.label).join("  /  ");
  };
  canvas.onpointerleave = () => (el("hover").textContent = "");
  window.onkeydown = (e) => {
    if (
      e.target instanceof HTMLSelectElement ||
      e.target instanceof HTMLInputElement
    )
      return;
    if (e.key === "ArrowLeft") jump(index - 1);
    else if (e.key === "ArrowRight") jump(index + 1);
    else if (e.code === "Space" && !(e.target instanceof HTMLButtonElement))
      play();
    else return;
    e.preventDefault();
  };
  new ResizeObserver(draw).observe(canvas);
  show(Number(location.hash.slice(1)) || 0);
}

async function unpack(encoded: string, render: (data: Replay) => void) {
  const bytes = Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0));
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  const data: Replay = await new Response(stream).json();
  for (let i = 1; i < data.frames.length; i++) {
    for (const t of [0, 1] as const) {
      const v = data.frames[i][t],
        prev = data.frames[i - 1][t];
      v.chart = prev.chart.concat(v.chart);
      v.land = prev.land.concat(v.land);
    }
  }
  render(data);
}
export function replayHtml(data: Replay): string {
  // Each chart grows monotonically. Store only newly charted cells.
  const compact = {
    ...data,
    frames: data.frames.map((pair, i) =>
      pair.map((v, t) => {
        const prev = data.frames[i - 1]?.[t];
        return prev
          ? {
              ...v,
              chart: v.chart.slice(prev.chart.length),
              land: v.land.slice(prev.land.length),
            }
          : v;
      }),
    ),
  };
  const encoded = Buffer.from(Bun.gzipSync(JSON.stringify(compact))).toString(
    "base64",
  );
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Tidefront • Match replay</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#081620;color:#f4f1e4;font:14px/1.45 system-ui,sans-serif;font-variant-numeric:tabular-nums;--border:#243744;--muted:#9ab3c1;--gold:#ffd074}
main{height:100dvh;display:grid;grid-template-rows:auto auto minmax(0,1fr) auto;max-width:2000px;margin:auto;padding:0 24px}
header,footer,nav,.score,.tools,.key{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header{justify-content:space-between;border-bottom:1px solid var(--border);padding:16px 0}
strong{font:700 20px Georgia,serif;letter-spacing:3px}strong:before{content:"✥ ";color:var(--gold)}
small,h3,nav,#seed{font:600 11px/1.5 ui-monospace,monospace;text-transform:uppercase;letter-spacing:1px;color:var(--muted)}
button,select{font:inherit;color:inherit;background:#152939;border:1px solid #294352;padding:7px 12px;border-radius:5px;cursor:pointer}
button:hover,select:hover{filter:brightness(1.3)}button[aria-pressed=true],#play{background:var(--gold);color:#15202c;border-color:var(--gold)}
nav,.tools{gap:4px}nav button{letter-spacing:.3px;font:600 13px system-ui}
.score{display:grid;grid-template-columns:1fr auto 1fr;gap:32px;padding:15px 0}
article{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;position:relative;border-bottom:3px solid var(--border);padding-bottom:9px;color:var(--team)}
article b{font-size:18px}article span{font-size:13px;color:#c5d7e1}
article em{margin-left:auto;font:700 20px Georgia,serif}
article i{height:3px;position:absolute;bottom:-3px;background:var(--team)}
#result{font:bold 17px Georgia,serif;text-align:center;color:var(--gold)}
section{display:grid;grid-template-columns:minmax(0,1fr) 248px;gap:20px;min-height:0}
figure{margin:0;position:relative;background:#081d2e;overflow:hidden;border-radius:7px;border:1px solid var(--border)}
canvas{position:absolute;width:100%;height:100%;touch-action:none;cursor:grab}canvas:active{cursor:grabbing}
.tools,#hover,.key{position:absolute;z-index:1}.tools{right:10px;top:10px}.tools button{padding:4px 10px}
.key,#hover{left:9px;bottom:9px;background:#081620e8;border-radius:4px;padding:6px 10px;font-size:11px;color:#bed1de;pointer-events:none;max-width:calc(100% - 18px)}
#hover{bottom:auto;top:9px;color:white}#hover:empty{display:none}
aside{min-height:0;display:flex;flex-direction:column}#log{overflow:auto;scrollbar-width:thin}
h3{color:var(--gold);margin:10px 0 6px}aside>h3{margin-top:0}
#log button{display:block;width:100%;background:none;text-align:left;color:#dbe8ea;border:0;border-bottom:1px solid var(--border);border-radius:0;padding:8px 0;font-size:13px;overflow-wrap:anywhere}
#log button:before{content:"";display:inline-block;background:var(--side);border-radius:50%;width:7px;height:7px;margin-right:8px}
#log button:not(:disabled):hover{background:#122633}#log button:disabled{cursor:default}
aside small{margin-top:auto;padding-top:10px;font:12px/1.5 system-ui;letter-spacing:0;text-transform:none}
footer{padding:18px 0;gap:7px}#play{min-width:92px;font-weight:700}input{flex:1;min-width:65px;accent-color:var(--gold);cursor:pointer}
#turn{font-weight:bold;min-width:61px;text-align:right}#total{color:var(--muted);margin-right:5px}
@media(max-width:950px){main{padding:0 10px}.score{gap:10px}article{gap:4px}article span{order:2;width:100%}section{grid-template-columns:1fr 190px;gap:10px}.key{gap:5px}#seed{display:none}}
@media(max-width:720px),(max-height:520px){main{height:auto;display:flex;flex-direction:column}header{padding:9px 0}strong{font-size:15px}article span{font-size:11px}.score{padding:10px 0;grid-template-columns:1fr 1fr}#result{grid-row:2;grid-column:1/-1;font-size:14px}section{display:contents}figure{height:max(320px,49dvh)}aside{order:5}#log{max-height:350px}footer{padding:12px 0}footer button,footer select{padding:6px}#play{min-width:72px}nav button{font-size:12px;padding:6px}#total{display:none}.key{font-size:10px}}
</style></head><body><main>
<header><div><strong>TIDEFRONT</strong> &nbsp; <small>Match replay</small></div><span id="seed"></span>
<nav aria-label="Perspective"><button id="seatnull" aria-pressed="true">Combined</button><button id="seat0"></button><button id="seat1"></button></nav></header>
<div class="score"><article style="--team:#6edcff"><b id="name0"></b><span id="stats0"></span><em id="pts0"></em><i id="bar0"></i></article><div id="result"></div>
<article style="--team:#ff9279"><b id="name1"></b><span id="stats1"></span><em id="pts1"></em><i id="bar1"></i></article></div>
<section><figure><canvas aria-label="Archipelago Domination turn map"></canvas><div class="tools"><button id="out" aria-label="Zoom out">−</button><button id="in" aria-label="Zoom in">+</button><button id="fit">Fit</button></div><div id="hover"></div>
<div class="key"><span>★ Star</span><span>⚑ Capital</span><span>CV Carrier</span><span>CR Cruiser</span><span>D Destroyer</span><span>S Sub</span><span>T Tank</span><span style="color:#ffd074">┄ Target order</span></div></figure>
<aside><h3>Turn log</h3><div id="log"></div><small>Select an event to zoom. Lines connect turn snapshots. Combined shows both players’ explored terrain.</small></aside></section>
<footer><button id="prev" aria-label="Previous turn">◀</button><button id="play">▶ Play</button><button id="next" aria-label="Next turn">▶</button><input aria-label="Turn" type="range" min="0" value="0"><span id="turn"></span><span id="total"></span><select aria-label="Playback speed"><option value=".5">½×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option></select></footer>
</main><script>(${unpack.toString()})("${encoded}",${watch.toString()})</script></body></html>`;
}
