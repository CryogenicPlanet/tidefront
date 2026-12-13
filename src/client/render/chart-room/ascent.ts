import * as T from "three";

// One vertex-coloured batch for all visible cruiser launches. The origin
// is the exhaust, with local Y following the replay's flight tangent.
export function ascentArt(scene: T.Scene) {
  const vertices: number[] = [],
    colors: number[] = [];
  function panel(shape: T.BufferGeometry, color: number) {
    const p = shape.getAttribute("position"),
      c = new T.Color(color);
    for (let i = 0; i < (shape.index?.count ?? p.count); i++) {
      const j = shape.index?.getX(i) ?? i;
      vertices.push(p.getX(j), p.getY(j), p.getZ(j));
      colors.push(c.r, c.g, c.b);
    }
    shape.dispose();
  }
  const dark = 0x182431,
    paint = 0x60838b;
  const bands = [
    [0, 0.023, 0xffb559],
    [0.009, 0.026, dark],
    [0.018, 0.027, paint],
    [0.064, 0.027, dark],
    [0.069, 0.027, paint],
    [0.236, 0.027, dark],
    [0.24, 0.027, paint],
    [0.316, 0.027, 0xf1b642],
    [0.33, 0.027, paint],
    [0.35, 0.026, paint],
    [0.368, 0.022, paint],
    [0.379, 0.015, paint],
    [0.384, 0, dark],
  ];
  for (let i = 1; i < bands.length; i++) {
    const [y, r, color] = bands[i - 1],
      [top, r2] = bands[i];
    panel(
      new T.CylinderGeometry(r2, r, top - y, 16, 1, true).translate(
        0,
        (y + top) / 2,
        0,
      ),
      color,
    );
  }
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    for (const [y, h, w] of [
      [0.028, 0.054, 0.053],
      [0.172, 0.081, 0.076],
    ]) {
      const fin = new T.Shape();
      fin.moveTo(0.022, y);
      fin.lineTo(w, y - 0.012);
      fin.lineTo(w, y + 0.009);
      fin.lineTo(0.022, y + h);
      panel(new T.ShapeGeometry(fin).rotateY(a), dark);
    }
    panel(
      new T.BoxGeometry(0.004, 0.145, 0.008)
        .translate(0.027, 0.151, 0)
        .rotateY(a),
      0x344854,
    );
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new T.InstancedMesh(
    geometry,
    new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }),
    64,
  );
  // Reveal a constant-size silhouette above the deck. Scaling along the
  // flight axis made the paint stretch before the tail cleared the hatch.
  const hidden = new T.InstancedBufferAttribute(new Float32Array(64),1);
  geometry.setAttribute("hiddenLength",hidden);
  mesh.material.onBeforeCompile = shader => {
    shader.vertexShader = "attribute float hiddenLength; varying float aboveDeck;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n aboveDeck = position.y - hiddenLength; transformed.y = aboveDeck;");
    shader.fragmentShader = "varying float aboveDeck;\n" +
      shader.fragmentShader.replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\n if(aboveDeck < 0.) discard;");
  };
  mesh.name = "cruiser-flight";
  mesh.count = 0;
  mesh.layers.set(1);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const pose = new T.Object3D(),
    up = new T.Vector3(0, 1, 0);
  return {
    reset() {
      mesh.count = 0;
    },
    draw(p: T.Vector3, d: T.Vector3, emerge: number) {
      if (mesh.count >= mesh.instanceMatrix.count) return;
      pose.position.copy(p);
      pose.quaternion.setFromUnitVectors(up, d);
      pose.scale.setScalar(.64);
      hidden.setX(mesh.count, .384 * (1-emerge));
      hidden.needsUpdate=true;
      pose.updateMatrix();
      mesh.setMatrixAt(mesh.count++, pose.matrix);
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
