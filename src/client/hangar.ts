import type { CityStrike } from "../game/domination";
import { supplied } from "../game/supply";
import {
  aircraftHP,
  airDefense,
  airfieldCapacity,
  carrierCapacity,
  cityAA,
  cityTileOfBase,
  runwayHP,
  runwayClosed,
  portTarget,
  supportFull,
  setOrbit,
  canPatrol,
  awacsSight,
  strikePreview,
  flightFor,
  flightsAt,
  setEscort,
  cityRange,
  bomberRange,
  coverHexes,
  interceptorRange,
  bomberHeavyBonus,
  cityReady,
  orderCityStrike,
  reserved,
  defenseOnly,
  repairRate,
  setGrounded,
  canRebase,
  capacity,
  cityBase,
  rebase,
  slotCount,
  stationed,
  type Base,
  type Fighter,
} from "../game/air";
import {
  droneHost,
  droneHosts,
  droneCapacity,
  droneHP,
  droneRange,
  droneTorpedoRange,
  canOrderDrone,
  cancelDronePurchase,
  droneCost,
  orderDrone,
} from "../game/ornithopter";
import { aircraft, droneSpec, isSupportAir } from "../game/unit-spec";
import type { State, Unit } from "../game/isles";
import type { View } from "../multiplayer/duel";
import { isAirSlotJob, isSupportAirJob } from "../schema";

export type PreviewGuard = {
  readonly unit: (id: number) => boolean;
  readonly plane: (id: number) => boolean;
  readonly planeGroundChanged: (f: Pick<Fighter, "id" | "grounded">) => boolean;
  readonly airfield: (tile: number) => boolean;
  readonly battery: (tile: number) => boolean;
  readonly base: (id: Base) => boolean;
  readonly airCapacity: (base: Base, g: State) => number;
  readonly airOccupied: (base: Base, g: State, awacs: boolean) => number;
  readonly canAcceptPlane: (base: Base, g: State, awacs: boolean) => boolean;
};

const allowAllPreview: PreviewGuard = {
  unit: () => true,
  plane: () => true,
  planeGroundChanged: () => false,
  airfield: () => true,
  battery: () => true,
  base: () => true,
  airCapacity: (base, g) => capacity(base, g),
  airOccupied: (base, g, awacs) =>
    awacs ? (supportFull(g, base) ? 1 : 0) : slotCount(g, base),
  canAcceptPlane: (base, g, awacs) =>
    awacs ? !supportFull(g, base) : slotCount(g, base) < capacity(base, g),
};

