import { defaults } from "../../src/game/archipelago-map";
import { launch } from "../../src/game/air";
import { expect, test } from "bun:test";
import { combatCamera } from "../../src/client/combat-camera";
import { create } from "../../src/game/isles";
import { match, world } from "../../src/multiplayer/duel";
import { seatState } from "../../src/multiplayer/seat-state";

function scene(g = create("domination", 13)) {
  const director = combatCamera();
  const settings = {
    active: true,
    follow: true,
    slowMotion: true,
    dt: 1 / 60,
    width: 1000,
    height: 600,
  };
  const view = {
    scale: 40,
    x: 0,
    z: 0,
    project(x: number, z: number) {
      return {
        x: 500 + view.scale * (x - view.x),
        y: 270 + view.scale * 0.8 * (z - view.z),
      };
    },
    battleZoom(factor: number) {
      view.scale *= factor;
    },
    pan(dx: number, dy: number) {
      view.x -= dx / view.scale;
      view.z -= dy / (view.scale * 0.8);
    },
  };
  function advance(frames: number) {
    let speed = 1;
    for (let i = 0; i < frames; i++) speed = director.update(g, view, settings);
    return speed;
  }
  return { director, settings, view, advance };
}

test("follows the largest visible engagement without averaging distant fights", () => {
  const { director, view, advance } = scene();
  director.hit(-24, 3, true);
  expect(advance(6)).toBe(1);
  expect(view.x).toBe(0);
  for (const x of [17, 18, 19, 18]) director.hit(x, 0);
  expect(advance(39)).toBeCloseTo(0.3);
  expect(view.x).toBeGreaterThan(0);
  expect(view.x).toBeLessThan(18);
  advance(90);
  expect(view.x).toBeCloseTo(18);
  expect(view.scale).toBeCloseTo(600 / 17);
  const held = { ...view };
  for (let i = 0; i < 10; i++) director.hit(-24, 3, true);
  expect(advance(15)).toBe(1);
  advance(120);
  director.hit(21, 3, true);
  expect(advance(15)).toBeCloseTo(0.3);
  expect(view).toEqual(held);
});

test("a close-up and the full map ease toward battle framing, medium views stay steady", () => {
  for (const scale of [12, 32, 150]) {
    const { director, view, advance } = scene();
    view.scale = scale;
    director.hit(18, 0, true);
    for (let i = 0; i < 75; i++) {
      const before = { ...view };
      advance(1);
      if (scale === 12) expect(view.scale).toBeGreaterThanOrEqual(before.scale);
      else expect(view.scale).toBeLessThanOrEqual(before.scale);
      expect(view.x).toBeGreaterThanOrEqual(before.x);
    }
    expect(view.x).toBeCloseTo(18);
    expect(view.scale).toBeCloseTo(scale === 32 ? 32 : 600 / 17);
  }
});

test("manual control cancels both effects until orders reopen", () => {
  const { director, settings, view, advance } = scene();
  director.hit(4, 0, true);
  expect(advance(22)).toBeCloseTo(0.3);
  director.interrupt();
  const x = view.x;
  director.hit(-12, 1, true);
  expect(advance(90)).toBe(1);
  expect(view.x).toBe(x);
  settings.active = false;
  advance(1);
  settings.active = true;
  director.hit(-12, 1, true);
  advance(66);
  expect(view.x).toBeCloseTo(-12, 0);
});

test("normal speed, independent slow motion and idle planning keep their settings", () => {
  const { director, settings, view, advance } = scene();
  settings.active = false;
  director.hit(20, 1, true);
  expect(advance(12)).toBe(1);
  settings.active = true;
  expect(advance(30)).toBe(1);
  expect(view.x).toBe(0);
  settings.follow = false;
  director.hit(30, 0, true);
  director.hit(30, 0, true);
  expect(advance(8)).toBe(1);
  director.hit(4, 0, true);
  expect(advance(16)).toBeCloseTo(0.3);
  expect(view.x).toBe(0);
  expect(advance(55)).toBe(1);
  settings.follow = true;
  settings.slowMotion = false;
  director.hit(12, 0, true);
  expect(advance(64)).toBe(1);
  expect(view.x).toBeCloseTo(12, 0);
});

test("a filtered remote warning can only draw attention to its friendly destination", () => {
  const g = seatState(match(world(234, 51)).view(0));
  g.remote!.projectiles = [
    {
      id: 1,
      kind: "torpedo",
      x: -29,
      y: 0,
      z: 9,
      warningOnly: true,
      warning: [12, 0],
    },
  ];
  const { view, advance } = scene(g);
  expect(advance(36)).toBeCloseTo(0.3);
  advance(28);
  expect(view.x).toBeCloseTo(12, 0);
  expect(view.z).toBe(0);
});

