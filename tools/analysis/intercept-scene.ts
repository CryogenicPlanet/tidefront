// Matched carrier encounters with different wing compositions.
import { board } from "../../src/client/render/archipelago";
import { create } from "../../src/game/isles";
import { advanceAir, commission, launch, setEscort } from "../../src/game/air";
import { intel } from "../../src/game/missions";
import { smooth } from "../../src/game/motion";
import { defaults } from "../../src/game/archipelago-map";
const pair = document.title === "pair";
const escorted = document.title === "escort";
const g = create("domination", 13, { ...defaults, trials: true });
const blue = g.units.find((u) => !u.team && u.kind === "carrier")!;
const red = g.units.find((u) => u.team && u.kind === "carrier")!;
const target = g.units.find((u) => u.team && u.kind === "destroyer")!;
g.units = [blue, red, target];
g.air.fighters = [];
const origin = g.grid.tiles[g.grid.id(31, 10)];
for (const [u, x, z] of [
  [blue, -11.25, 0.2],
  [target, 8.4, 0.55],
  [red, 11.25, -0.95],
] as const) {
  u.x = origin.x + x;
  u.z = origin.z + z;
  if (g.grid.nearest(u.x, u.z).land) throw Error("land");
}
commission(g, 0, blue.id, "multirole");
commission(g, 0, blue.id, pair ? "multirole" : "interceptor");
commission(g, 1, red.id, "interceptor");
const [fighter, escort, guard] = g.air.fighters;
commission(g, 0, blue.id, "awacs");
const radar = g.air.fighters.at(-1)!;
const station = { x: origin.x, z: origin.z + 9 };
radar.orbit = {
  start: -10,
  challenged: 1,
  origin: blue,
  patrol: { from: station, to: station, start: -10, duration: 1 },
};
g.air.roll = () => 0.25;
if (escorted && !setEscort(g, escort.id, "air")) throw Error("escort");
intel(g);
const view = board(g, "ultra");
const overlay = document.createElement("canvas");
overlay.width = innerWidth;
overlay.height = innerHeight;
overlay.style.cssText = "position:absolute;inset:0;pointer-events:none";
document.body.append(overlay);
const c = overlay.getContext("2d")!;
const cyan = "#86e5ff",
  coral = "#ff987d",
  gold = "#ffda8b";
function tag(x: number, y: number, title: string, color: string, size = 18) {
  c.font = "650 " + size + "px system-ui";
  c.textBaseline = "middle";
  c.textAlign = "center";
  const w = c.measureText(title).width + 28;
  x = Math.max(12 + w / 2, Math.min(innerWidth - 12 - w / 2, x));
  c.fillStyle = "#051726e8";
  c.beginPath();
  c.roundRect(x - w / 2, y - size, w, size * 2, 8);
  c.fill();
  c.fillStyle = color;
  c.fillText(title, x, y);
}
// Measure consecutive rendered frames (including mesh easing), not just
// spline knots. Draft stills deliberately skip frames, so exclude those.
let lastFrame = -1;
let entrySpeed = 0;
const samples: { x: number; z: number }[] = [];
let maxTurn = 0,
  minRadius = Infinity,
  fighterDown = -1,
  escortDown = -1;
