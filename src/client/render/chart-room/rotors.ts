import * as T from "three";
import { markCreases } from "./ink";
import { SculptKit } from "./palette";
import { finishedHull } from "./finish";

export function patrolAircraft(team: 0 | 1, material: T.Material) {
  const plane = new T.Mesh(finishedHull("awacs", team), material);
  const kit = new SculptKit();
  const ring = new T.CylinderGeometry(1, 1, 1, 32);
  const hub = new T.SphereGeometry(1, 32, 12);
  kit.add(ring, "#161e27", 0, -0.009, 0, 0.211, 0.019, 0.211);
  kit.add(ring, "#98a6ae", 0, 0.003, 0, 0.212, 0.005, 0.212);
  kit.add(hub, "#27303b", 0, 0.004, 0, 0.211, 0.024, 0.211);
  kit.add(ring, "#677585", 0, 0.027, 0, 0.016, 0.006, 0.016);
  const dish = new T.Mesh(kit.buildGeometry(), material);
  markCreases(plane.geometry, team, "awacs");
  markCreases(dish.geometry, team, "awacs");
  dish.geometry.getAttribute("livery").array.fill(team ? -9 : 9);
  dish.name = "dish";
  dish.position.set(0, 0.24, -0.165);
  plane.add(dish);
  plane.castShadow = plane.receiveShadow = true;
  dish.castShadow = dish.receiveShadow = true;
  return plane;
}
