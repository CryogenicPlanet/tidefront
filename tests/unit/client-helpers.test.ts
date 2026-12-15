import { describe, expect, test } from "bun:test";
import { parseOnOff, parseSkyMode } from "../../src/client/preferences";
import {
  buildTurnRecapEntries,
  captureTurnSnapshot,
  formatParticipantName,
} from "../../src/client/turn-recap";
import type { JobKind } from "../../src/game/isles";
import { world } from "../../src/multiplayer/duel";

const unitNames: Record<JobKind, string> = {
  tower: "Observation tower",
  walls: "Walls + coastal guns",
  repairWalls: "Repair walls",
  battery: "Missile battery",
  depot: "Supply depot",
  market: "Trade port",
  shipyard: "Shipyard",
  aviation: "Airfield works",
  factory: "Factory",
  submarine: "Submarine",
  supply: "Supply ship",
  landing: "Assault ship",
  frigate: "Frigate",
  battleship: "Battleship",
  cruiser: "Cruiser",
  armor: "Tank",
  carrier: "Carrier",
  destroyer: "Destroyer",
  upgrade: "Upgrade",
  awacs: "AWACS",
  interceptor: "Interceptor",
  bomber: "Stealth bomber",
  fighter: "Multirole fighter",
};

describe("preferences decoding", () => {
  test("parseSkyMode accepts known sky modes and falls back to day", () => {
    expect(parseSkyMode("day")).toBe("day");
    expect(parseSkyMode("sunset")).toBe("sunset");
    expect(parseSkyMode("moon")).toBe("moon");
    expect(parseSkyMode("cycle")).toBe("cycle");
    expect(parseSkyMode("invalid")).toBe("day");
  });

  test("parseOnOff decodes explicit on/off literals only", () => {
    expect(parseOnOff("on")).toBe(true);
    expect(parseOnOff("off")).toBe(false);
    expect(parseOnOff("true")).toBeUndefined();
  });
});

describe("turn recap", () => {
  test("formatParticipantName renders side, model, port, and unknown participants", () => {
    expect(formatParticipantName(null, unitNames)).toBe("Unknown attacker");
    expect(
      formatParticipantName({ own: true, kind: "defense" }, unitNames),
    ).toBe("Your fleet defense");
    expect(
      formatParticipantName(
        { own: false, kind: "port", name: "Meridian" },
        unitNames,
      ),
    ).toBe("Meridian");
    expect(
      formatParticipantName(
        { own: true, kind: "plane", model: "multirole", id: 7 },
        unitNames,
      ),
    ).toBe("Your Multirole fighter #7");
  });

  test("buildTurnRecapEntries detects captures, repairs, and pending alerts", () => {
    const g = world(178, 4);
    const before = captureTurnSnapshot(g);
    const neutral = g.cities.find((c) => c.team === -1);
    const destroyer = g.units.find(
      (u) => u.team === 0 && u.kind === "destroyer",
    );
    expect(neutral).toBeDefined();
    expect(destroyer).toBeDefined();
    if (!neutral || !destroyer) return;

    neutral.team = 0;
    destroyer.hp = Math.min(destroyer.max, destroyer.hp + 10);
    // Start below max in snapshot to verify repair detection
    const beforeWithHurt = {
      ...before,
      fleet: new Map([
        ...before.fleet,
        [destroyer.id, { u: destroyer, hp: destroyer.hp - 15 }],
      ]),
    };

    const entries = buildTurnRecapEntries({
      g,
      before: beforeWithHurt,
      crown: undefined,
      crownLabel: () => "",
      names: unitNames,
      pendingAlerts: new Map([[destroyer.id, "Blocked"]]),
    });

    expect(entries.some((e) => e.label === `Captured ${neutral.name}`)).toBe(
      true,
    );
    expect(entries.some((e) => e.label === "Destroyer repaired +15 HP")).toBe(
      true,
    );
    expect(entries.some((e) => e.label === "Destroyer · Blocked")).toBe(true);
  });
});