function inspect(n: number) {
  const jet = view.planePosition(guard.id);
  if (lastFrame + 1 !== n || !jet || jet.y < 0.42) samples.length = 0;
  lastFrame = n;
  if (jet && jet.y >= 0.42) {
    samples.push({ x: jet.x, z: jet.z });
    if (samples.length === 3) {
      const [a, b, c] = samples;
      const dx = b.x - a.x,
        dz = b.z - a.z,
        ex = c.x - b.x,
        ez = c.z - b.z;
      const cross = Math.abs(dx * ez - dz * ex);
      const turn = (Math.atan2(cross, dx * ex + dz * ez) * 180) / Math.PI;
      const radius = cross
        ? (Math.hypot(dx, dz) *
            Math.hypot(ex, ez) *
            Math.hypot(dx + ex, dz + ez)) /
          (2 * cross)
        : Infinity;
      if (n >= 323 && n <= 364 && (Math.hypot(ex, ez) < 0.114 || radius < 0.8))
        throw Error("Interceptor stalled or pivoted on exit at frame " + n);
      // Measure actual mesh travel from pursuit entry through the apex.
      const entry = escorted ? 325 : 333;
      if (n === entry) entrySpeed = Math.hypot(ex, ez);
      if (!pair && entrySpeed && n > entry && n <= entry + 15) {
        const speed = Math.hypot(ex, ez);
        if (
          speed < entrySpeed * 0.98 ||
          (n === entry + 15 && speed < entrySpeed * 1.06)
        )
          throw Error("Lost pursuit speed in the bank at frame " + n);
      }
      if (turn > 10 || radius < 0.15)
        throw Error(
          "Abrupt interceptor turn at frame " +
            n +
            " (" +
            turn +
            " degrees, radius " +
            radius +
            ")",
        );
      maxTurn = Math.max(maxTurn, turn);
      minRadius = Math.min(minRadius, radius);
      samples.shift();
    }
  }
  if (!pair && n >= 317 && n <= 329 && maxTurn) {
    const lead = view.planePosition(fighter.id);
    const cover = view.planePosition(escort.id);
    if (
      !jet ||
      !lead ||
      jet.x - lead.x < 0.75 ||
      (escorted && (!cover || cover.x - jet.x < 0.75))
    )
      throw Error("Broken pursuit order at frame " + n);
  }
  if (n === 324 && escorted && maxTurn) {
    const lead = view.planePosition(fighter.id),
      cover = view.planePosition(escort.id);
    if (
      !lead ||
      !cover ||
      target.x - lead.x < 5 ||
      Math.hypot(cover.x - target.x, cover.z - target.z) > 2.6
    )
      throw Error("Escort left before the strike cleared the engagement");
  }
  if (n > 269 && escorted) {
    if (
      fighterDown < 0 &&
      (view.planePosition(fighter.id)?.y ?? Infinity) < 0.25
    )
      fighterDown = n;
    if (escortDown < 0 && (view.planePosition(escort.id)?.y ?? Infinity) < 0.25)
      escortDown = n;
    if (
      maxTurn &&
      escortDown >= 0 &&
      (fighterDown < 0 || fighterDown >= escortDown)
    )
      throw Error("Escort recovered before the strike wing");
  }
  if (n === 499)
    console.log(
      JSON.stringify({ maxTurn, minRadius, fighterDown, escortDown }),
    );
}
let fired = false,
  done = false;
