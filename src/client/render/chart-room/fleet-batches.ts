import * as T from "three";

// A sculpt is a collection of closed parts. Cull only whole fittings below a
// pixel of projected area, never individual faces. Preserve long spars even
// when their width is subpixel. The bake, creases and livery remain shared.
function distanceGeometry(source: T.BufferGeometry, cutoff: number) {
  const sizes: number[] | undefined = source.userData.hullParts;
  if (!sizes) return source;
  const pos = source.getAttribute("position");
  const indices: number[] = [];
  const point = new T.Vector3();
  const box = new T.Box3();
  let start = 0;
  for (const size of sizes) {
    const end = start + size;
    box.makeEmpty();
    for (let i = start; i < end; i++)
      box.expandByPoint(point.fromBufferAttribute(pos, i));
    const { x, y, z } = box.getSize(point);
    if (
      Math.max(x, y, z) > 4 * cutoff ||
      Math.max(x * y, x * z, y * z) > cutoff * cutoff
    ) {
      for (let i = start; i < end; i++) indices.push(i);
    }
    start = end;
  }
  if (start !== pos.count || !indices.length || indices.length === pos.count)
    return source;
  const geometry = new T.BufferGeometry();
  for (const [name, attr] of Object.entries(source.attributes))
    geometry.setAttribute(name, attr);
  geometry.setIndex(indices);
  return geometry;
}

function batchFor(scene: T.Scene, source: T.Mesh) {
  const fine = source.geometry;
  const middle = distanceGeometry(fine, 0.016);
  const far = distanceGeometry(fine, 0.032);
  function create(capacity: number) {
    const batch = new T.InstancedMesh(fine, source.material, capacity);
    batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
    batch.castShadow = source.castShadow;
    batch.receiveShadow = source.receiveShadow;
    batch.frustumCulled = false; // Culled per vessel before batching.
    scene.add(batch);
    return batch;
  }
  let batch = create(8);
  let count = 0;
  return {
    add(matrix: T.Matrix4) {
      if (count === batch.instanceMatrix.count) {
        const previous = batch;
        batch = create(count * 2);
        batch.instanceMatrix.array.set(previous.instanceMatrix.array);
        scene.remove(previous);
        previous.dispose();
      }
      batch.setMatrixAt(count++, matrix);
    },
    upload(pixels: number) {
      batch.visible = count > 0;
      if (!count) return;
      batch.geometry = pixels <= 32 ? far : pixels <= 64 ? middle : fine;
      batch.count = count;
      batch.instanceMatrix.clearUpdateRanges();
      batch.instanceMatrix.addUpdateRange(0, count * 16);
      batch.instanceMatrix.needsUpdate = true;
      count = 0;
    },
  };
}

// Keep the original hierarchy for hit testing, combat, and loss clones.
// Only substitute instances during the two render passes. Fittings get their
// own world transforms so aiming, recoil and hatches articulate independently.
export function fleetBatches(scene: T.Scene, enamel: T.Material) {
  const groups = new Map<T.BufferGeometry, ReturnType<typeof batchFor>>();
  const hidden: T.Mesh[] = [];
  const projection = new T.Matrix4();
  const frustum = new T.Frustum();
  const sphere = new T.Sphere(new T.Vector3(), 2);
  function add(mesh: T.Mesh) {
    let group = groups.get(mesh.geometry);
    if (!group) {
      group = batchFor(scene, mesh);
      groups.set(mesh.geometry, group);
    }
    group.add(mesh.matrixWorld);
  }
  return {
    prepare(
      objects: Map<string, T.Mesh>,
      cam: T.OrthographicCamera,
      pixels: number,
      units: number,
    ) {
      if (units >= 20 && pixels <= 128) {
        frustum.setFromProjectionMatrix(
          projection.multiplyMatrices(
            cam.projectionMatrix,
            cam.matrixWorldInverse,
          ),
        );
        for (const [id, mesh] of objects) {
          if (id[0] !== "u" || !mesh.visible || mesh.material !== enamel)
            continue;
          sphere.center.copy(mesh.position);
          // Leave offscreen shadow casters to the standard scene frustum.
          if (!frustum.intersectsSphere(sphere)) continue;
          mesh.updateMatrixWorld();
          add(mesh);
          for (const child of mesh.children)
            if (child instanceof T.Mesh && child.visible) add(child);
          mesh.visible = false;
          hidden.push(mesh);
        }
      }
      for (const group of groups.values()) group.upload(pixels);
    },
    restore() {
      for (const mesh of hidden) mesh.visible = true;
      hidden.length = 0;
    },
  };
}
