import {speed, steps} from "./hex";
// Direction A, "Chart Room": the sea stays clear and the HUD sits on the frame.
// Ivory paper cards with ink type. Places are set in roman caps, ships in italic,
// numbers in DIN Condensed. A single leader line ties the card to the selection.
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
  type Ship,
  type StrikeKind,
} from "./game";
import { ICON, arcPath, esc, occluder, pad2, place, pool, roman, type Hud, type HudContext } from "./hud-common";

const teamCls = (t: number): string => (t === 0 ? "az" : t === 1 ? "cr" : "nu");

export function createHudA(ctx: HudContext): Hud {
  const { root, dispatch, world } = ctx;
  root.className = "hud A";
  root.innerHTML = `
    <div class="scrim scrim-top"></div>
    <div class="scrim scrim-bottom"></div>
    <svg class="lines" width="100%" height="100%">
      <defs>
        <marker id="a-head" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M1 1 9 5 1 9" fill="none" stroke="#f0c977" stroke-width="1.6"/>
        </marker>
      </defs>
      <g class="g-moves"></g><g class="g-strikes"></g><g class="g-aim"></g><path class="leader"/><circle class="leader-dot" r="3.5"/>
    </svg>
    <div class="anchors"></div>
    <header class="ledger"></header>
    <div class="race"></div>
    <details class="logbook"><summary>⚑ Objectives</summary><aside class="orders-list"></aside></details>
    <section class="dossier" hidden></section>
    <div class="prompt" hidden></div>
    <div class="helm"></div>
    <div class="recap" hidden></div>
  `;
  const $ = <T extends Element>(sel: string): T => {
    const el = root.querySelector<T>(sel);
    if (!el) throw new Error(`missing ${sel}`);
    return el;
  };
  const ledger = $<HTMLElement>(".ledger");
  const race = $<HTMLElement>(".race");
  const objs = $<HTMLElement>(".orders-list");
  const dossier = $<HTMLElement>(".dossier");
  const prompt = $<HTMLElement>(".prompt");
  const helm = $<HTMLElement>(".helm");
  const recap = $<HTMLElement>(".recap");
  const anchors = $<HTMLElement>(".anchors");
  const gMoves = $<SVGGElement>(".g-moves");
  const gStrikes = $<SVGGElement>(".g-strikes");
  const gAim = $<SVGGElement>(".g-aim");
  const leader = $<SVGPathElement>(".leader");
  const leaderDot = $<SVGCircleElement>(".leader-dot");
  const labels = pool(anchors, "anc");

  root.addEventListener("click", (ev) => {
    const t = (ev.target as Element).closest<HTMLElement>("[data-act]");
    if (!t) return;
    ev.stopPropagation();
    const port = t.dataset.port ?? "";
    switch (t.dataset.act) {
      case "air":
      case "missile": {
        const k: StrikeKind = t.dataset.act;
        dispatch({ type: "begin-target", port, strike: k });
        return;
      }
      case "cancel-strike":
        dispatch({ type: "cancel-strike", port, strike: t.dataset.kind === "air" ? "air" : "missile" });
        return;
      case "build": {
        const spec = BUILDS.find((b) => b.kind === t.dataset.kind);
        if (spec) dispatch({ type: "build", port, kind: spec.kind });
        return;
      }
      case "cancel-build":
        dispatch({ type: "cancel-build", port });
        return;
      case "hold":
        dispatch({ type: "order-hold", id: t.dataset.id ?? "" });
        dispatch({ type: "advance" });
        return;
      case "clear":
        dispatch({ type: "clear-order", id: t.dataset.id ?? "" });
        return;
      case "strike-at":
        dispatch({ type: "queue-strike", port, strike: t.dataset.kind === "air" ? "air" : "missile", target: t.dataset.id ?? "" });
        return;
      case "advance":
        dispatch({ type: "advance" });
        return;
      case "end":
        ctx.endTurn();
        return;
      case "dismiss":
        dispatch({ type: "dismiss-recap" });
        return;
      case "cancel":
        dispatch({ type: "cancel" });
        return;
    }
  });

  // ------------------------------------------------------------------ static panels
  const renderLedger = (s: GameState): void => {
    const inc = income(s);
    const next = projectedTreasury(s);
    const spend = s.treasury - availableFunds(s);
    ledger.innerHTML = `
      <svg width="36" height="36" viewBox="0 0 48 48" aria-label="Tidefront" fill="none" stroke="#ffd887"><circle cx="24" cy="24" r="19"/><circle cx="24" cy="24" r="16" stroke-dasharray="1 3.19"/><path fill="#ffd887" d="M24 1 29 21 24 18 19 21Z"/><path d="M24 17v19M14 26q10 18 20 0M18 23h12M1 24h10m26 0h10M24 39v8" stroke-width="2"/></svg><div class="cell turn"><span class="k">Turn</span><span class="n">${pad2(s.turn)}</span></div>
      <div class="cell tide" title="${spend} committed · ${next} next turn">

        <span class="n"><i class="ic tide">${ICON.tide}</i>${availableFunds(s)}</span>
        <span class="sub">+${inc}/turn</span>
      </div>`;
  };

  const renderRace = (s: GameState): void => {
    const [a, c] = s.vp;
    const g = s.vpGoal;
    race.innerHTML = `
      <div class="row az"><span class="t">Azure</span><span class="n">${a}</span><span class="track"><b style="width:${Math.min(100, (a / g) * 100)}%"></b><i style="left:${Math.min(100, ((a + vpRate(s, 0)) / g) * 100)}%"></i></span><span class="r">+${vpRate(s, 0)}</span></div>
      <div class="row cr"><span class="t">Crimson</span><span class="n">${c}</span><span class="track"><b style="width:${Math.min(100, (c / g) * 100)}%"></b><i style="left:${Math.min(100, ((c + vpRate(s, 1)) / g) * 100)}%"></i></span><span class="r">+${vpRate(s, 1)}</span></div>
      <div class="cap">First to ${g} VP</div>`;
  };

  const renderObjectives = (s: GameState): void => {
    objs.innerHTML = `<div class="k">Objectives</div>${objectives(s)
      .map(
        (o) => `<div class="obj ${o.state}">
          <i class="mark"></i>
          <div class="t">${esc(o.title)}<span class="rw">${esc(o.reward)}</span></div>
          <div class="d">${esc(o.detail)}</div>
        </div>`,
      )
      .join("")}`;
  };

  const strikeTile = (s: GameState, p: Port, kind: StrikeKind): string => {
    const b = kind === "air" ? p.air : p.missile;
    if (!b) return "";
    const st = strikeStatus(s, p.id, kind);
    const name = kind === "air" ? "Air strike" : "Missile strike";
    const key = kind === "air" ? "A" : "M";
    const spec = `${b.range} lg · ${b.damage} dmg${b.cost ? ` · ◆${b.cost}` : ""}`;
    const active = s.mode.kind === "target" && s.mode.port === p.id && s.mode.strike === kind;
    if (st.kind === "queued") {
      const o = strikeOutcome(s, p.id, kind, st.target.id);
      return `<div class="tile queued">
        <i class="ic">${ICON[kind]}</i>
        <div class="tt">${name}<kbd>${key}</kbd></div>
        <div class="ts">On <em>${esc(st.target.name)}</em> · ${o ? (o.sinks ? `<b class="sink">sinks</b>` : `<b>${o.before} → ${o.after}</b>`) : ""}</div>
        <div class="tf"><button data-act="${kind}" data-port="${p.id}">Retarget</button><button data-act="cancel-strike" data-kind="${kind}" data-port="${p.id}">Cancel</button></div>
      </div>`;
    }
    const ready = st.kind === "ready";
    const status =
      st.kind === "ready"
        ? st.targets > 0
          ? `<b>${st.targets} target${st.targets > 1 ? "s" : ""} in range</b>`
          : `No targets in range`
        : st.kind === "refit"
          ? `Refitting · ${st.turns} turn${st.turns > 1 ? "s" : ""}`
          : st.kind === "funds"
            ? `Needs ◆${st.need}`
            : "";
    const hot = ready && st.kind === "ready" && st.targets > 0;
    return `<button class="tile ${hot ? "hot" : ""} ${ready ? "" : "off"} ${active ? "active" : ""}" data-act="${kind}" data-port="${p.id}" ${hot ? "" : "disabled"}>
      <i class="ic">${ICON[kind]}</i>
      <div class="tt">${name}<kbd>${key}</kbd></div>
      <div class="ts">${spec}</div>
      <div class="tf">${status}</div>
    </button>`;
  };

  const portDossier = (s: GameState, p: Port): string => {
    const mine = p.team === 0;
    const aiming = s.mode.kind === "target" && s.mode.port === p.id ? s.mode.strike : null;
    const inRange = aiming ? strikeTargets(s, p.id, aiming).filter((t) => t.inRange).length : 0;
    const aimNote = aiming
      ? `<div class="aimnote"><span><em>${aiming === "air" ? "Air strike" : "Missile strike"}</em> Click a ship inside the brass ring. ${inRange} in range.</span><button data-act="cancel"><kbd>Esc</kbd>Cancel</button></div>`
      : "";
    const strikes = mine && (p.air || p.missile)
      ? `<div class="sec"><div class="k">${aiming ? "Choose a target" : "Strikes"} <span>resolve at end of turn</span></div><div class="tiles">${strikeTile(s, p, "air")}${strikeTile(s, p, "missile")}</div>${aimNote}</div>`
      : "";
    const b = p.build;
    const bspec = b ? buildSpec(b.kind) : undefined;
    const yard = mine && !aiming
      ? `<details class="sec yard" ${b ? "open" : ""}><summary>Shipyard · ${b ? "In production" : "Build a ship"}</summary>
          ${
            b && bspec
              ? `<div class="building"><i class="ic">${ICON[b.kind]}</i><div><div class="tt">${bspec.label}</div><div class="ts">${b.turnsLeft === 1 ? "Launches at end of turn" : `${b.turnsLeft} turns`}</div></div><button data-act="cancel-build" data-port="${p.id}">Cancel · refund ◆${bspec.cost}</button></div>`
              : `<div class="builds">${BUILDS.map((x) => {
                  const afford = availableFunds(s) >= x.cost;
                  return `<button class="bld" data-act="build" data-kind="${x.kind}" data-port="${p.id}" ${afford ? "" : "disabled"}>
                    <i class="ic">${ICON[x.kind]}</i><span class="bn">${x.label}</span><span class="bc">◆${x.cost} · ${x.turns}t</span></button>`;
                }).join("")}</div>`
          }</details>`
      : "";
    const foreign = !mine
      ? `<div class="sec note">${p.team === -1 ? `Neutral harbor. End a turn with a landing barge beside it to take it: <b>+${p.income} ◆ a turn</b>.` : `Crimson home waters. Out of reach this turn.`}</div>`
      : "";
    return `
      <div class="eyebrow ${teamCls(p.team)}"><span class="rule"></span>${esc(p.role)} · Level ${roman(p.level)}</div>
      <h2 class="place">${esc(p.name)}</h2>
      <div class="meta"><span><i class="ic tide">${ICON.tide}</i>+${p.income} a turn</span><span>${p.level * 2} VP a turn</span>${p.air ? `<span>Airfield</span>` : ""}${p.missile ? `<span>Missile battery</span>` : ""}</div>
      ${strikes}${yard}${foreign}`;
  };

  const shipDossier = (s: GameState, u: Ship): string => {
    const st = SHIP_STATS[u.kind];
    const mine = u.team === 0;
    const hp = world.hpOf(u.id) ?? u.hp;
    const order = u.order;
    let step = "";
    if (mine) {
      step =
        order?.kind === "move"
          ? `<div class="step set"><i class="ic">${ICON.move}</i><div>Course set · ${steps(u, order)} hex<small>Click a lit hex to change it</small></div><button data-act="clear" data-id="${u.id}">Clear</button></div>`
          : order?.kind === "hold"
            ? `<div class="step set"><i class="ic">${ICON.hold}</i><div>Holding position<small>Click a lit hex to set a course</small></div><button data-act="clear" data-id="${u.id}">Clear</button></div>`
            : `<div class="step"><i class="ic">${ICON.move}</i><div>Click a lit hex<small>Moves at turn end</small></div><button data-act="hold" data-id="${u.id}">Hold</button></div>`;
    } else {
      const options = s.ports
        .filter((p) => p.team === 0)
        .flatMap((p) =>
          (["air", "missile"] as const).flatMap((k) => {
            const t = strikeTargets(s, p.id, k).find((x) => x.ship.id === u.id);
            const ss = strikeStatus(s, p.id, k);
            if (!t?.inRange || ss.kind !== "ready") return [];
            const o = strikeOutcome(s, p.id, k, u.id);
            return [`<button class="strike-at" data-act="strike-at" data-kind="${k}" data-port="${p.id}" data-id="${u.id}">
              <i class="ic">${ICON[k]}</i><span>${k === "air" ? "Air strike" : "Missile"} from ${esc(p.name)}</span><b>${o?.sinks ? "sinks" : `${o?.before} → ${o?.after}`}</b></button>`];
          }),
        );
      step = options.length
        ? `<div class="sec"><div class="k">Strike from a city</div>${options.join("")}</div>`
        : `<div class="sec note">No city strike reaches this ship.</div>`;
    }
    return `
      <div class="eyebrow ${teamCls(u.team)}"><span class="rule"></span>${st.label} · ${mine ? "Azure" : "Crimson"}${u.flagship ? " · Flagship" : ""}</div>
      <h2 class="ship"><i class="ic">${ICON[u.kind]}</i>${esc(u.name)}</h2>
      <div class="hpline"><span class="bar ${teamCls(u.team)}"><b style="width:${(hp / u.maxHp) * 100}%"></b></span><span class="num">${hp}<small>/${u.maxHp}</small></span></div>
      <div class="stats"><span><b>${speed(u)}</b> hexes</span><span><b>${st.gun || "–"}</b>Guns</span><span><b>${st.reach || "–"}</b>Reach</span></div>
      ${step}`;
  };

  const renderDossier = (s: GameState): void => {
    const sel = s.selection;
    const p = sel?.kind === "port" ? portById(s, sel.id) : undefined;
    const u = sel?.kind === "ship" ? shipById(s, sel.id) : undefined;
    dossier.hidden = !p && !u;
    const expanded = dossier.dataset.port === p?.id && dossier.querySelector(".yard[open]");
    dossier.dataset.port = p?.id ?? "";
    if (p) dossier.innerHTML = portDossier(s, p);
    else if (u) dossier.innerHTML = shipDossier(s, u);
    if (expanded) dossier.querySelector(".yard")?.setAttribute("open","");
    dossier.className = `dossier ${p ? "is-port" : "is-ship"}`;
  };

  const renderHelm = (s: GameState): void => {
    const q = orderQueue(s);
    const na = nextAction(s);
    const sel = s.selection;
    const glyphs = q
      .slice(0, 9)
      .map((it) => {
        const isNext = (na.kind === "unit" || na.kind === "city") && na.id === it.id;
        const isCur = sel?.id === it.id;
        const icon = it.kind === "ship" ? ICON[shipById(s, it.id)?.kind ?? "destroyer"] : ICON.port;
        return `<i class="q ${isNext ? "next" : ""} ${isCur ? "cur" : ""}">${icon}</i>`;
      })
      .join("");
    if (s.resolving) {
      helm.innerHTML = `<div class="cta busy"><span class="l">Resolving turn ${s.turn}</span><span class="progress"></span></div>`;
      return;
    }
    const sub =
      na.kind === "unit"
        ? (() => {
            const u = shipById(s, na.id);
            return u ? `<em>${esc(u.name)}</em> · ${SHIP_STATS[u.kind].label}` : "";
          })()
        : na.kind === "city"
          ? esc(portById(s, na.id)?.name ?? "")
          : s.strikes.length
            ? `${s.strikes.length} strike${s.strikes.length > 1 ? "s" : ""} will launch`
            : "All orders given";
    const label = na.kind === "unit" ? "Next unit" : na.kind === "city" ? "Next city" : "End turn";
    const count = na.kind === "end" ? "" : `<span class="count">${na.remaining}</span>`;
    helm.innerHTML = `
      ${q.length ? `<div class="queue"><span class="k"></span>${glyphs}</div>` : ""}
      <button class="cta ${na.kind === "end" ? "end" : ""}" data-act="${na.kind === "end" ? "end" : "advance"}">
        <span class="l">${label}${count}</span><span class="s">${sub}</span><kbd class="enter">${ICON.enter}</kbd>
      </button>
      ${na.kind === "end" ? `<div class="alt">Strikes, moves and gunnery resolve together</div>` : `<button class="alt" data-act="end"><kbd>⇧</kbd><kbd>↵</kbd> End turn now</button>`}`;
  };

  const renderPrompt = (s: GameState): void => {
    if (s.mode.kind !== "target" || s.selection?.kind === "port") {
      prompt.hidden = true;
      return;
    }
    const p = portById(s, s.mode.port);
    const n = strikeTargets(s, s.mode.port, s.mode.strike).filter((t) => t.inRange).length;
    prompt.hidden = false;
    prompt.innerHTML = `<i class="ic">${ICON[s.mode.strike]}</i>
      <span class="what">${s.mode.strike === "air" ? "Air strike" : "Missile strike"} from ${esc(p?.name ?? "")}</span>
      <span class="how">Choose a ship in the ring · ${n} in range</span>
      <button data-act="cancel"><kbd>Esc</kbd> Cancel</button>`;
  };

  const renderRecap = (s: GameState): void => {
    const r = s.recap;
    recap.hidden = !r;
    if (!r) return;
    recap.innerHTML = `
      <div class="hd"><span class="k">Dispatch</span><h3>Turn ${r.fromTurn} in brief</h3></div>
      <ul>${r.lines.slice(0, 6).map((l) => `<li class="${l.tone}">${esc(l.text)}</li>`).join("")}</ul>
      <div class="ft"><span><i class="ic tide">${ICON.tide}</i>+${r.income}</span><span>VP +${r.vpGain[0]}</span><span class="cr">Crimson +${r.vpGain[1]}</span>
      <button data-act="dismiss">Continue <kbd class="enter">${ICON.enter}</kbd></button></div>`;
  };

  // ------------------------------------------------------------------ per frame
  const frame = (s: GameState): void => {
    const W = root.clientWidth;
    const H = root.clientHeight;
    const ppu = world.pxPerUnit();
    labels.begin();
    const hidden = occluder([ledger, race, objs, helm, dossier, recap, prompt]);
    // Port labels: roman caps, team rule, level + income
    for (const p of s.ports) {
      const sc = world.project(p.x, p.anchorY + 0.35, p.z);
      if (!sc.visible || sc.x < -60 || sc.x > W + 60 || sc.y < -20 || sc.y > H + 20) continue;
      const sel = s.selection?.kind === "port" && s.selection.id === p.id;
      const flags = p.team === 0 ? [p.air ? "air" : "", p.missile ? "missile" : ""].filter(Boolean) : [];
      const sig = `${p.team}${sel}${flags.join()}${p.build?.kind ?? "-"}`;
      const el = labels.get(
        `p-${p.id}`,
        () => `<div class="plabel ${teamCls(p.team)} ${sel ? "sel" : ""}">
          <div class="nm">${esc(p.name)}</div>
          <div class="rl"></div>
          <div class="mt">${roman(p.level)} <span>·</span> +${p.income}<i class="ic tide">${ICON.tide}</i>${p.team === 0 && !p.build ? `<span class="idle">yard idle</span>` : ""}</div>
        </div>`,
        sig,
      );
      el.style.opacity = !sel && hidden(sc.x, sc.y, 170, 58) ? "0.16" : "";
      place(el, Math.min(W - 92, Math.max(92, sc.x)), sc.y);
    }
    // Ship pips: ready chevron, damage bar, hover name
    const targeting = s.mode.kind === "target";
    for (const u of s.ships) {
      if (!u.alive && world.hpOf(u.id) === undefined) continue;
      const sc = world.shipScreen(u.id, u.kind === "carrier" ? 0.95 : 0.75);
      if (!sc || !sc.visible) continue;
      const hp = world.hpOf(u.id) ?? u.hp;
      const ready = u.team === 0 && u.order === null && !s.resolving && !(s.selection?.kind === "ship" && s.selection.id === u.id);
      const hover = s.hover === u.id;
      const showHp = hp < u.maxHp || hover || (s.selection?.kind === "ship" && s.selection.id === u.id);
      const scale = Math.max(0.8, Math.min(1.2, ppu / 26));
      const sig = `${ready}${hover}${showHp}${hp}${u.team}`;
      const el = labels.get(
        `u-${u.id}`,
        () => `<div class="upip ${teamCls(u.team)} ${hover ? "hover" : ""}">
          ${ready ? `<i class="ready"></i>` : ""}
          ${showHp && !targeting ? `<span class="hp"><b style="width:${(hp / u.maxHp) * 100}%"></b></span>` : ""}
          ${hover && !targeting ? `<span class="nm"><em>${esc(u.name)}</em> ${SHIP_STATS[u.kind].label}</span>` : ""}
        </div>`,
        sig,
      );
      el.style.setProperty("--s", scale.toFixed(2));
      el.style.opacity = hidden(sc.x, sc.y, 36, 24) ? "0.2" : "";
      place(el, sc.x, sc.y);
    }
    // Targeting reticles with outcome
    gAim.innerHTML = "";
    if (s.mode.kind === "target") {
      const { port, strike } = s.mode;
      const p = portById(s, port);
      for (const t of strikeTargets(s, port, strike)) {
        const sc = world.shipScreen(t.ship.id, 0.4);
        if (!sc || !sc.visible) continue;
        const o = strikeOutcome(s, port, strike, t.ship.id);
        const hover = s.hover === t.ship.id;
        const sig = `${t.inRange}${hover}${o?.after}`;
        const el = labels.get(
          `r-${t.ship.id}`,
          () =>
            t.inRange && o
              ? `<div class="ret ${hover ? "hover" : ""}"><i class="br"></i>
                  <div class="out"><em>${esc(t.ship.name)}</em><span class="hpx"><b style="width:${(o.after / o.max) * 100}%"></b><s style="left:${(o.after / o.max) * 100}%;width:${((o.before - o.after) / o.max) * 100}%"></s></span>
                  <span class="v">${o.sinks ? `<b class="sink">Sinks</b>` : `${o.before} → <b>${o.after}</b>`}</span></div></div>`
              : `<div class="ret off"><span>Out of range</span></div>`,
          sig,
        );
        place(el, sc.x, sc.y);
        if (hover && t.inRange && p) {
          const a = world.project(p.x, p.anchorY * 0.7, p.z);
          gAim.innerHTML = `<path class="aim" d="${arcPath(a.x, a.y, sc.x, sc.y)}" marker-end="url(#a-head)"/>`;
        }
      }
    }
    // Queued strikes: brass arcs with a badge at the target
    gStrikes.innerHTML = s.strikes
      .map((k) => {
        const p = portById(s, k.from);
        const t = world.shipScreen(k.target, 0.4);
        if (!p || !t) return "";
        const a = world.project(p.x, p.anchorY * 0.7, p.z);
        return `<path class="queued ${k.kind}" d="${arcPath(a.x, a.y, t.x, t.y)}" marker-end="url(#a-head)"/>`;
      })
      .join("");
    for (const k of s.strikes) {
      const t = world.shipScreen(k.target, 0.4);
      if (!t) continue;
      const el = labels.get(`q-${k.from}-${k.kind}`, () => `<i class="qbadge ${k.kind}">${ICON[k.kind]}</i>`, k.kind);
      place(el, t.x + (k.kind === "air" ? -16 : 16), t.y - 30);
    }
    // Move orders: dashed course lines
    gMoves.innerHTML = s.resolving
      ? ""
      : s.ships
          .filter((u) => u.alive && u.order?.kind === "move")
          .map((u) => {
            const o = u.order;
            if (o?.kind !== "move") return "";
            const a = world.project(u.x, 0.05, u.z);
            const b = world.project(o.x, 0.05, o.z);
            return `<path class="course" d="M${a.x},${a.y} L${b.x},${b.y}"/>`;
          })
          .join("");
    // Hover move preview for selected ship
    labels.end();
    // Leader line from the dossier to the selected object
    const sel = s.selection;
    const target =
      sel?.kind === "ship"
        ? world.shipScreen(sel.id, 0.2)
        : sel?.kind === "port"
          ? (() => {
              const p = portById(s, sel.id);
              return p ? world.project(p.x, p.anchorY * 0.45, p.z) : null;
            })()
          : null;
    if (!dossier.hidden && target && target.visible) {
      const r = dossier.getBoundingClientRect();
      const hr = root.getBoundingClientRect();
      const ax = r.right - hr.left;
      const ay = r.top - hr.top + 28;
      const bx = target.x;
      const by = target.y;
      const elbow = Math.min(bx - 30, ax + 40);
      leader.setAttribute("d", bx > ax ? `M${ax},${ay} L${elbow},${ay} L${bx},${by}` : "");
      leaderDot.setAttribute("cx", String(bx));
      leaderDot.setAttribute("cy", String(by));
      leader.style.display = bx > ax ? "" : "none";
      leaderDot.style.display = bx > ax ? "" : "none";
    } else {
      leader.style.display = "none";
      leaderDot.style.display = "none";
    }
  };

  return {
    render(s) {
      renderLedger(s);
      renderRace(s);
      renderObjectives(s);
      renderDossier(s);
      renderHelm(s);
      renderPrompt(s);
      renderRecap(s);
      root.classList.toggle("targeting", s.mode.kind === "target");
      root.classList.toggle("resolving", s.resolving);
    },
    frame,
    dockRect: () => (dossier.hidden ? null : dossier.getBoundingClientRect()),
  };
}
