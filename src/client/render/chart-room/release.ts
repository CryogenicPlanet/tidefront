import * as T from "three";

// Paint hard bands directly into one batched silhouette. The long axis
// follows the world-space curve, independently of camera angle or bank.
function paintedShape(heavy: boolean) {
  const ink = 0x141a21,
    teal = 0x426267,
    cream = 0xeee1ad,
    orange = 0xe88546,
    metal = 0x27353b;
  const points: number[] = [],
    colors: number[] = [];
  const point = (y: number, r: number, a: number, color: number) => {
    points.push(Math.cos(a) * r, y, Math.sin(a) * r);
    const c = new T.Color(color);
    colors.push(c.r, c.g, c.b);
  };
  // Each band shares the same angular coordinates so the side paint
  // continues over the curved shoulder without texture seams.
  const rings = !heavy ? [
    [-142,0,orange],[-141,10,ink],[-136,11,metal],[-121,11,cream],
    [-86,11,ink],[-84,11,cream],[-32,11,0xb64326],[-26,11,cream],
    [20,11,ink],[22,11,cream],[38,11,orange],[43,11,metal],
    [68,11,ink],[70,11,teal],[96,11,metal],[110,10,0xb64326],
    [114,9,ink],[129,7,metal],[142,0,ink],
  ] : [
    [-130, 0, ink],
    [-128, 18, metal],
    [-124, 21, teal],
    [-105, 22, ink],
    [-104, 22, cream],
    [-100, 22, ink],
    [-99, 22, teal],
    [-81, 23, ink],
    [-80, 23, teal],
    [-64, 27, ink],
    [-63, 28, metal],
    [-58, 29, ink],
    [-57, 29, teal],
    [-48, 30, ink],
    [-47, 30, cream],
    [18, 30, ink],
    [18.65, 30, cream],
    [27, 30, ink],
    [27.6, 30, orange],
    [38, 30, ink],
    [38.6, 30, cream],
    [57, 30, ink],
    [57.6, 30, teal],
    [78, 29, teal],
    [96, 25, teal],
    [107, 20, ink],
    [109, 19, metal],
    [112, 17, ink],
    [119, 14, ink],
    [123, 9, metal],
    [124, 4, ink],
    [124, 0, ink],
  ];
  function patch(
    y: number,
    h: number,
    r: number,
    s: number,
    a: number,
    b: number,
    color: number,
  ) {
    point(y, r, a, color);
    point(h, s, a, color);
    point(y, r, b, color);
    point(y, r, b, color);
    point(h, s, a, color);
    point(h, s, b, color);
  }
  for (let i = 0; i < 32; i++) {
    const a = (i * Math.PI) / 16,
      b = a + Math.PI / 16;
    for (let j = 1; j < rings.length; j++) {
      const [y, r, paint] = rings[j - 1],
        [h, s] = rings[j];
      const side = i % 16;
      const color = paint === cream && (side < 8 || side > 14) ? teal : paint;
      patch(y / 1000, h / 1000, r / 1000, s / 1000, a, b, color);
    }
    if (!heavy) {
      if (i % 8 === 0) {
        for (const [y,length,height] of [[-.134,.065,.037],[.06,.035,.025]]) {
          const blade = (angle:number, color:number, inset:number) => {
            const root=.01, tip=height-inset;
            for(const [v,r] of [[y,root],[y-.006+inset,tip],[y+length*.36,tip],
              [y,root],[y+length*.36,tip],[y+length,root]]) point(v,r,angle,color);
          };
          blade(a,ink,0);
          blade(a+.012,teal,.003);
        }
        patch(-.069,.019,.0112,.0112,a,a+.09,metal);
      }
      continue;
    }
    if (i % 8 === 2) {
      for (const [y, r] of [
        [-0.012, 0.029],
        [0.051, 0.038],
        [0.085, 0.036],
        [0.085, 0.036],
        [0.098, 0.024],
        [-0.012, 0.029],
      ])
        point(y, r, a, ink);
      for (const x of [-0.05, -0.042, 0.051, 0.056])
        patch(x, x + 0.002, 0.0304, 0.0304, a + 0.19, a + 0.27, metal);
      patch(-0.037, 0.07, 0.0306, 0.0306, a - 0.035, a + 0.035, metal);
    }
    if (i % 8 === 0) {
      for (const [y, r] of [
        [-0.119, 0.019],
        [-0.141, 0.048],
        [-0.116, 0.048],
        [-0.116, 0.048],
        [-0.068, 0.021],
        [-0.119, 0.019],
      ])
        point(y, r, a, ink);
      for (const [y, r] of [
        [-0.117, 0.023],
        [-0.136, 0.046],
        [-0.116, 0.046],
        [-0.116, 0.046],
        [-0.077, 0.023],
        [-0.117, 0.023],
      ])
        point(y, r, a + 0.006, teal);
      patch(-0.021, 0.091, 0.0303, 0.028, a - 0.056, a + 0.056, ink);
      patch(-0.015, 0.073, 0.0304, 0.0304, a - 0.038, a + 0.038, metal);
      patch(0.048, 0.064, 0.03, 0.031, a - 0.048, a + 0.048, ink);
    }
  }
  // Stencilled serial, lozenge and small chipped seams on either side.
  if (heavy) for (const side of [0, Math.PI]) {
    const mark = (x: number, y: number, w: number, h: number, color: number) =>
      patch(
        x * 0.001,
        (x + w) * 0.001,
        0.03035,
        0.03035,
        side + 2.32 - y * 0.033,
        side + 2.32 - (y + h) * 0.033,
        color,
      );
    const glyphs = [
      "111101111100100",
      "111101101101111",
      "110101110101110",
      "101101111001001",
    ];
    glyphs.forEach((bits, k) =>
      bits.split("").forEach((bit, i) => {
        if (bit === "1")
          mark(
            -27 + k * 8 + (i % 3) * 2,
            Math.floor(i / 3) * 2,
            2.05,
            2.05,
            ink,
          );
      }),
    );
    for (let i = 0; i < 11; i++) {
      const d = Math.abs(5 - i);
      mark(7 + i, d - 1, 1.08, 12 - 2 * d, ink);
      if (d < 5) mark(7 + i, d + 0.4, 1.1, 9 - 2 * d, 0xd34c35);
    }
    for (let i = 0; i < 34; i++) {
      const k = (i * 47) % 99;
      mark(
        -46 + k,
        i % 2 ? 14 + (i % 4) : -5 + (i % 3),
        0.58 + (i % 4) * 0.51,
        0.37,
        metal,
      );
    }
    for (const x of [-45, -42, 22, 52]) mark(x, 11, 1, 1, ink);
  }
  const shape = new T.BufferGeometry();
  shape.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  shape.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  shape.computeVertexNormals();
  return shape;
}
export function releaseArt(scene: T.Scene) {
  const material = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  function batch(heavy:boolean) {
    const mesh = new T.InstancedMesh(paintedShape(heavy), material, 64);
    mesh.name=heavy?"bomber-release":"multirole-missile";
    mesh.frustumCulled = false;
    mesh.layers.set(1);
    mesh.count = 0;
    scene.add(mesh);
    return mesh;
  }
  const bomb=batch(true), missile=batch(false);
  const side = new T.Vector3(),
    normal = new T.Vector3(),
    basis = new T.Matrix4();
  const pose = new T.Object3D();
  return {
    reset() {
      bomb.count = missile.count = 0;
    },
    draw(point: T.Vector3, tangent: T.Vector3, heavy: boolean) {
      const mesh=heavy?bomb:missile;
      if (mesh.count >= mesh.instanceMatrix.count) return;
      pose.position.copy(point);
      pose.scale.setScalar(heavy ? 0.89 : 0.55);
      tangent.normalize();
      side.set(tangent.y, -tangent.x, 0);
      if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
      side.normalize();
      normal.crossVectors(side, tangent);
      pose.quaternion.setFromRotationMatrix(
        basis.makeBasis(side, tangent, normal),
      );
      pose.updateMatrix();
      mesh.setMatrixAt(mesh.count++, pose.matrix);
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
