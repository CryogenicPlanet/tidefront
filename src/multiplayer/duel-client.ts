import { patrolRange, patrolLimit, patrolIssue } from "../game/air";
import type { Command, Reply, View } from "./duel";
import { buildQuote, buildLock, unitDiscount } from "../game/isles";
import { payout } from "../game/domination";
import { grid } from "../game/grid";
const el = (id: string) => document.getElementById(id)!;
const button = (parent: HTMLElement, label: string, click: () => void) => {
  const b = document.createElement("button");
  b.textContent = label;
  b.onclick = click;
  parent.append(b);
  return b;
};
const text = (parent: HTMLElement, value: string) => {
  const p = document.createElement("div");
  p.textContent = value;
  parent.append(p);
  return p;
};
function start() {
  document.body.className = "duel";
  document.body.innerHTML = `<div id="lobby"><div class="eyebrow">TIDEFRONT / PRIVATE MATCH</div><h1>Archipelago Domination</h1>
 <p>Two commanders · simultaneous turns</p>
 <p>Supply two ★ ports for +2 VP per turn, three for +5. Reach 100 VP or hold the opposing capital for three turns.</p>
 <p>Keep this tab open. Leaving or refreshing ends the match.</p>
 <div id="inviteBox"></div><p id="notice"></p><a href="?mission=domination">Play solo</a></div>`;
  const lobby = el("inviteBox");
  const code = location.hash.slice(1);
  const note = el("notice");
  const connect = (join: string) => {
    lobby.replaceChildren();
    note.textContent = "Connecting…";
    const socket = new WebSocket(
      (location.protocol === "https:" ? "wss://" : "ws://") +
        location.host +
        "/domination",
    );
    let play: ReturnType<typeof game> | undefined;
    let ended = false;
    const timeout = setTimeout(() => socket.close(), 8000);
    const stop = (msg: string) => {
      if (ended) return;
      ended = true;
      clearTimeout(timeout);
      if (play) play.stop(msg);
      else {
        note.textContent = msg;
        lobby.replaceChildren();
        button(lobby, "Back to lobby", () => {
          history.replaceState(null, "", location.pathname + location.search);
          location.reload();
        });
      }
    };
    socket.onopen = () =>
      socket.send(
        JSON.stringify(join ? { type: "join", code: join } : { type: "host" }),
      );
    socket.onclose = () =>
      stop(
        "Connection lost. Open the private match server to start a new room.",
      );
    socket.onmessage = (e) => {
      clearTimeout(timeout);
      const r: Reply = JSON.parse(e.data);
      if (r.type === "closed" || r.type === "error") {
        if (!play || r.type === "closed") {
          stop(r.message);
          socket.close();
        } else play.error(r.message);
      } else if (r.type === "invite") {
        const input = document.createElement("input");
        input.readOnly = true;
        input.id = "invite";
        input.value =
          location.origin + location.pathname + location.search + "#" + r.code;
        input.onclick = () => input.select();
        lobby.append(input);
        button(lobby, "Copy invite", () => {
          input.select();
          if (!navigator.clipboard) {
            note.textContent = "Select and copy the invite above";
            return;
          }
          void navigator.clipboard.writeText(input.value).then(
            () => (note.textContent = "Link copied · Waiting for opponent"),
            () => (note.textContent = "Select and copy the invite above"),
          );
        });
        note.textContent = "Waiting for opponent · Share this link privately";
      } else if (r.type === "state") {
        play ??= game(socket, r.view);
        play.update(r.view, r.failed);
        if (r.view.winner !== null) ended = true;
      } else if (r.type === "ready") play?.ready(r.team);
    };
  };
  if (code) button(lobby, "Join private match", () => connect(code));
  else button(lobby, "Host private match", () => connect(""));
}
function game(socket: WebSocket, initial: View) {
  document.body.innerHTML = `<div id="chart"><canvas></canvas><div id="scoreline"></div><div id="tools"></div><div id="tip"></div></div>
 <div id="panel"><div id="controls"><div class="eyebrow" id="seat"></div><h2 id="turn"></h2><div id="status"></div><div id="submit"></div></div>
 <div id="orders"></div><div id="details"></div><div id="fleet"></div></div>`;
  const canvas = document.querySelector("canvas")!,
    ctx = canvas.getContext("2d")!;
  const map = grid(initial.width, initial.height, () => false);
  const { tiles } = map;
  let v = initial,
    locked = false,
    peer = false,
    plan: Command[] = [];
  let unit: number | undefined,
    city: number | undefined,
    aim:
      { kind: "scout" | "patrol" | "battery" | "air"; id: number } | undefined;
  const center = { x: 0, z: 0 };
  let scale = 19;
  const focus = (p: { x: number; z: number }) => {
    center.x = p.x;
    center.z = p.z;
  };
  const selected = () => v.units.find((u) => u.id === unit);
  const status = el("status"),
    tip = el("tip"),
    details = el("details"),
    fleet = el("fleet"),
    orders = el("orders");
  const tint = (team: number) =>
    team === -1 ? "#fff1cf" : team === 0 ? "#65d8ff" : "#ff977c";
  const label = (u: View["units"][number]) =>
    u.kind +
    " " +
    u.id +
    (u.depth && u.depth !== "normal" ? " · " + u.depth : "");
  const submit = button(el("submit"), "Submit turn", () => {
    if (locked || socket.readyState !== 1) return;
    locked = true;
    status.textContent = "Submitting…";
    render();
    socket.send(
      JSON.stringify({ type: "submit", round: v.round, orders: plan }),
    );
  });
  function select(id: number | undefined, port?: number) {
    unit = id;
    city = port;
    aim = undefined;
    render();
  }
  function queue(m: Command) {
    if (locked) return;
    const key = (a: Command) =>
      a.id +
      "-" +
      (["patrol", "scout", "rebase"].includes(a.kind)
        ? "plane"
        : ["move", "attack", "stand", "link", "unlink"].includes(a.kind)
          ? "course"
          : a.kind === "area"
            ? "blockade"
            : a.kind === "cancel"
              ? "buy"
              : a.kind);
    plan = plan.filter((a) => key(a) !== key(m));
    plan.push(m);
    aim = undefined;
    status.textContent = peer ? "Opponent ready" : "Planning";
    render();
  }
  function patrolBounds(id: number) {
    const f = v.planes.find((p) => p.id === id);
    if (!f) return;
    const home =
      f.home < 0 ? tiles[-1 - f.home] : v.units.find((u) => u.id === f.home);
    if (home) return { home, from: f.position ?? home };
  }
  function paint() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      dpr = devicePixelRatio;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);
    ctx.translate(w / 2, h / 2);
    const point = (p: { x: number; z: number }) =>
      [(p.x - center.x) * scale, (p.z - center.z) * scale] as const;
    const land = new Set(v.land),
      lit = new Set(v.lit),
      rock = new Set(v.mountains),
      shelf = new Set(v.littoral);
    ctx.lineWidth = 1;
    ctx.textAlign = "center";
    ctx.font = "bold 12px system-ui";
    for (const i of v.chart) {
      const [x, y] = point(tiles[i]);
      if (Math.abs(x) > w / 2 + scale || Math.abs(y) > h / 2 + scale) continue;
      ctx.beginPath();
      for (let n = 0; n < 6; n++) {
        const a = ((n + 0.5) * Math.PI) / 3;
        ctx.lineTo(x + Math.cos(a) * scale, y + Math.sin(a) * scale);
      }
      const live = lit.has(i);
      ctx.closePath();
      ctx.fillStyle = rock.has(i)
        ? live
          ? "#eee7da"
          : "#7e8792"
        : shelf.has(i)
          ? live
            ? "#309f99"
            : "#1b545a"
          : land.has(i)
            ? live
              ? "#839759"
              : "#424e39"
            : live
              ? "#175675"
              : "#10344a";
      ctx.fill();
      ctx.strokeStyle = "#ffffff20";
      ctx.stroke();
    }
    const closed = new Set(v.blockades.flatMap((r) => r.path));
    for (const l of v.lanes) {
      const [x, y] = point(tiles[l]);
      ctx.fillStyle = closed.has(l) ? "#ffbc55" : tint(v.team);
      ctx.fillRect(x - 2, y - 2, 4, 4);
    }
    function badge(
      x: number,
      y: number,
      title: string,
      color: string,
      active = false,
    ) {
      ctx.font = "bold 13px system-ui";
      ctx.textAlign = "center";
      const width = ctx.measureText(title).width + 12;
      ctx.fillStyle = active ? "#ffda83" : "#0a2030";
      ctx.fillRect(x - width / 2, y - 11, width, 22);
      ctx.fillStyle = active ? "#0a2030" : color;
      ctx.fillText(title, x, y + 5);
    }
    const focusShip = selected();
    if (focusShip?.own?.signal) {
      const { range, zone } = focusShip.own.signal;
      ctx.save();
      ctx.setLineDash([6, 4]);
      for (const [r, color] of [
        [focusShip.own.vision, "#8be5ff"],
        [range, "#ffc36e"],
        [zone, "#ff866d"],
      ] as const) {
        if (!r) continue;
        ctx.beginPath();
        ctx.arc(...point(focusShip), r * Math.sqrt(3) * scale, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.stroke();
      }
      ctx.restore();
    }
    if (aim?.kind === "patrol") {
      const b = patrolBounds(aim.id);
      if (b)
        for (const [p, r, color] of [
          [b.home, patrolLimit, "#c5a6ff"],
          [b.from, patrolRange, "#ffdb6b"],
        ] as const) {
          ctx.beginPath();
          ctx.arc(...point(p), r * Math.sqrt(3) * scale, 0, 2 * Math.PI);
          ctx.strokeStyle = color;
          ctx.stroke();
        }
    }
    for (const c of v.cities) {
      const [x, y] = point(tiles[c.tile]);
      badge(
        x,
        y,
        (c.star ? "★ " : c.capital ? "⚑ " : "") + c.name + (c.live ? "" : " ?"),
        tint(c.team),
        city === c.tile,
      );
    }
    for (const e of v.echoes) {
      const [x, y] = point(tiles[e.tile]);
      ctx.beginPath();
      ctx.arc(x, y, e.radius * Math.sqrt(3) * scale, 0, Math.PI * 2);
      ctx.setLineDash([4, 5]);
      ctx.strokeStyle = "#ffca64";
      ctx.stroke();
      ctx.setLineDash([]);
      badge(x, y, "? " + e.strength + " noise", "#ffca64");
    }
    for (const u of v.units) {
      const [x, y] = point(u);
      if (u.area) {
        ctx.beginPath();
        ctx.arc(x, y, 3 * Math.sqrt(3) * scale, 0, Math.PI * 2);
        ctx.strokeStyle = "#ffca64";
        ctx.stroke();
      }
      const cmd = plan.find((a) => a.kind === "move" && a.id === u.id);
      const tile = cmd?.kind === "move" ? cmd.tile : u.own?.waypoint;
      if (tile != null) {
        const [a, b] = point(tiles[tile]);
        ctx.beginPath();
        ctx.setLineDash([5, 4]);
        ctx.moveTo(x, y);
        ctx.lineTo(a, b);
        ctx.strokeStyle = "#ffda83";
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#ffda83";
        ctx.fillRect(a - 4, b - 4, 8, 8);
      }
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fillStyle = tint(u.team);
      ctx.fill();
      ctx.lineWidth = unit === u.id ? 4 : 1;
      ctx.strokeStyle = unit === u.id ? "#ffda83" : "#102535";
      ctx.stroke();
      ctx.fillStyle = "#061e30";
      ctx.fillText(String(u.id), x, y + 4);
      if (scale > 12 || unit === u.id)
        badge(x, y - 23, label(u), tint(u.team), unit === u.id);
    }
    for (const f of v.planes)
      if (f.position) badge(...point(f.position), "✈ " + f.id, tint(v.team));
  }
  function render() {
    const baseName = (b: number) =>
      b < 0
        ? (v.cities.find((c) => c.tile === -1 - b)?.name ?? "City")
        : "Carrier #" + b;
    const cost = plan.reduce(
      (total, m) =>
        m.kind === "buy"
          ? total +
            (v.cities
              .find((c) => c.tile === m.id)
              ?.own?.offers.find((o) => o.job === m.job)?.paid ?? 0)
          : total,
      0,
    );
    submit.disabled = locked || cost > v.cash;
    submit.textContent = locked
      ? "Orders locked"
      : "Submit turn · " + plan.length;
    el("turn").textContent =
      "Turn " +
      (v.round + 1) +
      " · " +
      v.cash +
      " credits" +
      (cost
        ? " · " +
          (cost > v.cash ? "Short " + (cost - v.cash) : v.cash - cost + " left")
        : "");
    el("seat").textContent = v.team ? "EAST / CORAL" : "WEST / BLUE";
    el("seat").style.color = tint(v.team);
    el("scoreline").textContent =
      "West " +
      v.points[0] +
      "   /   East " +
      v.points[1] +
      " VP  ·  " +
      v.controlled +
      " of 5 ★ supplied · +" +
      payout(v.controlled) +
      " VP/turn" +
      (v.occupation.some(Boolean)
        ? " · Capital held " +
          v.occupation.map((x) => (x / 10).toFixed(1)).join(" / ") +
          " turns"
        : "");
    orders.replaceChildren();
    details.replaceChildren();
    fleet.replaceChildren();
    tip.textContent = aim
      ? "Choose a " +
        (aim.kind === "scout" || aim.kind === "patrol"
          ? "destination"
          : "visible enemy") +
        " · Esc cancels"
      : "Drag to pan · Scroll to zoom · Click a unit, then a tile or enemy";
    for (const [i, m] of plan.entries()) {
      const suffix =
        "base" in m
          ? " → " + baseName(m.base)
          : "tile" in m
            ? " → " + m.tile
            : "target" in m
              ? " → #" + m.target
              : "on" in m
                ? m.on
                  ? " on"
                  : " off"
                : m.kind === "buy"
                  ? " " + m.job
                  : "";
      button(
        orders,
        i + 1 + ". " + m.kind + " #" + m.id + suffix + " ×",
        () => {
          plan.splice(i, 1);
          render();
        },
      ).disabled = locked;
    }
    const u = selected(),
      c = v.cities.find((a) => a.tile === city);
    const action = (name: string, fn: () => void) => {
      button(details, name, fn).disabled = locked;
    };
    if (u?.own) {
      const a = u.own,
        id = u.id;
      text(
        details,
        label(u) +
          " · " +
          u.hp +
          "/" +
          u.max +
          " HP · " +
          a.moves +
          " moves" +
          (a.blocked ? " · Blocked" : "") +
          (a.warning ? " · Sonar contact" : ""),
      );
      if (a.signal) {
        const s = a.signal;
        text(
          details,
          `Vision ${a.vision} · Ship contact ${s.range} hexes · Radar +${s.radar} · Sonar +${s.sonar} · Boost +${s.boost}`,
        );
        if (s.zone) text(details, "Fleet blockade · " + s.zone + " hexes");
        if (a.leader !== null)
          action("Leave fleet #" + a.leader, () =>
            queue({ kind: "unlink", id }),
          );
        for (const base of a.carriers)
          action("Join carrier #" + base, () =>
            queue({ kind: "link", id, base }),
          );
        if (u.kind === "carrier") {
          const wing = v.units.filter((x) => x.own?.leader === id);
          const nearby = v.units.filter((x) => x.own?.carriers.includes(id));
          if (nearby.length && wing.length < 6)
            action("Form fleet", () => {
              for (const x of nearby.slice(0, 6 - wing.length))
                queue({ kind: "link", id: x.id, base: id });
            });
          if (wing.length) {
            const ships = [u, ...wing];
            const on = ships.some((x) => x.own?.signal?.radar);
            if (ships.every((x) => !x.own?.signal?.locked))
              action(on ? "Fleet radar off" : "Fleet radar on", () => {
                for (const x of ships)
                  if (!!x.own?.signal?.radar === on)
                    queue({ kind: "emcon", id: x.id, on });
              });
          }
        }
        if (!s.locked)
          action(s.radar ? "EMCON · Radar off" : "Restore radar", () =>
            queue({ kind: "emcon", id, on: !!s.radar }),
          );
      }
      action(a.hold ? "Auto fire" : "Hold fire", () =>
        queue({ kind: "hold", id, on: !a.hold }),
      );
      if (u.kind === "armor" || u.kind === "destroyer")
        action("Stand ground · Auto fire", () => queue({ kind: "stand", id }));
      if (a.boost) action("Boost defense", () => queue({ kind: "boost", id }));
      if (a.canPing && ["destroyer", "submarine"].includes(u.kind))
        action(a.sonar ? "Sonar off" : "Sonar on", () =>
          queue({ kind: "sonar", id, on: !a.sonar }),
        );
      if (u.kind === "carrier")
        action(a.guard ? "Auto" : "Defend only", () =>
          queue({ kind: "guard", id, on: !a.guard }),
        );
      if (u.kind === "submarine") {
        if (u.depth === "shallow")
          text(
            details,
            "Shallow · Dive requires open ocean. Surface attacks can hit you.",
          );
        else if (!a.blockade)
          action(a.dive ? "Surface" : "Dive", () =>
            queue({ kind: "dive", id, on: !a.dive }),
          );
        if (a.signature)
          text(
            details,
            "Last noise " +
              a.signature.lastNoise +
              " · Stealth " +
              a.signature.stealth,
          );
        if (!a.dive)
          action(
            u.area ? "Lift area blockade" : "Area blockade · 3 · Public",
            () => queue({ kind: "area", id, on: !u.area }),
          );
        if (a.canBlock || (a.blockade && !u.area))
          action(
            a.blockade && !u.area ? "Lift blockade" : "Covert blockade · 1",
            () => queue({ kind: "blockade", id, on: !a.blockade || u.area }),
          );
      }
    }
    if (c) {
      text(
        details,
        c.name +
          " · Level " +
          c.level +
          (c.live ? "" : " · Last seen") +
          (c.progress
            ? (c.claimant === v.team
                ? " · Your capture "
                : " · Enemy capture ") +
              Math.round(c.progress * 100) +
              "%"
            : ""),
      );
      if (c.own) {
        text(
          details,
          [c.own.supplied ? "Supplied" : "Cut off", ...c.own.buildings].join(
            " · ",
          ),
        );
        text(details, "Vision " + c.own.vision + " hexes");
        if (c.own.recovery)
          text(
            details,
            "Recovering · " +
              c.own.recovery +
              "t · Units +1 turn · Carrier locked",
          );
        if (unitDiscount(c.level))
          text(
            details,
            "Units −" +
              unitDiscount(c.level) +
              "%" +
              (c.level === 4 ? " · Ships −1 turn" : ""),
          );
        c.own.jobs.forEach((j, index) =>
          action(
            "Cancel " + j.kind + " (" + Math.ceil(j.remaining / 10) + "t)",
            () => queue({ kind: "cancel", id: c.tile, index }),
          ),
        );
        for (const kind of ["air", "battery"] as const)
          if (c.own[kind])
            action(kind + " strike", () => {
              aim = { kind, id: c.tile };
              render();
            });
        for (const o of c.own.offers)
          action(
            "Build " +
              (o.job === "tower" ? "Observation tower (+4 vision)" : o.job) +
              " · " +
              o.paid +
              " · " +
              o.duration / 10 +
              "t",
            () => queue({ kind: "buy", job: o.job, id: c.tile }),
          );
        const local = { level: c.level, buildings: c.own.buildings };
        const later = [];
        for (const job of [
          "armor",
          "destroyer",
          "submarine",
          "cruiser",
          "carrier",
          "fighter",
          "awacs",
          "upgrade",
        ] as const) {
          if (
            c.own.offers.some((o) => o.job === job) ||
            (job === "upgrade" && c.level === 4)
          )
            continue;
          const quote = buildQuote(local, job, true, c.own.recovery);
          const lock = buildLock(c.level, job, c.own.recovery);
          if (lock || quote.paid > v.cash)
            later.push(
              job + " " + quote.paid + (lock ? " (" + lock + ")" : ""),
            );
        }
        if (later.length) text(details, "Plan ahead · " + later.join(" · "));
        text(
          details,
          [
            "",
            "Lv 2 unlocks submarines, cruisers, aircraft and supply forwarding",
            "Lv 3 unlocks carriers, 5% off units, a build slot, veteran shipyards and 60 HP aircraft repair with airfield works",
            "Lv 4 gives 10% off units and ships build one turn faster. Shipyards train idle ships. Airfield works fully repair idle planes.",
            "Max level",
          ][c.level],
        );
      }
    }
    for (const f of v.planes)
      if (f.home === (city !== undefined ? -city - 1 : unit) && f.ready)
        action(
          (f.model === "awacs" ? "Patrol" : "Scout") +
            " #" +
            f.id +
            (f.model === "awacs" ? " · 14 move / 28 from home" : " · 14 hex"),
          () => {
            aim = { kind: f.model === "awacs" ? "patrol" : "scout", id: f.id };
            render();
          },
        );
    for (const f of v.planes) {
      if (f.home !== (city !== undefined ? -city - 1 : unit) || !f.bases.length)
        continue;
      const picker = document.createElement("select");
      picker.setAttribute("aria-label", "Transfer plane #" + f.id);
      picker.add(new Option("Transfer #" + f.id + " · 1 turn", ""));
      for (const b of f.bases) picker.add(new Option(baseName(b), String(b)));
      picker.disabled = locked;
      picker.onchange = () => {
        if (picker.value)
          queue({ kind: "rebase", id: f.id, base: Number(picker.value) });
      };
      details.append(picker);
    }
    text(fleet, "Fleet & ports").className = "eyebrow";
    for (const ship of v.units)
      if (ship.own)
        button(fleet, label(ship), () => {
          focus(ship);
          select(ship.id);
        });
    for (const port of v.cities)
      button(fleet, (port.star ? "★ " : "") + port.name, () => {
        focus(tiles[port.tile]);
        select(undefined, port.tile);
      }).style.color = tint(port.team);
    text(
      fleet,
      "Teal water costs ships 1.5 moves. White ridges block surface vision and cut missile range by 40%. Supply 2/3/4/5 stars for 2/5/8/11 VP each turn. Win at 100 VP or occupy the enemy capital for three turns. Destroyers and landed armor capture ports. Click an order to remove it.",
    );
    paint();
  }
  function zoom(factor: number) {
    scale = Math.max(4, Math.min(42, scale * factor));
    paint();
  }
  button(el("tools"), "−", () => zoom(0.8));
  button(el("tools"), "+", () => zoom(1.25));
  button(el("tools"), "Home", () => {
    focus(
      v.units.find((u) => u.own) ??
        tiles[v.cities.find((c) => c.own)?.tile ?? 0],
    );
    scale = 19;
    paint();
  });
  let drag: { x: number; y: number; cx: number; cz: number } | undefined;
  canvas.onpointerdown = (e) => {
    drag = { x: e.clientX, y: e.clientY, cx: center.x, cz: center.z };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    center.x = drag.cx - (e.clientX - drag.x) / scale;
    center.z = drag.cz - (e.clientY - drag.y) / scale;
    paint();
  };
  canvas.onpointerup = (e) => {
    const start = drag;
    drag = undefined;
    if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5)
      return;
    const x = (e.offsetX - canvas.clientWidth / 2) / scale + center.x,
      z = (e.offsetY - canvas.clientHeight / 2) / scale + center.z;
    const nearest = map.nearest(x, z);
    if (Math.hypot(nearest.x - x, nearest.z - z) > 1) return;
    const tile = nearest.id;
    const ship = v.units.find(
      (u) =>
        Math.hypot(u.x - x, u.z - z) * scale < 12 ||
        (scale > 12 &&
          Math.abs(u.x - x) * scale < 40 &&
          Math.abs((u.z - z) * scale - 23) < 11),
    );
    if (aim) {
      if (aim.kind === "patrol") {
        const b = patrolBounds(aim.id);
        if (!b) return;
        const issue = patrolIssue(b.from, b.home, tiles[tile]);
        if (issue) {
          tip.textContent =
            issue === "base"
              ? "Stay within " + patrolLimit + " hexes of home"
              : "Move up to " + patrolRange + " hexes from here";
          return;
        }
      }
      if (aim.kind === "scout" || aim.kind === "patrol")
        queue({ kind: aim.kind, id: aim.id, tile });
      else if (ship && !ship.own)
        queue({ kind: aim.kind, id: aim.id, target: ship.id });
      return;
    }
    if (ship?.own) return select(ship.id);
    if (unit !== undefined) {
      if (ship) queue({ kind: "attack", id: unit, target: ship.id });
      else queue({ kind: "move", id: unit, tile });
    } else select(undefined, tile);
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    zoom(e.deltaY > 0 ? 0.85 : 1.18);
  };
  window.onkeydown = (e) => {
    if (e.key === "Escape") select(undefined);
  };
  window.onresize = paint;
  focus(v.units.find((u) => u.own)!);
  return {
    update(view: View, failed: number[]) {
      v = view;
      locked = v.winner !== null;
      peer = false;
      plan = [];
      aim = undefined;
      if (!selected()) unit = undefined;
      if (locked)
        button(el("controls"), "New match", () => {
          history.replaceState(null, "", location.pathname + location.search);
          location.reload();
        });
      status.textContent = locked
        ? v.winner === -1
          ? "Draw"
          : v.winner === v.team
            ? "Victory"
            : "Defeat"
        : failed.length
          ? "Orders unable to execute · " + failed.join(", ")
          : "Planning";
      render();
    },
    stop(message: string) {
      locked = true;
      status.textContent = message;
      render();
      button(el("controls"), "New room", () => {
        history.replaceState(null, "", location.pathname + location.search);
        location.reload();
      });
    },
    error(message: string) {
      locked = false;
      status.textContent = message;
      render();
    },
    ready(t: number) {
      if (t === v.team) status.textContent = "Waiting for opponent";
      else {
        peer = true;
        if (!locked) status.textContent = "Opponent ready";
      }
    },
  };
}
start();