// Entities created only in a local rush preview do not exist on the server
// until the turn resolves. Gate all client/hangar interactions through one
// predicate backed by the authoritative SeatView.
export function createPreviewGuard(
  getView: () => View | undefined,
): PreviewGuard {
  const unit = (id: number) => {
    const view = getView();
    return !view || view.units.some((v) => v.id === id);
  };
  const plane = (id: number) => {
    const view = getView();
    return !view || view.planes.some((v) => v.id === id);
  };
  const planeGroundChanged = (f: Pick<Fighter, "id" | "grounded">) => {
    const view = getView();
    if (!view) return false;
    const prev = view.planes.find((p) => p.id === f.id);
    return prev !== undefined && prev.grounded !== f.grounded;
  };
  const airfield = (tile: number) => {
    const view = getView();
    return (
      !view || (view.cities.find((port) => port.tile === tile)?.level ?? 0) >= 2
    );
  };
  const battery = (tile: number) => {
    const view = getView();
    return (
      !view ||
      !!view.cities
        .find((port) => port.tile === tile)
        ?.own?.buildings.includes("battery")
    );
  };
  const airCapacity = (base: Base, g: State) => {
    const view = getView();
    if (!view) return capacity(base, g);
    if (base < 0) {
      const c = view.cities.find((port) => port.tile === cityTileOfBase(base));
      if (!c?.own || c.level < 2) return 0;
      return c.own.buildings.includes("aviation")
        ? airfieldCapacity(c.level)
        : 4;
    }
    const carrier = view.units.find(
      (v) => v.id === base && v.own && v.kind === "carrier",
    );
    if (!carrier?.own) return 0;
    return carrierCapacity(!!view.trials, carrier.own.xp);
  };
  const airOccupied = (base: Base, g: State, awacs: boolean) => {
    const view = getView();
    if (!view)
      return awacs ? (supportFull(g, base) ? 1 : 0) : slotCount(g, base);
    // Start-of-turn planes stay counted at their initial base (departures do
    // not free same-turn server slots), locally rushed preview planes keep
    // their slot occupied, and live city job cancels/buys and newly planned
    // arrivals update occupancy immediately.
    const viewPlaneIds = new Set(view.planes.map((p) => p.id));
    const startPlanes = view.planes.filter(
      (p) =>
        p.team === view.team &&
        (p.destination ?? p.home) === base &&
        isSupportAir(p.model) === awacs,
    );
    const startIds = new Set(startPlanes.map((p) => p.id));
    const newArrivals = g.air.fighters.filter(
      (f) =>
        f.team === 0 &&
        f.transit?.to === base &&
        isSupportAir(f.model) === awacs &&
        !startIds.has(f.id),
    ).length;
    const rushedHere = g.air.fighters.filter(
      (f) =>
        f.team === 0 &&
        !f.transit &&
        f.home === base &&
        isSupportAir(f.model) === awacs &&
        !viewPlaneIds.has(f.id),
    ).length;
    const queued =
      base < 0
        ? (g.cities
            .find((c) => c.tile === cityTileOfBase(base))
            ?.jobs.filter((j) =>
              awacs ? isSupportAirJob(j.kind) : isAirSlotJob(j.kind),
            ).length ?? 0)
        : 0;
    return startPlanes.length + newArrivals + rushedHere + queued;
  };
  const canAcceptPlane = (base: Base, g: State, awacs: boolean) =>
    airOccupied(base, g, awacs) < (awacs ? 1 : airCapacity(base, g));
  return {
    unit,
    plane,
    planeGroundChanged,
    airfield,
    battery,
    base: (id) => (id < 0 ? airfield(cityTileOfBase(id)) : unit(id)),
    airCapacity,
    airOccupied,
    canAcceptPlane,
  };
}

type HangarPicker =
  | { readonly kind: "none" }
  | { readonly kind: "plane"; readonly id: number }
  | { readonly kind: "drone"; readonly slot: number };