test("no solo camera response to hidden shell fire", () => {
  const g = world(234, 51);
  const attacker = g.units.find((u) => u.team === 1)!;
  const target = g.units.find((u) => u.team === 0)!;
  g.air.rounds.push({
    team: 1,
    from: attacker.id,
    to: target.id,
    source: attacker.kind,
    arrival: g.time + 0.2,
    close: false,
    torpedo: null,
    missile: null,
  });
  const { view, advance } = scene(g);
  expect(advance(45)).toBe(1);
  expect(view.x).toBe(0);
  expect(view.z).toBe(0);
});

test("the tracking response is consistent at 30, 60 and 120Hz", () => {
  const results = [30, 60, 120].map((fps) => {
    const { director, settings, view, advance } = scene();
    settings.dt = 1 / fps;
    director.hit(17, 3, true);
    advance(fps / 2);
    return view.x;
  });
  expect(Math.max(...results) - Math.min(...results)).toBeLessThan(0.1);
});

test("a friendly flight frames a visible destination before release without slowing the approach", () => {
  const g = create("domination", 13);
  const ship = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const enemy = g.units.find((u) => u.team && u.kind === "destroyer")!;
  enemy.x = ship.x + 5;
  enemy.z = ship.z;
  launch(g, ship, enemy);
  const { view, advance } = scene(g);
  expect(advance(36)).toBe(1);
  expect(advance(30)).toBe(1);
  expect(view.x).toBeCloseTo(enemy.x);
  expect(view.z).toBeCloseTo(enemy.z);
});

test("Crown Island in Fjords keeps the last simulation tick in frame", () => {
  const g = create("domination", 13, {
    ...defaults,
    seed: 13,
    layout: "fjords",
    format: "crown",
    trials: true,
  });
  for (const frames of [0, 6, 20]) {
    const { director, view, advance, settings } = scene(g);
    advance(25);
    director.hit(30, 4, true);
    advance(frames);
    settings.active = false;
    expect(advance(60)).toBe(1);
    expect(view.x).toBeCloseTo(30);
    expect(view.z).toBeCloseTo(4);
    expect(g.time).toBe(0);
  }
});

test("orders and a new turn take priority over a late camera move", () => {
  const { director, view, advance, settings } = scene();
  advance(20);
  director.hit(22, 0, true);
  settings.active = false;
  advance(6);
  expect(director.finishing).toBeTrue();
  director.interrupt();
  const x = view.x;
  advance(1);
  expect(view.x).toBe(x);
  settings.active = true;
  director.hit(-20, 0, true);
  advance(65);
  expect(view.x).toBeCloseTo(-20);
});

test("Crown capture uses only public progress and never slows playback", () => {
  const g = create("domination", 13, {
    ...defaults,
    seed: 13,
    layout: "fjords",
    format: "crown",
    trials: true,
  });
  const crown = g.op!.contest!.objectives[0];
  const tile = g.grid.tiles[crown.tile];
  const { view, advance } = scene(g);
  view.x = -35;
  crown.progress = 0.42;
  expect(advance(120)).toBe(1);
  expect(view.x).toBe(-35);
  crown.team = 0;
  expect(advance(90)).toBe(1);
  expect(view.x).toBeCloseTo(tile.x);
  expect(view.z).toBeCloseTo(tile.z);
});

test("Follow centers a visible standoff even inside the viewport with zero capture progress", () => {
  const g = create("domination", 13, {
    ...defaults,
    layout: "fjords",
    format: "crown",
    trials: true,
  });
  const c = g.op!.contest!.objectives[0];
  c.team = 0;
  const at = g.grid.tiles[c.tile];
  const ships = [0, 1].map((team) =>
    g.units.find((u) => u.kind === "destroyer" && u.team === team)!,
  );
  g.units = ships;
  ships.forEach((u, i) => {
    u.x = at.x + (i ? 1 : -1);
    u.z = at.z;
  });
  const { view, advance, settings } = scene(g);
  settings.slowMotion = false;
  view.x = at.x - 8;
  expect(c.progress).toBe(0);
  advance(65);
  expect(view.x).toBeCloseTo(at.x);
  expect(view.z).toBeCloseTo(at.z);
});

test("an empty Crown doesn't steal the camera and a real hit supersedes movement", () => {
  const g = create("domination", 13, {
    ...defaults,
    layout: "fjords",
    format: "crown",
  });
  const c = g.op!.contest!.objectives[0];
  c.team = 0;
  c.crownVacant = 10;
  c.progress = 0.5;
  const { view, advance, director, settings } = scene(g);
  settings.slowMotion = false;
  view.x = 20;
  advance(70);
  expect(view.x).toBe(20);
  const ship = g.units[0];
  ship.path = [g.cities[0].tile];
  ship.remaining = 1;
  advance(65);
  expect(view.x).toBeCloseTo(g.grid.tiles[ship.path[0]].x);
  director.hit(15, 4, true);
  advance(65);
  expect(view.x).toBeCloseTo(15);
  expect(view.z).toBeCloseTo(4);
});
