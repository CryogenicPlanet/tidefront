import { speed } from "./hex";
// Direction B, "Signal": orders live on the board itself. The selection gets a radial
// command ring in world space, and the Enter queue is a visible strip of hulls.
// Solid ink and signal-yellow shapes with chamfered corners, set in heavy condensed type.
import {
  BUILDS,
  SHIP_STATS,
  availableFunds,
  buildSpec,
  income,
  nextAction,
  objectives,
  orderQueue,
  portById,
  projectedTreasury,
  shipById,
  strikeOutcome,
  strikeStatus,
  strikeTargets,
  vpRate,
  type GameState,
  type Port,
  type StrikeKind,
} from "./game";
import { ICON, arcPath, esc, occluder, pad2, place, pool, roman, type Hud, type HudContext } from "./hud-common";

const teamCls = (t: number): string => (t === 0 ? "az" : t === 1 ? "cr" : "nu");

export function createHudB(ctx: HudContext): Hud {
  const { root, dispatch, world } = ctx;
  root.className = "hud B";
  root.innerHTML = `
    <div class="spot"></div>
    <svg class="lines" width="100%" height="100%"><g class="g-moves"></g><g class="g-strikes"></g><g class="g-aim"></g><g class="g-ring"></g></svg>
    <div class="anchors"></div>
    <div class="radial"></div>
    <div class="corner tl"></div>
    <div class="flags"></div>
    <div class="corner tr"></div>
    <div class="queue-strip"></div>
    <div class="banner" hidden></div>
    <div class="aimbar" hidden></div>
  `;
  const $ = <T extends Element>(sel: string): T => {
    const el = root.querySelector<T>(sel);
    if (!el) throw new Error(`missing ${sel}`);
    return el;
  };
  const tl = $<HTMLElement>(".corner.tl");
  const tr = $<HTMLElement>(".corner.tr");
  const flags = $<HTMLElement>(".flags");
  const strip = $<HTMLElement>(".queue-strip");
  const banner = $<HTMLElement>(".banner");
  const aimbar = $<HTMLElement>(".aimbar");
  const radial = $<HTMLElement>(".radial");
  const spot = $<HTMLElement>(".spot");
  const anchors = $<HTMLElement>(".anchors");
  const gMoves = $<SVGGElement>(".g-moves");
  const gStrikes = $<SVGGElement>(".g-strikes");
  const gAim = $<SVGGElement>(".g-aim");
  const gRing = $<SVGGElement>(".g-ring");
  const labels = pool(anchors, "anc");
  let fan = false;
  let lastSelKey = "";

  root.addEventListener("click", (ev) => {
    const t = (ev.target as Element).closest<HTMLElement>("[data-act]");
    if (!t) return;
    ev.stopPropagation();
    const port = t.dataset.port ?? "";
    const act = t.dataset.act;
    if (act === "air" || act === "missile") {
      const st = strikeStatus(lastState, port, act);
      if (st.kind === "queued") dispatch({ type: "cancel-strike", port, strike: act });
      else dispatch({ type: "begin-target", port, strike: act });
    } else if (act === "fan") {
      fan = !fan;
      render(lastState);
    } else if (act === "build") {
      const spec = BUILDS.find((b) => b.kind === t.dataset.kind);
      if (spec) dispatch({ type: "build", port, kind: spec.kind });
      fan = false;
    } else if (act === "cancel-build") dispatch({ type: "cancel-build", port });
    else if (act === "hold") {
      dispatch({ type: "order-hold", id: t.dataset.id ?? "" });
      dispatch({ type: "advance" });
    } else if (act === "advance") dispatch({ type: "advance" });
    else if (act === "end") ctx.endTurn();
    else if (act === "dismiss") dispatch({ type: "dismiss-recap" });
    else if (act === "cancel") dispatch({ type: "cancel" });
    else if (act === "pick") {
      const kind = t.dataset.kind === "port" ? "port" : "ship";
      dispatch({ type: "select", sel: { kind, id: t.dataset.id ?? "" } });
    }
  });

  let lastState: GameState;

  const renderCorners = (s: GameState): void => {
    tl.innerHTML = `
      <div class="turnchip"><span class="k">Turn</span><span class="n">${pad2(s.turn)}</span></div>
      <div class="tide"><i class="ic">${ICON.tide}</i><span class="n">${availableFunds(s)}</span><span class="d">+${income(s)}</span><span class="nx">${projectedTreasury(s)} next turn</span></div>`;
    tr.innerHTML = objectives(s)
      .map(
        (o) => `<div class="ob ${o.state}"><span class="st"></span><span class="t">${esc(o.title)}</span><span class="rw">${esc(o.reward)}</span></div>`,
      )
      .join("");
  };

  const renderFlags = (s: GameState): void => {
    const [a, c] = s.vp;
    flags.innerHTML = `
      <div class="vp az"><span class="n">${a}</span><span class="r">+${vpRate(s, 0)}</span></div>
      <div class="pennants">${s.ports
        .map((p) => `<span class="pn ${teamCls(p.team)}" title="${esc(p.name)}"><b>${esc(p.name.replace("Port ", "").slice(0, 1))}</b><i>${roman(p.level)}</i></span>`)
        .join("")}<div class="goal"><span style="--a:${(a / s.vpGoal) * 100}%;--c:${(c / s.vpGoal) * 100}%"></span></div><div class="g">first to ${s.vpGoal}</div></div>
      <div class="vp cr"><span class="r">+${vpRate(s, 1)}</span><span class="n">${c}</span></div>`;
  };

  const renderStrip = (s: GameState): void => {
    const q = orderQueue(s);
    const na = nextAction(s);
    if (s.resolving) {
      strip.innerHTML = `<div class="busy">Resolving turn ${s.turn}<span class="progress"></span></div>`;
      return;
    }
    const cards = q
      .map((it) => {
        const cur = s.selection?.id === it.id;
        const next = (na.kind === "unit" || na.kind === "city") && na.id === it.id;
        if (it.kind === "ship") {
          const u = shipById(s, it.id);
          if (!u) return "";
          return `<button class="qc ${cur ? "cur" : ""} ${next ? "next" : ""}" data-act="pick" data-kind="ship" data-id="${u.id}"><i class="ic">${ICON[u.kind]}</i><span>${esc(u.name)}</span></button>`;
        }
        const p = portById(s, it.id);
        return p
          ? `<button class="qc port ${cur ? "cur" : ""} ${next ? "next" : ""}" data-act="pick" data-kind="port" data-id="${p.id}"><i class="ic">${ICON.port}</i><span>${esc(p.name.replace("Port ", ""))}</span></button>`
          : "";
      })
      .join("");
    const label = na.kind === "unit" ? "Next unit" : na.kind === "city" ? "Next city" : "End turn";
    strip.innerHTML = `
      <div class="cards">${cards || `<span class="done">All orders given${s.strikes.length ? ` · ${s.strikes.length} strike${s.strikes.length > 1 ? "s" : ""} armed` : ""}</span>`}</div>
      <button class="go ${na.kind === "end" ? "end" : ""}" data-act="${na.kind === "end" ? "end" : "advance"}"><span>${label}</span><kbd>${ICON.enter}</kbd></button>
      ${na.kind === "end" ? "" : `<button class="early" data-act="end">⇧↵ End turn</button>`}`;
  };

  const renderBanner = (s: GameState): void => {
    const r = s.recap;
    banner.hidden = !r;
    if (!r) return;
    banner.innerHTML = `<div class="hd">Turn ${r.fromTurn} report</div>
      <div class="ls">${r.lines.slice(0, 5).map((l) => `<span class="${l.tone}">${esc(l.text)}</span>`).join("")}</div>
      <div class="ft"><span><i class="ic">${ICON.tide}</i>+${r.income}</span><span>+${r.vpGain[0]} VP</span><button data-act="dismiss">Continue ↵</button></div>`;
  };

  const renderAimbar = (s: GameState): void => {
    aimbar.hidden = s.mode.kind !== "target";
    if (s.mode.kind !== "target") return;
    const n = strikeTargets(s, s.mode.port, s.mode.strike).filter((t) => t.inRange).length;
    aimbar.innerHTML = `<i class="ic">${ICON[s.mode.strike]}</i><b>${s.mode.strike === "air" ? "Air strike" : "Missile strike"}</b><span>Pick a target · ${n} in range</span><button data-act="cancel">Esc</button>`;
  };

  // Radial for a port: strike buttons, shipyard, and an info flag
  const portRadial = (s: GameState, p: Port): string => {
    const btn = (kind: StrikeKind, angle: number): string => {
      const b = kind === "air" ? p.air : p.missile;
      if (!b) return "";
      const st = strikeStatus(s, p.id, kind);
      const cls = st.kind === "queued" ? "armed" : st.kind === "ready" && st.targets > 0 ? "hot" : "off";
      const sub =
        st.kind === "queued"
          ? (() => {
              const o = strikeOutcome(s, p.id, kind, st.target.id);
              return `${esc(st.target.name)} ${o?.sinks ? "sinks" : `${o?.before}→${o?.after}`}`;
            })()
          : st.kind === "ready"
            ? `${st.targets} in range`
            : st.kind === "refit"
              ? `refit ${st.turns}t`
              : st.kind === "funds"
                ? `needs ◆${st.need}`
                : "";
      return `<button class="rb ${cls}" style="--a:${angle}deg" data-act="${kind}" data-port="${p.id}">
        <i class="ic">${ICON[kind]}</i><span class="lb"><b>${kind === "air" ? "Air strike" : "Missile"}<kbd>${kind === "air" ? "A" : "M"}</kbd></b><em>${sub}</em></span></button>`;
    };
    const b = p.build;
    const spec = b ? buildSpec(b.kind) : undefined;
    const yard =
      p.team === 0
        ? b && spec
          ? `<button class="rb armed" style="--a:150deg" data-act="cancel-build" data-port="${p.id}"><i class="ic">${ICON[b.kind]}</i><span class="lb"><b>${spec.label}</b><em>${b.turnsLeft === 1 ? "launches this turn" : `${b.turnsLeft} turns`} · cancel</em></span></button>`
          : `<button class="rb ${fan ? "open" : "hot"}" style="--a:150deg" data-act="fan" data-port="${p.id}"><i class="ic">${ICON.yard}</i><span class="lb"><b>Build</b><em>yard idle</em></span></button>`
        : "";
    const fanHtml =
      fan && !b && p.team === 0
        ? `<div class="fan">${BUILDS.map((x) => {
            const ok = availableFunds(s) >= x.cost;
            return `<button class="fc" data-act="build" data-kind="${x.kind}" data-port="${p.id}" ${ok ? "" : "disabled"}><i class="ic">${ICON[x.kind]}</i><b>${x.label}</b><em>◆${x.cost} · ${x.turns}t</em></button>`;
          }).join("")}</div>`
        : "";
    return `<div class="flag ${teamCls(p.team)}"><span class="lv">${roman(p.level)}</span><div><b>${esc(p.name)}</b><em>${esc(p.role)} · +${p.income} ◆ · ${p.level * 2} VP</em></div></div>
      ${p.team === 0 ? `${btn("air", -40)}${btn("missile", 10)}${yard}` : `<div class="note">${p.team === -1 ? "Bring the landing barge alongside to take it" : "Crimson port"}</div>`}${fanHtml}`;
  };

  const shipRadial = (s: GameState, id: string): string => {
    const u = shipById(s, id);
    if (!u) return "";
    const st = SHIP_STATS[u.kind];
    const hp = world.hpOf(u.id) ?? u.hp;
    const info = `<div class="flag ${teamCls(u.team)} ship"><i class="ic">${ICON[u.kind]}</i><div><b>${esc(u.name)}</b><em>${st.label} · ${hp}/${u.maxHp} · ${speed(u)} hexes</em></div></div>`;
    if (u.team !== 0) {
      const opts = s.ports
        .filter((p) => p.team === 0)
        .flatMap((p) =>
          (["air", "missile"] as const).filter((k) => {
            const t = strikeTargets(s, p.id, k).find((x) => x.ship.id === u.id);
            return t?.inRange && strikeStatus(s, p.id, k).kind === "ready";
          }).map((k) => ({ p, k })),
        );
      return `${info}${opts
        .slice(0, 2)
        .map(({ p, k }, i) => {
          const o = strikeOutcome(s, p.id, k, u.id);
          return `<button class="rb hot" style="--a:${-30 + i * 50}deg" data-act="${k}" data-port="${p.id}"><i class="ic">${ICON[k]}</i><span class="lb"><b>${k === "air" ? "Air" : "Missile"} · ${esc(p.name.replace("Port ", ""))}</b><em>${o?.sinks ? "sinks" : `${o?.before}→${o?.after}`}</em></span></button>`;
        })
        .join("")}`;
    }
    const order = u.order;
    return `${info}
      <button class="rb ${order?.kind === "hold" ? "armed" : "hot"}" style="--a:20deg" data-act="hold" data-id="${u.id}"><i class="ic">${ICON.hold}</i><span class="lb"><b>Hold</b><em>skip this turn</em></span></button>
      <div class="hint">${order?.kind === "move" ? "Course set · click water to change" : "Click a lit hex to queue movement"}</div>`;
  };

  const render = (s: GameState): void => {
    lastState = s;
    const key = s.selection ? `${s.selection.kind}:${s.selection.id}` : "";
    if (key !== lastSelKey) fan = false;
    lastSelKey = key;
    renderCorners(s);
    renderFlags(s);
    renderStrip(s);
    renderBanner(s);
    renderAimbar(s);
    const sel = s.selection;
    radial.innerHTML =
      s.mode.kind === "target" || s.resolving
        ? ""
        : sel?.kind === "port"
          ? (() => {
              const p = portById(s, sel.id);
              return p ? portRadial(s, p) : "";
            })()
          : sel?.kind === "ship"
            ? shipRadial(s, sel.id)
            : "";
    radial.dataset.kind = sel?.kind ?? "";
    root.classList.toggle("targeting", s.mode.kind === "target");
    root.classList.toggle("has-sel", Boolean(sel) && s.mode.kind !== "target");
  };

  const frame = (s: GameState): void => {
    const W = root.clientWidth;
    const H = root.clientHeight;
    const ppu = world.pxPerUnit();
    labels.begin();
    const hidden = occluder([tl, tr, flags, strip, banner, aimbar]);
    for (const p of s.ports) {
      const sc = world.project(p.x, p.anchorY + 0.4, p.z);
      if (!sc.visible || sc.x < -60 || sc.x > W + 60 || sc.y < -20 || sc.y > H + 20) continue;
      const sel = s.selection?.kind === "port" && s.selection.id === p.id;
      if (sel && s.mode.kind !== "target") continue;
      const el = labels.get(
        `p-${p.id}`,
        () => `<div class="pennant ${teamCls(p.team)}"><span class="lv">${roman(p.level)}</span><b>${esc(p.name)}</b>${p.team === 0 && !p.build ? `<i class="dot"></i>` : ""}</div>`,
        `${p.team}${p.build?.kind ?? "-"}`,
      );
      el.style.opacity = hidden(sc.x, sc.y, 170, 30) ? "0.16" : "";
      place(el, Math.min(W - 96, Math.max(96, sc.x)), sc.y);
    }
    for (const u of s.ships) {
      if (!u.alive && world.hpOf(u.id) === undefined) continue;
      const sc = world.shipScreen(u.id, u.kind === "carrier" ? 0.95 : 0.75);
      if (!sc || !sc.visible) continue;
      const hp = world.hpOf(u.id) ?? u.hp;
      const isSel = s.selection?.kind === "ship" && s.selection.id === u.id;
      const ready = u.team === 0 && u.order === null && !s.resolving && !isSel;
      const showHp = hp < u.maxHp || s.hover === u.id;
      const el = labels.get(
        `u-${u.id}`,
        () => `<div class="mark ${teamCls(u.team)}">${ready ? `<i class="rdy"></i>` : ""}${showHp && s.mode.kind !== "target" ? `<span class="hp"><b style="width:${(hp / u.maxHp) * 100}%"></b></span>` : ""}${s.hover === u.id && !isSel ? `<span class="tip">${esc(u.name)}</span>` : ""}</div>`,
        `${ready}${showHp}${hp}${s.hover === u.id}${isSel}${s.mode.kind}`,
      );
      el.style.setProperty("--s", Math.max(0.8, Math.min(1.2, ppu / 26)).toFixed(2));
      place(el, sc.x, sc.y);
    }
    gAim.innerHTML = "";
    if (s.mode.kind === "target") {
      const { port, strike } = s.mode;
      const p = portById(s, port);
      for (const t of strikeTargets(s, port, strike)) {
        const sc = world.shipScreen(t.ship.id, 0.4);
        if (!sc || !sc.visible) continue;
        const o = strikeOutcome(s, port, strike, t.ship.id);
        const hover = s.hover === t.ship.id;
        const el = labels.get(
          `r-${t.ship.id}`,
          () =>
            t.inRange && o
              ? `<div class="tgt ${hover ? "hover" : ""}"><i class="cross"></i><span class="o">${o.sinks ? "SINKS" : `${o.before}<i>→</i>${o.after}`}</span></div>`
              : `<div class="tgt off"><i class="cross"></i></div>`,
          `${t.inRange}${hover}${o?.after}`,
        );
        place(el, sc.x, sc.y);
        if (hover && t.inRange && p) {
          const a = world.project(p.x, p.anchorY * 0.7, p.z);
          gAim.innerHTML = `<path class="aim" d="${arcPath(a.x, a.y, sc.x, sc.y, 0.35)}"/>`;
        }
      }
    }
    gStrikes.innerHTML = s.strikes
      .map((k) => {
        const p = portById(s, k.from);
        const t = world.shipScreen(k.target, 0.4);
        if (!p || !t) return "";
        const a = world.project(p.x, p.anchorY * 0.7, p.z);
        return `<path class="armed ${k.kind}" d="${arcPath(a.x, a.y, t.x, t.y, 0.35)}"/><circle class="armed-end" cx="${t.x}" cy="${t.y}" r="13"/>`;
      })
      .join("");
    gMoves.innerHTML = s.resolving
      ? ""
      : s.ships
          .filter((u) => u.alive && u.order?.kind === "move")
          .map((u) => {
            const o = u.order;
            if (o?.kind !== "move") return "";
            const a = world.project(u.x, 0.05, u.z);
            const b = world.project(o.x, 0.05, o.z);
            return `<path class="course" d="M${a.x},${a.y} L${b.x},${b.y}"/><circle class="course-end" cx="${b.x}" cy="${b.y}" r="5"/>`;
          })
          .join("");
    labels.end();

    // Radial anchor + spotlight
    const sel = s.selection;
    let c: { x: number; y: number; r: number } | null = null;
    if (sel?.kind === "port") {
      const p = portById(s, sel.id);
      if (p) {
        const sc = world.project(p.x, p.anchorY * 0.35, p.z);
        c = { x: sc.x, y: sc.y, r: Math.max(p.rx, p.rz) * ppu * 0.95 + 22 };
      }
    } else if (sel?.kind === "ship") {
      const sc = world.shipScreen(sel.id, 0.25);
      if (sc) c = { x: sc.x, y: sc.y, r: Math.max(46, ppu * 1.7) };
    }
    const sailing = sel?.kind === "ship" && shipById(s,sel.id)?.team === 0;
    radial.classList.toggle("sailing",sailing);
    if (sailing && !s.resolving) {
      radial.style.display = "";
      place(radial,18,H-190);
      spot.style.background = "transparent";
      gRing.innerHTML = "";
    } else if (c && s.mode.kind !== "target" && !s.resolving) {
      radial.style.display = "";
      place(radial, c.x, c.y);
      radial.style.setProperty("--r", `${c.r.toFixed(0)}px`);
      spot.style.background = `radial-gradient(circle at ${c.x}px ${c.y}px, transparent ${c.r * 1.05}px, rgba(4,12,22,.34) ${c.r * 2.6}px)`;
      gRing.innerHTML = `<circle class="ring" cx="${c.x}" cy="${c.y}" r="${c.r}"/><circle class="ring2" cx="${c.x}" cy="${c.y}" r="${c.r + 6}"/>`;
    } else {
      radial.style.display = "none";
      spot.style.background = "transparent";
      gRing.innerHTML = "";
    }
  };

  return {
    render,
    frame,
    dockRect: () => {
      const r = strip.getBoundingClientRect();
      return r.height ? r : null;
    },
  };
}
