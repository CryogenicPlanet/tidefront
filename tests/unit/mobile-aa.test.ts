import { expect, test } from "bun:test";
import * as T from "three";
import { samDisplay } from "../../src/client/render/chart-room/sam-fx";
import { launch, launchSurface, samPower, samRadius } from "../../src/game/air";
import { defaults } from "../../src/game/archipelago-map";
import {
  attackRange,
  canCapture,
  engage,
  queueSalvo,
  standGround,
  tick,
} from "../../src/game/isles";
import { canHit } from "../../src/game/matchups";
import { intel } from "../../src/game/missions";
import { match, world } from "../../src/multiplayer/duel";
import { LegalBook } from "../../src/multiplayer/admiral/orders";

function fixture() {
  const g = world(13, 37, "human", { ...defaults, trials: true });
  const aa = g.units.find((u) => !u.team && u.kind === "armor")!;
  const carrier = g.units.find((u) => u.team && u.kind === "carrier")!;
  const coast = g.grid.tiles.find(
    (p) =>
      p.land &&
      !g.grid.nearest(p.x + 1.7, p.z).land &&
      g.cities.every((c) => {
        const port = g.grid.tiles[c.tile];
        return Math.hypot(port.x - p.x, port.z - p.z) > 4;
      }),
  )!;
  aa.x = coast.x;
  aa.z = coast.z;
  carrier.x = aa.x + 1.7;
  carrier.z = aa.z;
  carrier.stance = "hold";
  g.units = [aa, carrier];
  intel(g);
  return { g, aa, carrier };
}

test("Mobile AA retains land capture but has no surface, ground or submarine fire", () => {
  const { g, aa, carrier } = fixture();
  expect(samRadius(aa)).toBe(6);
  expect(samPower(aa)).toBe(45);
  const moving = { ...aa, path: [0] };
  expect(samRadius(moving)).toBe(3);
  expect(samPower(moving)).toBe(24);
  expect(attackRange(g, aa)).toBe(0);
  expect(canCapture(aa)).toBeTrue();
  expect(standGround(g, aa)).toBeTrue();
  expect(canHit(aa, { ...aa, team: 1 })).toBeFalse();
  expect(canHit(aa, { ...carrier, kind: "submarine" })).toBeFalse();
  expect(canHit(aa, carrier)).toBeFalse();
  expect(engage(g, aa.id, carrier.id)).toBeFalse();
  expect(queueSalvo(g, aa, carrier)).toBeFalse();
  launchSurface(g, aa, carrier);
  expect(g.air.rounds).toHaveLength(0);
  for (let i = 0; i < 120; i++) {
    tick(g, 0.05, "turn");
    expect(g.shots.some((s) => s.from === aa.id)).toBeFalse();
  }
  expect(carrier.hp).toBe(carrier.max);
});

test("duel and Admiral reject AA attack and salvo commands but allow holding the port", () => {
  const { g } = fixture();
  const m = match(g);
  const view = m.view(0);
  const id = view.units.find((u) => u.own && u.kind === "armor")!.id;
  const target = view.units.find((u) => !u.own && u.kind === "carrier")!.id;
  const book = new LegalBook(view, true);
  for (const kind of ["attack", "salvo"] as const) {
    const cmd = { kind, id, target };
    expect(book.add(cmd)).toBeFalse();
    expect(m.submitPlan(0, 0, [cmd])._tag).toBe("Rejected");
  }
  expect(m.submitPlan(0, 0, [{ kind: "stand", id }])._tag).toBe("Waiting");
});

test("an actual strike triggers laser damage and exactly one beam cue across frames", () => {
  const { g, aa, carrier } = fixture();
  carrier.stance = "auto";
  g.air.fighters = g.air.fighters.filter(
    (f) => f.home === carrier.id && f.model === "multirole",
  );
  expect(g.air.fighters.length).toBeGreaterThan(0);
  launch(g, carrier, aa);
  for (let i = 0; i < 65; i++) tick(g, 0.05, "turn");
  expect(g.samEffects?.[0]?.source).toBe(aa.id);
  expect(g.air.fighters[0].hp).toBe(55);
  const cues: string[] = [];
  const vehicles = new Map([["u" + aa.id, new T.Mesh()]]);
  const envelopes: { readonly fade: number }[] = [];
  const display = samDisplay(new T.Scene(), g, (cue, _x, _z, beam) => {
    cues.push(cue);
    if (beam) envelopes.push(beam);
  });
  display.draw(vehicles, new Map(), 1 / 60, 20, false);
  display.draw(vehicles, new Map(), 1 / 60, 20, false);
  expect(cues).toEqual(["aa-laser"]);
  expect(envelopes[0].fade).toBe(1);
  g.time = g.samEffects![0].time + 0.775;
  display.draw(vehicles, new Map(), 1 / 60, 20, false);
  expect(envelopes[0].fade).toBeCloseTo(0.5);
  g.samEffects = [];
  display.draw(vehicles, new Map(), 1 / 60, 20, false);
  expect(envelopes[0].fade).toBe(0);
  display.dispose();
});

test("lethal AA beams retain the last visible pose and expire during planning", () => {
  const { g, aa } = fixture();
  const scene = new T.Scene();
  const cues: string[] = [];
  const vehicles = new Map([["u" + aa.id, new T.Mesh()]]);
  const display = samDisplay(scene, g, (cue) => cues.push(cue));
  const plane = new T.Object3D();
  plane.position.set(2, 3, 4);
  const aircraft = new Map([[11, plane]]);
  const draw = (planning = false) =>
    display.draw(vehicles, aircraft, 0.1, 18, planning);
  g.time = 12;
  draw();
  aircraft.clear();
  g.samEffects = [
    {
      from: { x: aa.x, z: aa.z },
      to: { x: 0, z: 0 },
      time: g.time,
      plane: 11,
      source: aa.id,
    },
  ];
  draw();
  const beam = scene.children[0] as T.Group;
  expect(beam.visible).toBeTrue();
  expect(beam.children[5].position.toArray()).toEqual([2, 3, 4]);
  expect(beam.children[0].scale.x * 18).toBeGreaterThanOrEqual(0.7);
  expect(beam.children[0].renderOrder).toBeGreaterThan(100);
  g.time = 10;
  for (let i = 0; i < 10; i++) draw(true);
  expect(beam.visible).toBeFalse();
  g.time = 12;
  draw();
  expect(beam.visible).toBeFalse();
  expect(cues).toEqual(["aa-laser"]);
  display.dispose();
});

import {seatState} from "../../src/multiplayer/seat-state";
test("a visibility-filtered replay can show a beam before the firing model appears",()=>{
 const {g}=fixture();
 const state=seatState(match(g).view(0));
 const cues:string[]=[];
 const scene=new T.Scene();
 const display=samDisplay(scene,state,cue=>cues.push(cue));
 state.samEffects=[{source:999,from:{x:0,z:0},to:{x:2,z:3},time:state.time}];
 display.draw(new Map(),new Map(),1/60,25,false);
 expect(cues).toEqual(["aa-laser"]);
 expect(scene.children[0].visible).toBeTrue();
 display.dispose();
});
