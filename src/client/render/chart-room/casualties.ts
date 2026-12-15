import { unitPresentation } from "../unit-presentation";
import { lossCue } from "../../unit-audio";
import type { PlaySound } from "../../game-audio";
import * as T from "three";
import type { Fighter } from "../../../game/air";
import type { Unit } from "../../../game/isles";
import type { createCrashes } from "./crash";
import type { createSinkings } from "./sinking";

type Airframe = Pick<Fighter, "id" | "model"> & { hp?: number };
type Track = {
  position: T.Vector3;
  velocity: T.Vector3;
  owner: Unit | Airframe;
  land: boolean;
  airborne: boolean;
};

// Retain the last *displayed* pose and the live health reference across ticks.
// Leaving vision, switching meshes and returning to a hangar aren't casualties.
export function casualties(
  crashes: Pick<ReturnType<typeof createCrashes>, "start">,
  sinkings: Pick<ReturnType<typeof createSinkings>, "start">,
  play?: PlaySound,
) {
  const tracks = new WeakMap<T.Mesh, Track>();
  return {
    sample(
      mesh: T.Mesh,
      owner: Unit | Airframe,
      dt: number,
      land: boolean,
      airborne = false,
    ) {
      const last = tracks.get(mesh);
      if (!last) {
        tracks.set(mesh, {
          owner,
          position: mesh.position.clone(),
          velocity: new T.Vector3(),
          land,
          airborne,
        });
        return;
      }
      if (dt > 0)
        last.velocity.subVectors(mesh.position, last.position).divideScalar(dt);
      last.position.copy(mesh.position);
      last.owner = owner;
      last.land = land;
      last.airborne = airborne;
    },
    remove(mesh: T.Mesh) {
      const last = tracks.get(mesh);
      tracks.delete(mesh);
      if (
        !last ||
        (last.owner.hp ?? 1) > 0 ||
        !mesh.visible ||
        mesh.scale.x <= 0
      )
        return;
      const { owner, velocity } = last;
      if ("model" in owner) {
        if (last.airborne)
          crashes.start(mesh, unitPresentation[owner.model].loss, velocity);
        if (last.airborne)
          play?.(
            lossCue(owner.model, last.land),
            last.position.x,
            last.position.z,
          );
      } else {
        sinkings.start(
          mesh,
          unitPresentation[owner.kind].loss,
          velocity,
          owner.submerged,
          last.land,
        );
        play?.(
          lossCue(owner.kind, last.land),
          last.position.x,
          last.position.z,
        );
      }
    },
  };
}
