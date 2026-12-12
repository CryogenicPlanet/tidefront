import * as T from "three";
import { renderer, scene, camera, render, model, colors, flag } from "./world";
import { sites, dist } from "./maps";
import { game, armySize, unitLimit, type State, type Team } from "./sim";
import type { Request, Reply } from "./protocol";
const get = (id: string) => document.getElementById(id)!;
const button = (id: string) => get(id) as HTMLButtonElement;
const main = document.querySelector("main")!,
  clock = document.querySelector("time")!;
type Session =
  | { phase: "menu"; quick: boolean }
  | { phase: "waiting"; socket: WebSocket }
  | {
      phase: "battle";
      socket: WebSocket;
      team: Team;
      selected: number;
      state: State;
    }
  | { phase: "end" };
let session: Session = { phase: "menu", quick: true };
const keys = new Set<string>();
const tags = sites.map((p) => {
  const el = document.createElement("div");
  el.className = "tag";
  get("labels").append(el);
  el.onclick = () => select(p.id, false);
  el.oncontextmenu = (e) => {
    e.preventDefault();
    select(p.id, true);
  };
  return el;
});
function send(m: Request) {
  if (session.phase === "battle") session.socket.send(JSON.stringify(m));
}
function select(id: number, order: boolean) {
  if (session.phase !== "battle") return;
  session.selected = id;
  if (order) send({ type: "order", id });
  hud(session.state, session.team, id);
}
const ray = new T.Raycaster(),
  plane = new T.Plane(new T.Vector3(0, 1, 0), 0),
  v = new T.Vector3();
function click(e: MouseEvent) {
  e.preventDefault();
  ray.setFromCamera(
    new T.Vector2(
      (e.clientX / innerWidth) * 2 - 1,
      1 - (e.clientY / innerHeight) * 2,
    ),
    camera,
  );
  if (ray.ray.intersectPlane(plane, v)) {
    const p = sites.find((s) => dist(s, v) < s.r);
    if (p) select(p.id, e.button === 2);
  }
}
renderer.domElement.onclick = click;
renderer.domElement.oncontextmenu = click;
function end(message: string) {
  session = { phase: "end" };
  main.hidden = true;
  const menu = get("menu");
  menu.hidden = false;
  menu.replaceChildren();
  const title = document.createElement("h2");
  title.textContent = message;
  const back = document.createElement("button");
  back.textContent = "Return to menu";
  back.className = "primary";
  back.onclick = () => location.assign("/");
  menu.append(title, back);
}
function connect(m: Request) {
  if (session.phase !== "menu") return;
  const socket = new WebSocket(location.origin.replace(/^http/, "ws"));
  session = { phase: "waiting", socket };
  get("invite").textContent = "Connecting…";
  socket.onopen = () => socket.send(JSON.stringify(m));
  socket.onclose = () => {
    if (session.phase !== "end") end("Connection lost");
  };
  socket.onmessage = (e) => {
    const reply: Reply = JSON.parse(e.data);
    if ("error" in reply) return end(reply.error);
    if ("code" in reply) {
      const invite = new URL("/?room=" + reply.code, location.origin);
      if (
        reply.lan &&
        ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)
      )
        invite.hostname = reply.lan;
      const url = invite.href;
      const copy = document.createElement("button");
      copy.textContent = "Copy invite link";
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(url);
          copy.textContent = "Copied!";
        } catch {
          copy.textContent = "Select the link below";
        }
      };
      get("invite").replaceChildren("Waiting for opponent", copy, url);
      get("host").textContent = "Cancel";
      get("host").onclick = () => location.assign("/");
      button("solo").disabled = true;
      return;
    }
    const { state, team } = reply;
    if (session.phase === "waiting") {
      session = {
        phase: "battle",
        socket,
        team,
        state,
        selected: team ? sites.length - 1 : 0,
      };
      get("menu").hidden = true;
      get("mapname").hidden = true;
      main.hidden = false;
    }
    if (session.phase !== "battle") return;
    session.state = state;
    update(state);
    hud(state, team, session.selected);
    if (state.winner !== null)
      end(
        (state.winner === -1
          ? "Draw"
          : state.winner === team
            ? "Victory"
            : "Defeat") +
          " · " +
          state.score[team] +
          " – " +
          state.score[1 - team],
      );
  };
}
for (const id of ["quick", "full"])
  get(id).onclick = () => {
    if (session.phase !== "menu") return;
    session.quick = id === "quick";
    get("quick").classList.toggle("active", session.quick);
    get("full").classList.toggle("active", !session.quick);
  };
