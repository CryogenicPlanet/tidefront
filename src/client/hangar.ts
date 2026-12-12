import type { CityStrike } from "../game/domination";
import { supplied } from "../game/supply";
import {
  airDefense,
  supportFull,
  setOrbit,
  canPatrol,
  awacsSight,
  strikePreview,
  cityRange,
  cityReady,
  orderCityStrike,
  reserved,
  repairRate,
  setGrounded,
  canRebase,
  capacity,
  cityBase,
  rebase,
  slotCount,
  stationed,
  type Base,
} from "../game/air";
import type { State, Unit } from "../game/isles";

export function hangar(
  g: State,
  panel: HTMLElement,
  confirm: (message: string) => void,
  chooseScout: (id: number) => void,
  aim: (kind: CityStrike) => void,
) {
  let transferId: number | null = null;
  let previous = "";
  let lastBase: Base | null = null;
  const name = (base: Base) =>
    base < 0
      ? (g.cities.find((c) => cityBase(c.tile) === base)?.name ?? "Airfield")
      : "Carrier " + base;
  function update(
    base: Base | null,
    locked: boolean,
    targets?: Record<CityStrike, Unit[]>,
    mode: "turn" | "live" = "turn",
  ) {
    if (base !== lastBase) {
      transferId = null;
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
    const flight = g.air.flights.get(base);
    const bases = [
      ...g.cities
        .filter((c) => c.level >= 2 && c.team === 0)
        .map((c) => cityBase(c.tile)),
      ...g.units
        .filter((u) => u.kind === "carrier" && u.team === 0)
        .map((u) => u.id),
    ].filter((id) => id !== base);
    const legs = g.air.fighters.filter(
      (f) =>
        f.team === 0 && f.transit && (f.transit.to === base || f.home === base),
    );
    if (!wing.some((f) => f.id === transferId)) transferId = null;
    const d = g.op?.contest;
    const port =
      d && base < 0
        ? g.cities.find((c) => cityBase(c.tile) === base)
        : undefined;
    const orders = d?.cityOrders.get(base);
    const key = JSON.stringify([
      orders,
      mode,
      targets?.air.length,
      targets?.battery.length,
      port?.level,
      port?.buildings,
      port && supplied(g, port),
      d?.guardOnly.has(base),
      base,
      locked,
      transferId,
      wing,
      wing.map((f) =>
        f.scout
          ? (f.scout.returning ? "return" : "out") +
            Math.ceil(f.scout.start + 10 - g.time)
          : null,
      ),
      rate,
      flight?.ids,
      flight?.role,
      legs.map((f) => [
        f.id,
        f.transit?.to,
        Math.ceil(f.transit!.arrival - g.time),
      ]),
      bases.map((id) => [id, slotCount(g, id), supportFull(g, id)]),
      slotCount(g, base),
    ]);
    if (previous === key) return;
    previous = key;
    panel.replaceChildren();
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
    line(
      "baseHeading",
      name(base) +
        " · " +
        (port && port.level < 2
          ? "Coastal defense"
          : base < 0
            ? "Airfield"
            : "Flight deck"),
    );
    if (port) {
      for (const kind of ["air", "battery"] as const) {
        if (
          kind === "air" ? port.level < 2 : !port.buildings.includes("battery")
        )
          continue;
        const queued = orders?.[kind];
        const row = line("strikeRow", "");
        const label = kind === "air" ? "Air strike" : "Missile strike";
        const ready = cityReady(g, port, kind);
        const count = targets?.[kind].length ?? 0;
        const status = queued
          ? "→ #" + queued.target
          : !supplied(g, port)
            ? "Cut off"
            : !ready
              ? flight
                ? "Busy"
                : "No fighter"
              : count
                ? count + (count === 1 ? " target" : " targets")
                : cityRange(g, kind) + " hexes";
        const b = button(row, label + " · " + status, () => aim(kind), !ready);
        b.dataset.strike = kind;
        b.classList.toggle("inRange", count > 0 && !queued);
        b.title = queued
          ? "Choose another target"
          : "Select an enemy unit on the map";
        if (queued)
          button(row, "Cancel", () => {
            orderCityStrike(g, port, kind, null);
            confirm(label + " cancelled · Default behavior restored");
          }).setAttribute("aria-label", "Cancel " + label);
      }
      if (orders?.air || orders?.battery)
        line(
          "baseNote",
          "Queued for the next launch · Select a strike to retarget.",
        );
      else if (port.buildings.includes("battery"))
        line(
          "baseNote",
          "Battery fires automatically unless you choose a target.",
        );
      if (port.level < 2) return;
    }
    line(
      "baseStats",
      wing.filter((f) => f.model === "multirole").length +
        " / " +
        capacity(base) +
        (g.op ? " multirole fighters · AA " : " fighters · Air defense ") +
        (base < 0 ? airDefense.city : airDefense.carrier),
    );
    if (g.op) line("baseNote", "Air strike · " + strikePreview(g, base));
    if (!wing.length)
      line(
        "baseNote",
        base < 0
          ? g.op
            ? "Choose Units to build a fighter."
            : "Build a fighter below."
          : "Transfer fighters here from an airfield.",
      );
    for (const f of wing) {
      const active = flight?.ids.includes(f.id);
      const row = line("planeRow", "");
      const label = document.createElement("div");
      label.textContent =
        (f.model === "awacs" ? "AWACS " : "✈ ") +
        String(f.id).padStart(2, "0") +
        "   " +
        f.hp +
        " HP";
      const bar = document.createElement("meter");
      bar.min = 0;
      bar.max = 100;
      bar.low = 35;
      bar.high = 65;
      bar.optimum = 100;
      bar.value = f.hp;
      label.append(bar);
      row.append(label);
      if (reserved(g, f)) {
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
      if (f.model === "awacs") {
        const status = document.createElement("small");
        status.textContent = f.orbit
          ? awacsSight + " hex sight"
          : "Stowed · No sight";
        row.classList.add("supportRow");
        label.append(status);
        button(
          row,
          f.orbit ? "Recall" : "Launch",
          () => {
            if (!setOrbit(g, f, !f.orbit))
              return confirm("Check airfield supply and repair status.");
            transferId = null;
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
            transferId = null;
            chooseScout(f.id);
          },
          !canPatrol(g, f, 0),
        );
        if (f.orbit) continue;
      } else if (g.op && !active && !f.grounded)
        button(row, "Scout", () => {
          transferId = null;
          chooseScout(f.id);
        }).className = "scout";
      if (!active && f.hp < 100) {
        const status = document.createElement("small");
        status.textContent =
          (f.grounded ? "Grounded" : "Ready") +
          (f.flew
            ? " · No repair · Flew"
            : rate
              ? " · +" +
                Math.min(100 - f.hp, rate) +
                (f.grounded ? " HP this turn" : " HP if idle")
              : " · No repair · Cut off");
        label.append(status);
        button(
          row,
          f.grounded ? "Resume" : "Repair",
          () => {
            if (!setGrounded(g, f.id, !f.grounded)) return;
            transferId = null;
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
      button(
        row,
        active
          ? flight?.role === "strike"
            ? "On strike"
            : "Intercepting"
          : transferId === f.id
            ? "Cancel"
            : "Transfer",
        () => {
          transferId = transferId === f.id ? null : f.id;
          update(base, locked, targets, mode);
        },
        active,
      );
    }
    if (wing.length)
      line(
        "baseNote",
        rate
          ? "Idle fighters heal " +
              rate +
              " HP per turn. Repair keeps a damaged fighter out of missions until full."
          : "Repairs paused until supply returns.",
      );
    if (transferId !== null) {
      const id = transferId;
      line(
        "baseNote",
        bases.length
          ? "Choose a destination · " + transferTime
          : "No other friendly airfield or carrier.",
      );
      const support = wing.find((f) => f.id === id)?.model === "awacs";
      for (const to of bases) {
        const full = support
          ? supportFull(g, to)
          : slotCount(g, to) >= capacity(to);
        button(
          panel,
          name(to) +
            "   " +
            (support ? "AWACS berth" : slotCount(g, to) + "/" + capacity(to)) +
            (full ? " · Full" : ""),
          () => {
            if (!rebase(g, id, to))
              return confirm("That transfer is no longer available.");
            transferId = null;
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
          !canRebase(g, id, to),
        ).className = "dest";
      }
    }
    for (const f of legs)
      line(
        "baseNote",
        "✈ " +
          f.id +
          " → " +
          name(f.transit!.to) +
          " · " +
          (mode === "turn"
            ? "1 turn"
            : Math.ceil(f.transit!.arrival - g.time) + "s"),
      );
    if (d && base < 0) {
      const guard = d.guardOnly.has(base);
      line(
        "baseNote",
        guard
          ? orders?.air
            ? "Defense resumes after this strike"
            : "Defense only · 9 hexes"
          : "Auto wing · Strike 13 · Defend 9 hexes",
      );
      button(
        panel,
        guard ? "Enable auto strikes" : "Defend only",
        () => {
          if (guard) d.guardOnly.delete(base);
          else d.guardOnly.add(base);
          update(base, locked, targets, mode);
        },
        !!orders?.air,
      );
      return;
    }
    if (g.op && base >= 0) {
      if (d)
        line(
          "baseNote",
          "Idle fighters intercept unless you select Hold fire or assign a strike.",
        );
      return;
    }
    line(
      "baseNote",
      base < 0
        ? "Fighters automatically defend nearby allies."
        : "Each fighter that gets through deals 10 damage.",
    );
  }
  return update;
}
