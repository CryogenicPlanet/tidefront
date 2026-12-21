import { expect, test } from "bun:test";
import { Mesh, Raycaster, Vector3 } from "three";
import { finishedHull } from "../../src/client/render/chart-room/finish";
import { rig } from "../../src/client/render/chart-room/rig";
import { trialLight } from "../../src/client/render/chart-room/trial-light";
import type {
  Variant,
  VesselKind,
} from "../../src/client/render/chart-room/vessels";
const variants: Record<Variant, VesselKind> = {
  frigate: "destroyer",
  battleship: "cruiser",
  landing: "carrier",
  supply: "transport",
  interceptor: "fighter",
  bomber: "fighter",
};
for (const variant of Object.keys(variants) as Variant[])
  test(
    variant + " has a complete lighting bake and finite geometry on both teams",
    () => {
      for (const team of [0, 1] as const) {
        const kind = variants[variant];
        const geometry = finishedHull(kind, team, variant);
        const vertices = geometry.getAttribute("position").count;
        expect(vertices).toBe(atob(trialLight[variant]).length * 2);
        for (const attr of Object.values(geometry.attributes))
          expect(Array.from(attr.array).every(Number.isFinite)).toBeTrue();
        const model = rig(new Mesh(geometry), kind);
        expect(model.children.map((c) => c.name)).toEqual(
          variant === "frigate"
            ? ["guard"]
            : variant === "battleship"
              ? ["lance", "guard"]
              : [],
        );
        let total = 0;
        model.traverse((c) => {
          if (c instanceof Mesh) {
            const n = c.geometry.getAttribute("position").count;
            expect(n).toBeGreaterThan(0);
            total += n;
          }
        });
        expect(total).toBe(vertices);
      }
    },
  );

test("frigate aft cabin stays below the visible roof", () => {
  const ray = new Raycaster(new Vector3(0.012, 1, -0.185), new Vector3(0, -1, 0));
  for (const team of [0, 1] as const) {
    const hull = finishedHull("destroyer", team, "frigate");
    const [roof, cabin] = ray.intersectObject(new Mesh(hull));
    expect(roof!.point.y - cabin!.point.y).toBeGreaterThan(0.003);
    hull.dispose();
  }
});