for (const type of ["solo", "host"] as const)
  get(type).onclick = () => {
    if (session.phase === "menu") connect({ type, quick: session.quick });
  };
for (const type of ["fort", "tank", "jet"] as const)
  get(type).onclick = () => {
    if (session.phase === "battle") send({ type, id: session.selected });
  };
get("follow").onclick = () => send({ type: "order", id: null });
get("exit").onclick = () => location.assign("/");
let zoom = 1,
  blend = 1,
  heading = 0;
renderer.domElement.onmousemove = (e) => {
  if (e.buttons === 1 && zoom < 0.8) {
    heading -= e.movementX * 0.009;
    move();
  }
};
function move() {
  const held = (k: string) => Number(keys.has(k));
  const x = held("KeyD") - held("KeyA"),
    z = held("KeyS") - held("KeyW"),
    a = heading * (1 - zoom);
  send({
    type: "move",
    x: x * Math.cos(a) + z * Math.sin(a),
    z: z * Math.cos(a) - x * Math.sin(a),
  });
}
onkeydown = (e) => {
  if (session.phase !== "battle" || e.repeat) return;
  if (e.code === "Space") {
    e.preventDefault();
    zoom = zoom > 0.6 ? 0 : 1;
  }
  keys.add(e.code);
  move();
};
onkeyup = (e) => {
  keys.delete(e.code);
  move();
};
onblur = () => {
  keys.clear();
  move();
};
onwheel = (e) => {
  if (session.phase === "battle") {
    zoom = T.MathUtils.clamp(zoom + e.deltaY * 0.0015, 0, 1);
    move();
  }
};
const actors = new Map<number, { obj: T.Group; bar: HTMLDivElement }>();
function update(g: State) {
  for (const [id, a] of actors)
    if (!g.units.some((u) => u.id === id)) {
      scene.remove(a.obj);
      a.bar.remove();
      actors.delete(id);
    }
  for (const u of g.units) {
    if (!actors.has(u.id)) {
      const bar = document.createElement("div");
      bar.className = "hp";
      bar.innerHTML = "<div></div>";
      bar.style.setProperty("--c", colors[u.t]);
      get("labels").append(bar);
      const obj = model(u);
      obj.position.set(u.x, u.k === "jet" ? 3.6 : 0, u.z);
      actors.set(u.id, { obj, bar });
    }
    const a = actors.get(u.id)!;
    a.obj.visible = u.hp > 0;
    a.obj.rotation.y = u.yaw;
    a.bar.firstElementChild!.setAttribute(
      "style",
      "width:" + (100 * u.hp) / u.max + "%",
    );
  }
  for (const [i, j] of g.shots) {
    const a = actors.get(i),
      b = actors.get(j);
    if (!a || !b) continue;
    const geom = new T.BufferGeometry().setFromPoints(
      [a, b].map((o) => o.obj.position.clone().setY(o.obj.position.y + 1)),
    );
    const line = new T.Line(geom, tracer);
    scene.add(line);
    setTimeout(() => {
      scene.remove(line);
      geom.dispose();
    }, 110);
  }
  for (const p of g.s) flag(p.id, p.team);
}
const tracer = new T.LineBasicMaterial({ color: 0xffdd61 });
function hud(g: State, t: Team, id: number) {
  const p = g.s[id],
    secs = Math.ceil(g.limit - g.time),
    home = id === (t ? sites.length - 1 : 0);
  const lead = g.units.find((u) => u.k === "lead" && u.t === t)!;
  const army = armySize(g, t);
  get("money").textContent =
    "$ " +
    g.cash[t] +
    "   ·   +" +
    (1 + g.s.filter((s) => s.team === t && s.live).length) +
    "/s";
  get("ally").textContent = "YOU   " + g.score[t];
  get("enemy").textContent = g.score[1 - t] + "   FOE";
  get("ally").style.background = colors[t];
  get("enemy").style.background = colors[1 - t];
  clock.textContent =
    Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0");
  get("selected").innerHTML =
    p.name +
    "<small>" +
    (p.team === -1
      ? "Neutral"
      : !p.live
        ? "Cut off"
        : p.team !== t
          ? "Enemy"
          : home || p.base
            ? "Base online"
            : "Connected") +
    "</small>";
  button("fort").disabled =
    p.team !== t || !p.live || p.base || home || g.cash[t] < 80;
  for (const k of ["tank", "jet"])
    button(k).disabled =
      p.team !== t ||
      !p.live ||
      (!home && !p.base) ||
      g.cash[t] < (k === "tank" ? 40 : 65) ||
      army >= unitLimit;
  get("hint").textContent = lead.dead
    ? "Respawn in " + Math.ceil(lead.dead - g.time) + "s"
    : army +
      "/" +
      unitLimit +
      " units  ·  " +
      (g.orders[t] === null
        ? "Following you"
        : "Orders → " + g.s[g.orders[t]!].name) +
      "  ·  Hold a flag for 5s to capture";
  for (const s of g.s) {
    const el = tags[s.id],
      cut = !s.live && s.team !== -1;
    el.textContent =
      (g.orders[t] === s.id ? "⚑ " : "") +
      s.name.toUpperCase() +
      (cut ? " × CUT" : "");
    el.className = "tag" + (s.id === id ? " focus" : "") + (cut ? " cut" : "");
    el.style.setProperty("--c", colors[s.team] || colors[2]);
    el.style.setProperty("--progress", Math.abs(s.cap) * 20 + "%");
  }
}
function place(el: HTMLElement, x: number, y: number, z: number) {
  v.set(x, y, z).project(camera);
  el.hidden = v.z > 1 || v.z < -1;
  el.style.left = ((v.x + 1) * innerWidth) / 2 + "px";
  el.style.top = ((1 - v.y) * innerHeight) / 2 + "px";
}
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
onresize = resize;
resize();
const initial = game(false, 300).g;
update(initial);
const ring = new T.Mesh(
  new T.RingGeometry(1.17, 1.33, 32),
  new T.MeshBasicMaterial({ color: 0xffdc46 }),
);
ring.rotation.x = -Math.PI / 2;
scene.add(ring);
let last = 0;
function frame(ms: number) {
  const dt = Math.min(0.1, (ms - last) / 1000);
  last = ms;
  const match = session.phase === "battle" ? session : null,
    g = match?.state ?? initial;
  blend += (zoom - blend) * (1 - Math.exp(-dt * 7));
  for (const u of g.units) {
    const a = actors.get(u.id);
    if (!a) continue;
    const f = 1 - Math.exp(-dt * 20);
    a.obj.position.x += (u.x - a.obj.position.x) * f;
    a.obj.position.z += (u.z - a.obj.position.z) * f;
  }
  if (match) {
    const lead = g.units.find((u) => u.t === match.team && u.k === "lead")!;
    const pos = actors.get(lead.id)!.obj.position;
    ring.visible = lead.hp > 0;
    ring.position.set(pos.x, 0.13, pos.z);
    const d = Math.max(70, 119 / camera.aspect),
      x = pos.x * (1 - blend),
      z = pos.z * (1 - blend);
    const a = heading * (1 - blend),
      r = 9 + blend * (d * 0.49 - 9);
    camera.position.set(
      x + r * Math.sin(a),
      6 + blend * (d * 0.87 - 6),
      z + r * Math.cos(a),
    );
    camera.lookAt(
      x - 3 * Math.sin(a) * (1 - blend),
      1 - blend,
      z - 3 * Math.cos(a) * (1 - blend) + blend * 3,
    );
  } else {
    ring.visible = false;
    const d = Math.max(48, 77 / camera.aspect),
      a = 0.49 + Math.sin(ms * 0.00014) * 0.1;
    camera.position.set(
      -12 + d * Math.sin(a),
      d * 0.67,
      6 + d * Math.cos(a) * 0.74,
    );
    camera.lookAt(-12, 0, 6);
  }
  render(ms / 1000);
  for (const s of sites) {
    const el = tags[s.id];
    if (match) place(el, s.x, 3.6, s.z);
    else el.hidden = true;
  }
  for (const { obj, bar } of actors.values()) {
    const p = obj.position;
    if (match && obj.visible) place(bar, p.x, p.y + 2.4, p.z);
    else bar.hidden = true;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
const code = new URLSearchParams(location.search).get("room");
if (code) connect({ type: "join", code });
