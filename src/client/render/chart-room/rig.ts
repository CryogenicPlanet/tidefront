import * as T from "three";
import { angleDelta, smooth } from "../../../game/motion";

// Split only after the bake, so the moving details retain the hull's shading.
// The template is cloned per unit. Articulation never mutates shared geometry.
export function rig(mesh: T.Mesh, kind: string) {
  const g = mesh.geometry,
    part = g.userData.articulation;
  if (!part) return mesh;
  const { watchStart, watchEnd } = part;
  function remove(start: number, end: number) {
    const detail = new T.BufferGeometry();
    for (const [name, attribute] of Object.entries(g.attributes)) {
      const { array, itemSize } = attribute;
      const a = start * itemSize,
        b = end * itemSize;
      detail.setAttribute(
        name,
        new T.BufferAttribute(array.slice(a, b), itemSize),
      );
      const rest = new Float32Array(array.length - (b - a));
      rest.set(array.subarray(0, a));
      rest.set(array.subarray(b), a);
      g.setAttribute(name, new T.BufferAttribute(rest, itemSize));
    }
    const child = new T.Mesh(detail, mesh.material);
    child.castShadow = child.receiveShadow = true;
    return child;
  }
  if (kind === "armor") {
    const optics = remove(part.start, part.end);
    optics.name = "optics";
    optics.position.set(0, 0.58, -0.11);
    optics.geometry.translate(0, -0.58, 0.11);
    mesh.add(optics);
    return mesh;
  }
  const hatch = kind === "cruiser";
  // Extract from the end backwards to keep the original vertex offsets valid.
  const starboard = part.doorEnd ? remove(part.doorMiddle, part.doorEnd) : undefined;
  const port = part.doorEnd ? remove(part.doorStart, part.doorMiddle) : undefined;
  const guard = remove(watchStart, watchEnd);
  guard.name = "guard";
  guard.castShadow = false;
  guard.position.set(0, hatch ? 0.216 : 0.152, hatch ? 0.5655 : -0.79785);
  if(part.bow)guard.position.set(0,.13,.38*.985*.88);
  if(part.rail)guard.position.set(0,.222,-.7605);
  guard.geometry.translate(0, -guard.position.y, -guard.position.z);
  if(part.bow){mesh.add(guard);return mesh;}
  const child = remove(part.start, part.end);
  child.name = hatch ? "hatch" : "mount";
  if(part.rail){

    child.name="lance";
    child.position.set(0,.221,.2925);
  } else if (hatch) child.position.set(0, 0.158, 0.383);
  else child.position.set(0, 0.145, 0.3349);
  child.geometry.translate(
    -child.position.x,
    -child.position.y,
    -child.position.z,
  );
  mesh.add(child, guard);
  if (port && starboard) {
    port.name = "hangarPort";
    starboard.name = "hangarStarboard";
    mesh.add(port, starboard);
  }
  return mesh;
}
export function animateRig(
  mesh: T.Mesh,
  yaw: number,
  time: number,
  aim?: { x: number; z: number; until: number },
  launch?: number,
) {
  const child = mesh.children[0];
  if (!child) return;
  if (child.name === "optics" && aim) {
    const t = time - aim.until + 1.2;
    const dx = aim.x - mesh.position.x;
    const dz = aim.z - mesh.position.z;
    child.rotation.y =
      angleDelta(yaw, Math.atan2(dx, dz)) *
      smooth(t / 0.155) *
      (1 - smooth((t - 0.72) / 0.48));
  } else if (child.name === "hatch") {
    const t = launch === undefined ? 2 : time - launch;
    child.rotation.x =
      -1.91 * smooth(t / 0.208) * (1 - smooth((t - 0.55) / 0.37));
  } else if (child.name === "mount" && aim) {
    const t = time - aim.until + 1.2;
    const dx = aim.x - mesh.position.x - 0.3349 * Math.sin(yaw);
    const dz = aim.z - mesh.position.z - 0.3349 * Math.cos(yaw);
    child.rotation.y =
      angleDelta(yaw, Math.atan2(dx, dz)) *
      smooth(t / 0.155) *
      (1 - smooth((t - 0.72) / 0.48));
    child.position.z =
      0.3349 - 0.02 * Math.sin(Math.PI * smooth((t - 0.155) / 0.188));
  }
}
