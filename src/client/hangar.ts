import type { CityStrike } from "../game/domination";
import { supplied } from "../game/supply";
import {
  airDefense,
  cityAA,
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
} from "../game/air";
import type { State } from "../game/isles";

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
    targets?: Record<CityStrike, { id: number }[]>,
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
    const flights = flightsAt(g, base);
    const trials = !!g.op?.contest?.options.trials;
    const hasBombers = wing.some((f) => f.model === "bomber");
    const hasFighters = wing.some((f) => f.model === "multirole");
    const hasInterceptors = wing.some((f) => f.model === "interceptor");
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
      transferId,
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
    function render(base: Base) {
      // The base's name is its own span so the phone sheet, whose title
      // already names the carrier or port, can show just "Flight deck".
      const heading = line("baseHeading", "");
      const baseName = document.createElement("span");
      baseName.className = "baseName";
      baseName.textContent = name(base) + " · ";
      heading.append(
        baseName,
        port && port.level < 2
          ? "Coastal defense"
          : base < 0
            ? "Airfield"
            : "Flight deck",
      );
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
          const ready = cityReady(g, port, kind);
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
        wing.filter((f) => f.model !== "awacs").length +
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
        const label = document.createElement("div");
        label.textContent =
          (f.model === "bomber"
            ? "Bomber "
            : f.model === "interceptor"
              ? "Interceptor "
              : f.model === "awacs"
                ? "AWACS "
                : trials
                  ? "Fighter "
                  : "✈ ") +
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
        if (
          !active &&
          f.model === "interceptor" &&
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
            transferId = null;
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
        } else if (
          g.op &&
          (f.model === "multirole" || f.model === "interceptor") &&
          !active &&
          !f.grounded &&
          !f.attacked &&
          !(port && runwayClosed(port))
        )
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
        const transfer = button(
          row,
          active
            ? flight?.role === "strike"
              ? f.model === "interceptor"
                ? "Escorting"
                : "On strike"
              : flight?.role === "returning"
                ? "Returning"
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
        if (!active) {
          transfer.classList.add("transfer");
          transfer.setAttribute("aria-expanded", String(transferId === f.id));
        }
        if (transferId === f.id) destinations(f.id);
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
        const support = model === "awacs";
        for (const to of bases) {
          const full = support
            ? supportFull(g, to)
            : slotCount(g, to) >= capacity(to, g);
          button(
            panel,
            name(to) +
              "   " +
              (support
                ? "AWACS berth"
                : slotCount(g, to) + "/" + capacity(to, g)) +
              (model === "bomber" && to >= 0
                ? " · City only"
                : full
                  ? " · Full"
                  : ""),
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
        const guard = d.guardOnly.has(base);
        line(
          "baseNote baseState",
          trials && (orders?.air || orders?.bomber)
            ? "Only the selected wings will launch. Other fighters can defend."
            : guard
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
          guard ? "Enable auto strikes" : "Defend only",
          () => {
            if (guard) d.guardOnly.delete(base);
            else d.guardOnly.add(base);
            update(base, locked, targets, mode);
          },
          !!(orders?.air || orders?.bomber),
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