Object.assign(window, {
  paint(n: number) {
    const t = (n - 69) / 30;
    const time = Math.max(0, t * 0.48);
    view.beforeStep();
    if (!fired && n >= 69) {
      launch(g, blue, target);
      fired = true;
    }
    while (g.time + 0.0001 < time) {
      g.time = Math.min(time, g.time + 1 / 60);
      advanceAir(g);
      if (g.air.events.length) {
        done = true;
        console.log(
          JSON.stringify({
            escorted,
            wing: [fighter.hp, escort.hp, guard.hp],
            event: g.air.events[0],
            hp: target.hp,
          }),
        );
        if (
          target.max - target.hp !== (escorted || pair ? 25 : 0) ||
          g.air.events[0].blocked !== (escorted ? 0 : 1)
        )
          throw Error("Wrong result");
      }
      for (const hit of g.air.impacts) view.burst(hit.x, hit.z, false);
    }
    const zoom = smooth((n - 17) / 54);
    const join =
      smooth((time - 2.15) / 0.65) * (1 - smooth((time - 3.68) / 0.72));
    const follow = view.planePosition(fighter.id);
    const second = pair || escorted ? view.planePosition(escort.id) : undefined;
    const x = follow ? (follow.x + (second?.x ?? follow.x)) / 2 : blue.x;
    const z = follow
      ? (follow.z -
          0.75 * follow.y +
          (second ? second.z - 0.75 * second.y : follow.z - 0.75 * follow.y)) /
        2
      : blue.z;
    // Widen before the crossing so both jets and the first streak fit.
    const crossing =
      smooth((time - 1.23) / 0.51) * (1 - smooth((time - 1.88) / 0.55));
    const away =
      smooth((time - 3.48) / 0.91) * (1 - smooth((time - 4.92) / 0.76));
    const orbitFrame = escorted
      ? smooth((time - 1.9) / 0.58) * (1 - smooth((time - 3.02) / 0.58))
      : 0;
    const lead = Math.sin((time * Math.PI) / 3.2) * 1.45;
    const cx =
      (x + lead + crossing * (pair ? 3.25 : 2.2) + away * 0.8) * (1 - join) +
      (target.x + 0.1) * join;
    const cz =
      (z - 0.14 - crossing * 1.24) * (1 - join) +
      (target.z - 2.33) * join -
      0.6 * orbitFrame;
    const defender = view.planePosition(guard.id);
    const focus = defender
      ? away * 0.46 * (1 - smooth((time - 4.52) / 0.51))
      : 0;
    // Hold a wide shot over the break. Following the retreating wing
    // here makes the interceptor appear to slide backwards.
    const wide = pair
      ? 0
      : smooth((time - 3.14) / 0.86) * (1 - smooth((time - 4.48) / 1.17));
    const scale =
      (1 - wide) *
        (53 +
          (159 - 29 * Math.sin((Math.PI * time) / 3.2) ** 2) * zoom -
          35 * join -
          crossing * 62 -
          away * 122 -
          44 * orbitFrame) +
      wide * 72;
    view.magnify(scale / view.scale);
    view.recenter(
      origin.x * (1 - zoom) +
        ((cx * (1 - focus) + (defender?.x ?? cx) * focus) * (1 - wide) +
          (target.x - 4.2 - 5.2 * smooth((time - 3.92) / 1.38)) * wide) *
          zoom,
      (origin.z - 0.25) * (1 - zoom) +
        ((cz * (1 - focus) +
          (defender ? defender.z - 0.75 * defender.y : cz) * focus) *
          (1 - wide) +
          (target.z - 4.65) * wide) *
          zoom,
    );
    view.draw(10 + time, 1 / 30, time, false);
    inspect(n);
    c.clearRect(0, 0, innerWidth, innerHeight);
    tag(
      800,
      50,
      pair
        ? "03    /    Two against one"
        : escorted
          ? "02    /    Escort fighters"
          : "01    /    Air defense",
      gold,
      25,
    );
    const label = (
      id: number,
      text: string,
      color: string,
      dx: number,
      dy: number,
    ) => {
      const p = view.planePosition(id);
      if (!p) return;
      const a = view.project(p.x, p.z, p.y);
      if (a.x < 70 || a.x > 1530 || a.y < 30 || a.y > 825) return;
      const y = Math.max(119, Math.min(762, a.y + dy));
      c.strokeStyle = color;
      c.lineWidth = 1.4;
      c.beginPath();
      c.moveTo(a.x, a.y + Math.sign(dy) * 19);
      c.lineTo(a.x + dx, y);
      c.stroke();
      tag(Math.max(104, Math.min(1496, a.x + dx)), y, text, color);
    };
    if (time < 4.94 && n > 55) {
      label(
        fighter.id,
        "Multirole",
        cyan,
        escorted ? -84 : 94,
        escorted ? 56 : 78,
      );
      label(
        guard.id,
        "Interceptor",
        coral,
        escorted ? -112 : -115 + 225 * smooth((time - 3.34) / 0.46),
        escorted ? -65 + 137 * smooth((time - 3.26) / 0.43) : -65,
      );
      if (pair) label(escort.id, "Wingman", cyan, 95, -61);
      if (escorted) label(escort.id, "Escort", cyan, 110, -64);
    }
    const h = view.project(target.x, target.z);
    if (h.x > 372 && h.x < 1540 && h.y < 787 && time < 3.76) {
      const side = -1;
      const tx = h.x + side * 252,
        ty = h.y - 12;
      c.strokeStyle = coral;
      c.lineWidth = 1.4;
      c.beginPath();
      c.moveTo(h.x + side * 65, h.y);
      c.lineTo(tx - side * 100, ty);
      c.stroke();
      tag(
        tx,
        ty,
        "Destroyer   " + target.hp + " / " + target.max + " HP",
        coral,
      );
      c.fillStyle = "#081523";
      c.fillRect(tx - 98, ty + 18, 196, 5);
      c.fillStyle = coral;
      c.fillRect(tx - 98, ty + 18, (196 * target.hp) / target.max, 5);
    }
    if (escorted && time >= 4.94 && time < 5.96) {
      label(fighter.id, "Multirole", cyan, -119, 82);
      label(escort.id, "Escort", cyan, 115, -82);
    }
    if (n < 42) {
      tag(view.project(blue.x, blue.z).x, 540, "Blue carrier", cyan);
      tag(view.project(red.x, red.z).x, 475, "Red carrier", coral);
    }
    tag(
      800,
      844,
      n < 56
        ? "13 hexes between carriers"
        : time > 5.94
          ? "Aircraft recovered"
          : time > 4.68
            ? escorted
              ? "Multirole lands first    ·    Escort follows"
              : "Returning to the carrier"
            : time > 3.76
              ? escorted
                ? "The escort pursues the interceptor, then breaks away"
                : "The interceptor follows, then banks home"
              : done
                ? pair
                  ? "One stopped    ·    One through    −25 HP"
                  : escorted
                    ? "Escort absorbs the interception    ·    Strike landed    −25 HP"
                    : "Strike stopped    ·    No damage"
                : time < 1.72
                  ? pair
                    ? "Blue launches two multiroles"
                    : escorted
                      ? "Blue launches a fighter and its escort"
                      : "Blue launches a fighter alone"
                  : pair
                    ? "Red crosses the lead fighter and turns after the wingman"
                    : escorted
                      ? "The interceptor closes on the multirole"
                      : "Red scrambles to intercept",
      "#fff4d8",
      22,
    );
    if (n === 499 && !done) throw Error("No interception");
  },
});
