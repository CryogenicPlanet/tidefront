import { expect, test } from "bun:test";
import { Mesh } from "three";
import { casualties } from "../../src/client/render/chart-room/casualties";
import { spawn } from "../../src/game/isles";
import { world } from "../../src/multiplayer/duel";
import type { Fighter } from "../../src/game/air";
import {
  unitSpecs,
  surfaceUnits,
  type SurfaceKind,
  type PlayableKind,
} from "../../src/game/unit-spec";
import { nearbyEngines } from "../../src/client/engine-audio";
import { gunCue, lossCue, unitAudio } from "../../src/client/unit-audio";

test("every playable kind drives the live engine mixer and ships its audio assets", async () => {
  const cues = new Set<string>();
  expect(Object.keys(unitAudio).sort()).toEqual(Object.keys(unitSpecs).sort());
  for (const kind of Object.keys(unitSpecs) as PlayableKind[]) {
    const profile = unitAudio[kind];
    const [engine, rate] = profile.engine;
    const voices = nearbyEngines(
      {
        project: (x, z) => ({ x, y: z }),
        scale: 100,
        forEachEngine: (visit) => visit(kind, 250, 0, 150),
      },
      500,
      300,
    );
    expect(voices).toMatchObject([{ engine, rate }]);
    expect(rate).toBeGreaterThan(0);
    expect(lossCue(kind, kind === "armor")).toBe(profile.loss);
    cues.add(engine);
    cues.add(profile.loss);
    if ("launch" in profile) cues.add(profile.launch);
    if ("supportOnly" in profile.action) {
      expect(["supply", "awacs"]).toContain(kind);
    } else {
      for (const cue of Object.values(profile.action)) cues.add(cue);
    }
  }
  for (const cue of cues) {
    const asset = Bun.file(
      new URL("../../social/assets/sfx/" + cue + ".mp3", import.meta.url),
    );
    expect(await asset.exists(), cue).toBeTrue();
    expect(asset.size, cue).toBeGreaterThan(1024);
    const head = await asset.slice(0, 3).bytes();
    expect(
      (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) ||
        new TextDecoder().decode(head) === "ID3",
      cue,
    ).toBeTrue();
  }
});

test("unit sounds distinguish embarked AA, drone release and secondary fire", () => {
  expect(lossCue("armor", true)).toBe("heavy");
  expect(lossCue("armor", false)).toBe("sink");
  expect(unitAudio.armor.action.attack).toBe("aa-laser");
  expect(unitAudio.drone.action.attack).not.toBe(unitAudio.drone.action.entry);
  expect(gunCue("battleship")).toBe("gun");
  expect(gunCue(undefined)).toBe("gun");
});

test("visible hull and aircraft losses dispatch one sound per casualty", () => {
  const played: string[] = [];
  const tracker = casualties({ start: () => {} }, { start: () => {} }, (cue) =>
    played.push(cue),
  );
  const state = world(178, 37);
  for (const kind of Object.keys(unitSpecs) as PlayableKind[]) {
    if (kind === "drone") continue; // Detached drones use the ornithopter renderer.
    const mesh = new Mesh();
    if (kind in surfaceUnits) spawn(state, 0, kind as SurfaceKind, 0);
    const owner =
      kind in surfaceUnits
        ? state.units.at(-1)!
        : { id: 1, model: kind as Fighter["model"], hp: 100 };
    tracker.sample(mesh, owner, 0.05, kind === "armor", "model" in owner);
    owner.hp = 0;
    tracker.remove(mesh);
    tracker.remove(mesh);
    expect(played.splice(0), kind).toEqual([unitAudio[kind].loss]);
  }
});
