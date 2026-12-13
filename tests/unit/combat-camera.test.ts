import { expect, test } from "bun:test";
import { combatCamera } from "../../src/client/combat-camera";
import { create } from "../../src/game/isles";
import { match, world } from "../../src/multiplayer/duel";
import { seatState } from "../../src/multiplayer/seat-state";

function scene(g = create("classic", 13)) {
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
      return { x: 500 + 40 * (x - view.x), y: 270 + 32 * (z - view.z) };
    },
    pan(dx: number, dy: number) {
      view.x -= dx / 40;
      view.z -= dy / 32;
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
  for (const x of [17, 18, 19, 18]) director.hit(x, 0);
  expect(advance(1)).toBe(1);
  expect(view.x).toBeGreaterThan(0);
  expect(view.x).toBeLessThan(1);
  expect(advance(31)).toBeCloseTo(0.3);
  expect(view.x).toBeCloseTo(18, 0);
  director.hit(-24, 3, true);
  director.hit(-24, 3, true);
  advance(13);
  expect(view.x).toBeCloseTo(18, 0);
  // The first shot has finished. Strong action elsewhere can now take over.
  director.hit(-24, 3, true);
  expect(advance(50)).toBe(1);
  expect(view.x).toBeCloseTo(-24, 0);
});

test("manual control cancels both effects until orders reopen", () => {
  const { director, settings, view, advance } = scene();
  director.hit(4, 0, true);
  expect(advance(15)).toBeCloseTo(0.3);
  director.interrupt();
  const x = view.x;
  director.hit(-12, 1, true);
  expect(advance(90)).toBe(1);
  expect(view.x).toBe(x);
  settings.active = false;
  advance(1);
  settings.active = true;
  director.hit(-12, 1, true);
  advance(36);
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
  expect(advance(40)).toBe(1);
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
  expect(advance(35)).toBeCloseTo(0.3);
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
