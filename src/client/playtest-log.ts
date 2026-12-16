import { turnIncome } from "../game/domination";
import type { State } from "../game/isles";
import { cityBase } from "../game/air";
import { controllerOf } from "../game/missions";
import { droneHP, dronesAt, type Drone } from "../game/ornithopter";

type Phase = "start" | "orders" | "opening" | "resolved";
const round = (n: number) => Math.round(n * 100) / 100;
const droneSummary = (drones?: Drone[]) =>
  drones?.length
    ? drones.map((d) => ({
        mode: d.state.mode,
        hp: round(droneHP(d)),
        ...("tile" in d.state ? { tile: d.state.tile } : {}),
        ...(d.mission ? { mission: d.mission } : {}),
      }))
    : undefined;

// Explicit fields only. Never capture the page URL, browser preferences,
// player names, or room/session data. Team 0 is the player, team 1 the AI.
export function playtestSnapshot(g: State, phase: Phase) {
  const d = g.op.contest;
  const rival = controllerOf(g, 1);
  if (rival === "human" || g.remote) return;
  const decision = phase === "orders" || phase === "opening";
  return {
    phase,
    difficulty:
      phase === "start"
        ? rival === "admiral"
          ? "admiral"
          : g.op.policy
            ? "veteran"
            : "standard"
        : undefined,
    turn: decision ? d.round + 1 : Math.ceil(g.time / 10),
    options: phase === "start" ? d.options : undefined,
    crown:
      d.options.format === "crown"
        ? {
            ...d.rules,
            partners: [...d.network.crownPartners],
          }
        : undefined,
    points: d.points,
    holdSeconds: d.occupation,
    vpRate: [turnIncome(g, d, 0), turnIncome(g, d, 1)],
    gold: g.cash,
    totals: decision ? undefined : d.history.turns.at(-1)?.sides,
    winner: g.winner,
    reason: d.reason || undefined,
    ports: g.cities.map((c, i) => ({
      tile: c.tile,
      team: c.team,
      level: c.level,
      wallHP: c.wallHP,
      runwayHP: c.runwayHP,
      name: phase === "start" ? c.name : undefined,
      star: c.star || undefined,
      connected: d.network.connected.has(c.tile),
      progress: c.progress ? round(c.progress) : undefined,
      claimant: g.claimants[i] ?? undefined,
      jobs: c.jobs.length
        ? c.jobs.map((j) => [j.kind, round(j.remaining)])
        : undefined,
      built: c.buildings.length ? c.buildings : undefined,
      drones: droneSummary(dronesAt(g, cityBase(c.tile))),
      buyDrone: c.buyDrone,
    })),
    fleet: g.units.map((u) => ({
      id: u.id,
      team: u.team,
      kind: u.kind,
      hp: round(u.hp),
      xp: u.xp || undefined,
      tile: g.grid.nearest(u.x, u.z).id,
      to: u.waypoint ?? u.path.at(-1),
      target: u.target ?? undefined,
      mode: u.target === null ? undefined : u.targetMode,
      rail: u.railTarget,
      leader: u.leader ?? undefined,
      hold: u.stance === "hold" || undefined,
      blockade: u.blockading || undefined,
      deep: u.submerged || undefined,
      blocked: u.blocked || undefined,
      drones: droneSummary(dronesAt(g, u.id)),
    })),
    buoys: g.buoys?.length
      ? g.buoys.map((b) => ({
          team: b.team,
          tile: b.tile,
          expires: round(b.expires),
        }))
      : undefined,
    planes: g.air.fighters.map((f) => ({
      id: f.id,
      team: f.team,
      model: f.model,
      hp: round(f.hp),
      home: f.home,
      scout: f.scout && g.grid.nearest(f.scout.x, f.scout.z).id,
      transfer: f.transit?.to,
      grounded: f.grounded || undefined,
      patrol: f.orbit?.patrol?.to,
    })),
    flights: [...g.air.flights.values()].map((f) => ({
      ids: f.ids,
      role: f.role,
      target: f.target,
    })),
    cityOrders: d.cityOrders.size ? [...d.cityOrders] : undefined,
    damage:
      phase === "resolved"
        ? g.damageLog?.map((hits) => hits.filter((hit) => hit.target.own))
        : undefined,
  };
}

export function playtestLog(g: State) {
  if (
    typeof location === "undefined" ||
    location.origin !== "https://tidefront.localhost" ||
    controllerOf(g, 1) === "human" ||
    g.remote
  )
    return;
  const match = crypto.randomUUID();
  const start = performance.now();
  let pending = Promise.resolve();
  function record(phase: Phase) {
    const snapshot = playtestSnapshot(g, phase);
    if (!snapshot) return;
    // Freeze the submitted order before the first simulation tick. Network
    // writes stay ordered, but never hold up gameplay.
    const body = JSON.stringify({
      match,
      elapsedMs: Math.round(performance.now() - start),
      ...snapshot,
    });
    pending = pending
      .then(async () => {
        const response = await fetch("/api/playtest", {
          method: "POST",
          body,
          headers: { "Content-Type": "application/json" },
          credentials: "omit",
          redirect: "error",
          referrerPolicy: "origin",
          keepalive: body.length < 60000,
        });
        if (!response.ok)
          console.warn("Playtest log unavailable", response.status);
      })
      .catch(() => console.warn("Playtest log unavailable"));
  }
  record("start");
  return record;
}