export function hangar(
  g: State,
  panel: HTMLElement,
  confirm: (message: string) => void,
  chooseScout: (id: number) => void,
  aim: (kind: CityStrike) => void,
  aimDrone: (slot: number, kind: "patrol" | "buoy" | "torpedo") => void,
  guard: PreviewGuard = allowAllPreview,
) {
  let picker: HangarPicker = { kind: "none" };
  let previous = "";
  let lastBase: Base | null = null;
  const name = (base: Base) =>
    base < 0
      ? (g.cities.find((c) => cityBase(c.tile) === base)?.name ?? "Airfield")
      : "Carrier " + base;
  const hostName = (base: Base) =>
    base < 0
      ? name(base)
      : (g.units.find((u) => u.id === base)?.kind === "cruiser"
          ? "Cruiser "
          : "Destroyer ") + base;
  const droneCount = (host: Pick<Unit, "drones">) =>
    host.drones?.filter((d) => d.state.mode !== "lost").length ?? 0;
  function update(
    base: Base | null,
    locked: boolean,
    targets?: Record<CityStrike, { id: number }[]>,
    mode: "turn" | "live" = "turn",
    focusedDrone: number | null = null,
  ) {
    if (base !== lastBase) {
      picker = { kind: "none" };
      lastBase = base;
    }
    panel.hidden = base === null;
    if (base === null) {
      previous = "";
      return;
    }
    const transferTime = mode === "turn" ? "1 turn" : "10s";
    const rate = repairRate(g, base);
    const wing = stationed(g, base);
    const flights = flightsAt(g, base);
    const trials = !!g.op?.contest?.options.trials;
    const hasBombers = wing.some((f) => f.model === "bomber");
    const hasFighters = wing.some((f) => f.model === "multirole");
    const hasInterceptors = wing.some((f) => f.model === "interceptor");
    const bases = [
      ...g.cities
        .filter((c) => c.level >= 2 && c.team === 0 && guard.airfield(c.tile))
        .map((c) => cityBase(c.tile)),
      ...g.units
        .filter((u) => u.kind === "carrier" && u.team === 0 && guard.unit(u.id))
        .map((u) => u.id),
    ].filter((id) => id !== base);
    const legs = g.air.fighters.filter(
      (f) =>
        f.team === 0 && f.transit && (f.transit.to === base || f.home === base),
    );
    if (picker.kind === "plane") {
      const planeId = picker.id;
      if (!wing.some((f) => f.id === planeId)) picker = { kind: "none" };
    }
    const d = g.op?.contest;
    const port =
      d && base < 0
        ? g.cities.find((c) => cityBase(c.tile) === base)
        : undefined;
    const host = droneHost(g, base);
    const shipDeck = host && base >= 0;
    const showDrones =
      host && (shipDeck || host.drones?.length || host.buyDrone !== undefined);
    const droneSlot = picker.kind === "drone" ? picker.slot : null;
    const destinations =
      droneSlot !== null && host
        ? droneHosts(g).filter(
            (v) =>
              guard.base(v.id) &&
              canOrderDrone(
                g,
                host,
                { kind: "rebase", base: v.id },
                0,
                droneSlot,
              ),
          )
        : [];
    const orders = d?.cityOrders.get(base);
    const key = JSON.stringify([
      host?.drones,
      host?.buyDrone,
      host && droneCapacity(host),
      focusedDrone,
      picker,
      destinations.map((v) => [v.id, droneCount(v)]),
      bases.map((to) => [
        to,
        guard.airOccupied(to, g, false),
        guard.airOccupied(to, g, true),
        guard.airCapacity(to, g),
      ]),
      port ? [guard.airfield(port.tile), guard.battery(port.tile)] : true,
      wing.map((f) => guard.plane(f.id)),
      orders,
      mode,
      targets?.air.length,
      targets?.bomber.length,
      targets?.battery.length,
      port?.level,
      port?.runwayHP,
      port?.runwayCratered,
      port?.wallHP,
      port?.buildings,
      port && supplied(g, port),
      defenseOnly(g, base),
      base,
      locked,
      wing,
      wing.map((f) =>
        f.scout
          ? (f.scout.returning ? "return" : "out") +
            Math.ceil(f.scout.start + 10 - g.time)
          : null,
      ),
      rate,
      flights.map((flight) => [flight.ids, flight.role]),
      legs.map((f) => [
        f.id,
        f.transit?.to,
        Math.ceil(f.transit!.arrival - g.time),
      ]),
      bases.map((id) => [
        id,
        slotCount(g, id),
        capacity(id, g),
        supportFull(g, id),
      ]),
      capacity(base, g),
      slotCount(g, base),
    ]);
    if (previous === key) return;
    previous = key;
    panel.replaceChildren();
    // Controls lead and the notes that explain them follow, so the plane
    // orders never sit below a page of rules.
    const notes: string[] = [];
    const note = (text: string) => {
      notes.push(text);
    };
    render(base);
    for (const text of notes) line("baseNote", text);
    function line(cls: string, text: string) {
      const node = document.createElement("div");
      node.className = cls;
      node.textContent = text;
      panel.append(node);
      return node;
    }
    function button(
      parent: HTMLElement,
      text: string,
      fn: () => void,
      disabled = false,
    ) {
      const b = document.createElement("button");
      b.textContent = text;
      b.disabled = disabled || locked;
      b.onclick = fn;
      parent.append(b);
      return b;
    }
    // Every aircraft opens with the same label: name, hull, hull bar.
    function planeLabel(
      row: HTMLElement,
      text: string,
      hp: number,
      max: number = aircraftHP,
    ) {
      const label = document.createElement("div");
      label.textContent = text + "   " + hp + " HP";
      const bar = document.createElement("meter");
      bar.min = 0;
      bar.max = max;
      bar.low = Math.round(max * 0.35);
      bar.high = Math.round(max * 0.65);
      bar.optimum = max;
      bar.value = hp;
      label.append(bar);
      row.append(label);
      return label;
    }
    function planeStatus(label: HTMLElement, text: string) {
      const status = document.createElement("small");
      status.textContent = text;
      label.append(status);
    }
    function repairStatus(
      hp: number,
      grounded: boolean,
      flew: boolean,
      max: number = aircraftHP,
    ) {
      const state = grounded ? "Grounded" : "Ready";
      if (flew) return state + " · No repair · Flew";
      if (!rate) return state + " · No repair · Cut off";
      return `${state} · +${Math.min(max - hp, rate)} ${grounded ? "HP this turn" : "HP if idle"}`;
    }
    function droneRows() {
      if (!host?.drones) return;
      const drones = host.drones;
      const count = droneCount(host);
      line(
        "baseStats",
        `${count} / ${droneCapacity(host)} ASW drones${host.buyDrone !== undefined ? " · 1 queued" : ""}`,
      );
      for (const [slot, drone] of drones.entries()) {
        const { state, order } = drone;
        if (
          state.mode === "lost" ||
          (focusedDrone !== null && slot !== focusedDrone)
        )
          continue;
        const hp = droneHP(drone);
        const row = line("planeRow droneRow", "");
        row.dataset.slot = String(slot);
        const title = "Drone " + String(slot + 1).padStart(2, "0");
        const label = planeLabel(row, title, hp, droneSpec.hp);
        const closed = !!port && runwayClosed(port);
        if (order) {
          planeStatus(
            label,
            order.kind === "rebase"
              ? "Transfer → " + hostName(order.base)
              : "Queued · " +
                  {
                    patrol: "Patrol",
                    buoy: "Buoy",
                    torpedo: "Attack",
                    return: "Recall",
                  }[order.kind],
          );
          button(row, "Cancel order", () => {
            delete drone.order;
            confirm(title + " order cancelled");
          });
          continue;
        }
        if (state.mode === "return") {
          button(row, "Returning", () => {}, true);
          continue;
        }
        if (state.mode === "patrol" && state.transfer !== undefined) {
          planeStatus(label, "→ " + hostName(state.transfer));
          button(row, "Transferring", () => {}, true);
          continue;
        }
        if (state.mode === "patrol")
          planeStatus(
            label,
            hp < droneSpec.hp ? "On station · Recall to repair" : "On station",
          );
        else if (hp < droneSpec.hp)
          planeStatus(
            label,
            repairStatus(hp, closed, !!drone.flew, droneSpec.hp),
          );
        if (closed && state.mode === "deck") {
          button(row, "Runway closed", () => {}, true);
          continue;
        }
        const aimAt = (kind: "patrol" | "buoy" | "torpedo", text: string) => {
          const b = button(row, text, () => {
            picker = { kind: "none" };
            aimDrone(slot, kind);
          });
          b.title =
            kind === "torpedo"
              ? `Torpedo · ${droneTorpedoRange} hexes`
              : `${droneRange} hexes`;
          return b;
        };
        aimAt("patrol", "Patrol").className = "scout";
        aimAt("buoy", "Buoy");
        aimAt("torpedo", "Attack");
        if (state.mode === "patrol")
          button(
            row,
            "Recall",
            () => {
              picker = { kind: "none" };
              if (orderDrone(g, host, { kind: "return" }, 0, slot))
                confirm(title + " · Return queued");
            },
            closed,
          );
        const moving = picker.kind === "drone" && picker.slot === slot;
        const transfer = button(row, moving ? "Cancel" : "Transfer", () => {
          picker = moving ? { kind: "none" } : { kind: "drone", slot };
          update(base, locked, targets, mode, focusedDrone);
        });
        transfer.className = "transfer";
        transfer.setAttribute("aria-expanded", String(moving));
        if (!moving) continue;
        line(
          "baseNote transferNote",
          destinations.length
            ? "Choose a destination · " + transferTime
            : `No free berth within ${droneRange} hexes.`,
        );
        for (const dest of destinations)
          button(
            panel,
            `${hostName(dest.id)}   ${droneCount(dest)}/${droneCapacity(dest)}`,
            () => {
              if (
                !orderDrone(g, host, { kind: "rebase", base: dest.id }, 0, slot)
              )
                return confirm("That transfer is no longer available.");
              picker = { kind: "none" };
              confirm(
                `${title} → ${hostName(dest.id)} · ${transferTime} flight`,
              );
            },
          ).className = "dest";
      }
      if (host.buyDrone !== undefined && focusedDrone === null) {
        const row = line("planeRow droneRow", "");
        const title = "Drone " + String(host.buyDrone + 1).padStart(2, "0");
        const label = planeLabel(row, title, droneSpec.hp, droneSpec.hp);
        planeStatus(label, "Queued · Purchase · Ready next turn");
        button(row, "Cancel purchase", () => {
          if (!cancelDronePurchase(g, host)) return;
          confirm(`Drone cancelled · +${droneCost} gold`);
          update(base, locked, targets, mode, focusedDrone);
        });
      }
      if (count)
        note(
          `Drones · Flight ${droneRange} hexes · Torpedo ${droneTorpedoRange} hexes`,
        );
      if (count && !wing.length)
        note(
          rate
            ? `Idle drones heal ${rate} HP per turn.`
            : "Repairs paused until supply returns.",
        );
      if (shipDeck && count < droneCapacity(host))
        note("Transfer drones from a friendly runway.");
    }
    function render(base: Base) {
      // The base's name is its own span so the phone sheet, whose title
      // already names the carrier or port, can show just "Flight deck".
      const heading = line("baseHeading", "");
      const baseName = document.createElement("span");
      baseName.className = "baseName";
      baseName.textContent = (shipDeck ? hostName(base) : name(base)) + " · ";
      heading.append(
        baseName,
        port && port.level < 2
          ? "Coastal defense"
          : base < 0
            ? "Airfield"
            : "Flight deck",
      );
      if (showDrones) droneRows();
      if (shipDeck || focusedDrone !== null) return;
      if (port) {
        if (port.level >= 2 && runwayHP(port) < 100)
          line(
            "baseNote",
            "Runway " +
              runwayHP(port) +
              "/100" +
              (runwayClosed(port) ? " · Closed until 40 HP" : " · Open") +
              (supplied(g, port) && !port.progress
                ? " · +10/turn"
                : " · Repairs paused"),
          );
        for (const kind of ["air", "bomber", "battery"] as const) {
          if (
            kind === "battery"
              ? !port.buildings.includes("battery")
              : port.level < 2 ||
                (kind === "bomber" ? !hasBombers : trials && !hasFighters)
          )
            continue;
          const queued = orders?.[kind];
          const row = line("strikeRow", "");
          const label =
            kind === "battery"
              ? "Missile strike"
              : kind === "bomber"
                ? "Bomber strike"
                : trials
                  ? "Fighter strike"
                  : "Air strike";
          const flying = wing.some(
            (f) =>
              f.model === (kind === "bomber" ? "bomber" : "multirole") &&
              flightFor(g, f),
          );
          const strikeOrderable =
            kind === "battery"
              ? guard.battery(port.tile)
              : guard.airfield(port.tile) &&
                wing.some(
                  (f) =>
                    guard.plane(f.id) &&
                    f.model === (kind === "bomber" ? "bomber" : "multirole") &&
                    !f.grounded &&
                    !f.scout &&
                    !f.attacked &&
                    !flightFor(g, f),
                );
          const baseReady = cityReady(g, port, kind);
          const ready = baseReady && strikeOrderable;
          const count = targets?.[kind].length ?? 0;
          const site = queued && portTarget(g, queued.target);
          const status = queued
            ? site
              ? "→ " + site.city.name + " · " + site.site
              : "→ #" + queued.target
            : kind !== "battery" && runwayClosed(port)
              ? "Runway closed"
              : !supplied(g, port)
                ? "Cut off"
                : baseReady && !strikeOrderable
                  ? "Ready next turn"
                  : !ready
                    ? flying
                      ? "Busy"
                      : "No strike wing"
                    : count
                      ? count + (count === 1 ? " target" : " targets")
                      : cityRange(g, kind, base) + " hexes";
          const b = button(
            row,
            label + " · " + status,
            () => aim(kind),
            !ready,
          );
          b.dataset.strike = kind;
          b.classList.toggle("inRange", count > 0 && !queued);
          b.title = queued
            ? "Choose another target"
            : "Select an enemy unit or port on the map";
          if (queued)
            button(row, "Cancel", () => {
              orderCityStrike(g, port, kind, null);
              confirm(label + " cancelled · Default behavior restored");
            }).setAttribute("aria-label", "Cancel " + label);
        }
        if (orders?.air || orders?.bomber || orders?.battery) {
          if (!trials)
            note("Queued for the next launch · Select a strike to retarget.");
        } else if (port.buildings.includes("battery"))
          note("Battery fires automatically unless you choose a target.");
        if (port.level < 2) return;
      }
      line(
        "baseStats",
        wing.filter((f) => !isSupportAir(f.model)).length +
          " / " +
          capacity(base, g) +
          (d?.options.trials
            ? " combat slots · AA "
            : g.op
              ? " multirole fighters · AA "
              : " fighters · Air defense ") +
          (port ? cityAA(port) : airDefense.carrier),
      );
      if (g.op && (!trials || hasFighters))
        note((trials ? "" : "Air strike · ") + strikePreview(g, base));
      if (hasBombers) note(strikePreview(g, base, "bomber"));
      if (d?.options.trials && base >= 0)
        note(
          "Fill slots via Transfer at an airfield · 40 XP for slot 3 · 100 for faster repair · 200 for slot 4.",
        );
      if (hasInterceptors)
        note(
          `Escorts can join strikes from any base if the target is within ${interceptorRange} hexes of this base. Otherwise they defend.`,
        );
      if (hasBombers)
        note(
          `Bombers · ${bomberRange} hexes · +${bomberHeavyBonus} vs battleships. Only interceptors can engage. AWACS cancels stealth evasion.`,
        );
      if (!wing.length)
        note(
          base < 0
            ? g.op
              ? g.op.contest
                ? "Choose Units → Air to build a fighter."
                : "Choose Units to build a fighter."
              : "Build a fighter below."
            : "Transfer fighters here from an airfield.",
        );
      for (const f of wing) {
        const flight = flightFor(g, f);
        const active = !!flight;
        const row = line("planeRow", "");
        const label = planeLabel(
          row,
          (f.model === "bomber"
            ? "Bomber "
            : f.model === "interceptor"
              ? "Interceptor "
              : f.model === "awacs"
                ? "AWACS "
                : trials
                  ? "Fighter "
                  : "✈ ") + String(f.id).padStart(2, "0"),
          f.hp,
        );
        if (!guard.plane(f.id)) {
          button(row, "Ready next turn", () => {}, true);
          continue;
        }
        if (
          !active &&
          aircraft[f.model].canEscort &&
          !f.scout &&
          !f.grounded &&
          !f.attacked &&
          trials
        ) {
          const assignment = document.createElement("select");
          assignment.setAttribute(
            "aria-label",
            "Interceptor " + f.id + " assignment",
          );
          assignment.className = "escortAssignment";
          const defending = defenseOnly(g, base);
          assignment.title = defending
            ? "Escort assignments pause while this base is set to Defend only."
            : `Escort the first matching strike from any friendly base if the target is within ${interceptorRange} hexes of this interceptor’s home.`;
          assignment.disabled = locked || defending;
          if (defending) assignment.add(new Option("Defend only", "paused"));
          assignment.add(new Option("Air defense", ""));
          assignment.add(new Option("Escort fighters", "air"));
          assignment.add(new Option("Escort bombers", "bomber"));
          assignment.value = defending ? "paused" : (f.escort ?? "");
          assignment.onchange = () => {
            const mode = assignment.value;
            const role = mode === "air" || mode === "bomber" ? mode : undefined;
            if (!setEscort(g, f.id, role)) {
              assignment.value = f.escort ?? "";
              return confirm("This interceptor is no longer available.");
            }
            picker = { kind: "none" };
            confirm(
              "Interceptor " +
                f.id +
                " · " +
                assignment.selectedOptions[0].text,
            );
          };
          label.append(assignment);
        }
        if (!active && reserved(g, f)) {
          button(row, "On strike order", () => {}, true);
          continue;
        }
        if (f.scout) {
          button(
            row,
            (f.scout.returning ? "Returning · " : "Scouting · ") +
              (mode === "turn"
                ? "1 turn"
                : Math.ceil(f.scout.start + 10 - g.time) + "s"),
            () => {},
            true,
          );
          continue;
        }
        if (isSupportAir(f.model)) {
          row.classList.add("supportRow");
          planeStatus(
            label,
            f.orbit ? awacsSight + " hex sight" : "Stowed · No sight",
          );
          button(
            row,
            f.orbit ? "Recall" : "Launch",
            () => {
              if (!setOrbit(g, f, !f.orbit))
                return confirm("Check airfield supply and repair status.");
              picker = { kind: "none" };
              confirm(
                f.orbit
                  ? "AWACS orbit · Only fighters can intercept it."
                  : "AWACS recalled",
              );
              update(base, locked, targets, mode);
            },
            !canPatrol(g, f, 0),
          );
          button(
            row,
            f.orbit ? "Move" : "Patrol",
            () => {
              picker = { kind: "none" };
              chooseScout(f.id);
            },
            !canPatrol(g, f, 0),
          );
          if (f.orbit) continue;
        } else if (
          g.op &&
          aircraft[f.model].canScout &&
          !active &&
          !f.grounded &&
          !f.attacked &&
          !(port && runwayClosed(port))
        )
          button(row, "Scout", () => {
            picker = { kind: "none" };
            chooseScout(f.id);
          }).className = "scout";
        if (!active && f.hp < aircraftHP) {
          planeStatus(
            label,
            repairStatus(f.hp, f.grounded, f.flew, aircraftHP),
          );
          button(
            row,
            f.grounded ? "Resume" : "Repair",
            () => {
              if (!setGrounded(g, f.id, !f.grounded)) return;
              picker = { kind: "none" };
              confirm(
                f.grounded
                  ? "Grounded until full HP · Resume anytime"
                  : "Fighter ready for missions",
              );
              update(base, locked, targets, mode);
            },
            !rate && !f.grounded,
          ).className = "repair";
        }
        const flightLocked = active || guard.planeGroundChanged(f);
        const movingPlane = picker.kind === "plane" && picker.id === f.id;
        const transfer = button(
          row,
          active
            ? flight?.role === "strike"
              ? aircraft[f.model].canEscort
                ? "Escorting"
                : "On strike"
              : flight?.role === "returning"
                ? "Returning"
                : "Intercepting"
            : movingPlane
              ? "Cancel"
              : "Transfer",
          () => {
            picker = movingPlane
              ? { kind: "none" }
              : { kind: "plane", id: f.id };
            update(base, locked, targets, mode);
          },
          flightLocked,
        );
        if (!flightLocked) {
          transfer.classList.add("transfer");
          transfer.setAttribute("aria-expanded", String(movingPlane));
        }
        if (movingPlane && !flightLocked) destinations(f.id);
      }
      if (wing.length)
        note(
          rate
            ? trials
              ? "Idle aircraft heal " + rate + " HP per turn."
              : "Idle fighters heal " +
                rate +
                " HP per turn. Repair keeps a damaged fighter out of missions until full."
            : "Repairs paused until supply returns.",
        );
      // Destinations open right under the plane being moved.
      function destinations(id: number) {
        line(
          "baseNote transferNote",
          bases.length
            ? "Choose a destination · " + transferTime
            : "No other friendly airfield or carrier.",
        );
        const model = wing.find((f) => f.id === id)?.model;
        const support = !!model && isSupportAir(model);
        for (const to of bases) {
          const cap = guard.airCapacity(to, g);
          const used = guard.airOccupied(to, g, support);
          const full = !guard.canAcceptPlane(to, g, support);
          button(
            panel,
            name(to) +
              "   " +
              (support ? "AWACS berth" : used + "/" + cap) +
              (model && !aircraft[model].carrierCapable && to >= 0
                ? " · City only"
                : full
                  ? " · Full"
                  : ""),
            () => {
              if (!rebase(g, id, to))
                return confirm("That transfer is no longer available.");
              picker = { kind: "none" };
              confirm(
                (support ? "AWACS " : "Fighter ") +
                  id +
                  " → " +
                  name(to) +
                  " · " +
                  transferTime +
                  " flight",
              );
              update(base, locked, targets, mode);
            },
            !canRebase(g, id, to) || full,
          ).className = "dest";
        }
      }
      for (const f of legs)
        line(
          "baseNote flightStatus",
          "✈ " +
            f.id +
            " → " +
            name(f.transit!.to) +
            " · " +
            (mode === "turn"
              ? "1 turn"
              : Math.ceil(f.transit!.arrival - g.time) + "s"),
        );
      if (d && base < 0 && (!trials || hasFighters || hasBombers)) {
        const guardOnly = d.guardOnly.has(base);
        line(
          "baseNote baseState",
          trials && (orders?.air || orders?.bomber)
            ? "Only the selected wings will launch. Other fighters can defend."
            : guardOnly
              ? orders?.air || orders?.bomber
                ? "Defense resumes after this strike"
                : "Defense only · " + coverHexes(g, base) + " hexes"
              : "Auto wing · Strike " +
                (hasBombers
                  ? (hasFighters ? cityRange(g, "air", base) + "/" : "") +
                    bomberRange
                  : cityRange(g, "air", base)) +
                " · Defend " +
                coverHexes(g, base) +
                " hexes",
        );
        button(
          panel,
          guardOnly ? "Enable auto strikes" : "Defend only",
          () => {
            if (guardOnly) d.guardOnly.delete(base);
            else d.guardOnly.add(base);
            update(base, locked, targets, mode);
          },
          !!(orders?.air || orders?.bomber) ||
            (!!port && !guard.airfield(port.tile)),
        );
        return;
      }
      if (d && base < 0) return;
      if (g.op && base >= 0) {
        if (d)
          note(
            trials
              ? "While fighters strike, unassigned interceptors defend unless you select Hold fire."
              : "Idle fighters intercept unless you select Hold fire or assign a strike.",
          );
        return;
      }
      note(
        base < 0
          ? "Fighters automatically defend nearby allies."
          : "Each fighter that gets through deals 10 damage.",
      );
    }
  }
  return update;
}
