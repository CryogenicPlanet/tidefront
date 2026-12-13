import { addDistricts, type District } from "./districts";
import type { Specialty } from "../../../game/isles";
import * as T from "three";
import { SculptKit, type TeamId } from "./palette";
import type { Grid } from "../../../game/grid";

const box = new T.BoxGeometry(),
  post = new T.CylinderGeometry(1, 1, 1, 10),
  roof = new T.ConeGeometry(1, 1, 4);
const alloy = "#96a1a6",
  slate = "#48525d",
  stone = "#9c927f",
  bronze = "#bc8541",
  ink = "#2d3b45",
  chalk = "#ffe3bd",
  rust = "#c95732";
export const portScale = (level: number) =>
  [0, 0.749, 0.817, 0.858, 0.897][level];
export const lantern = { x: 0.75, y: 0.998, z: 0.651 };
// One continuous strip of cloth per port. Keep the mast fixed and
// weight the wind response toward the free edge.
export const portTime = { value: 0 };
const flagMaterial = new T.MeshStandardMaterial({
  roughness: 0.88,
  vertexColors: true,
  side: T.DoubleSide,
});
flagMaterial.onBeforeCompile = (shader) => {
  shader.uniforms.portTime = portTime;
  shader.vertexShader =
    "uniform float portTime;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      `
    #include <begin_vertex>
    float t=portTime+dot(modelMatrix[3].xz,vec2(.37,.23));
    float u=clamp((position.x-.018)/.66,0.,1.);
    float phase=6.91*u-5.22*t+.65*sin(t*1.62);
    transformed.z+=u*(.076*sin(phase)+.023*sin(phase*1.94+.6));
    transformed.y+=u*(.027*cos(phase-.91)+.019*sin(t*2.6));
  `,
    );
  shader.vertexShader = shader.vertexShader.replace(
    "#include <color_vertex>",
    `
    #include <color_vertex>
    float wave=position.x*13.55-5.22*(portTime+dot(modelMatrix[3].xz,vec2(.37,.23)));
    vColor.rgb*=.89+.21*cos(wave);
  `,
  );
};
const cypress = new T.OctahedronGeometry(1);
const sides = [-1, 1];

// Plan in local maritime coordinates, then face the quays toward open water.
export function buildSettlement(
  map: Grid,
  id: number,
  team: TeamId,
  level: number,
  material: T.Material,
  buildings: readonly Specialty[],
  plan: District[],
  yaw: number,
) {
  const t = map.tiles[id];
  const has = (name: Specialty) =>
    buildings.includes(name) &&
    !(
      (name === "factory" && plan.some((d) => d.use === "works")) ||
      (name === "depot" && plan.some((d) => d.use === "storage"))
    );
  const kit = new SculptKit(),
    trim = team === 0 ? "#1669bf" : team === 1 ? "#c34027" : "#c58b36";
  const rect = (
    c: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    a = 0,
    b = 0,
  ) => kit.add(box, c, x, y, z, w, h, d, 0, a, b, 0.28);
  const round = (
    c: string,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
  ) => kit.add(post, c, x, y, z, r, h, r);
  function home(
    x: number,
    z: number,
    y: number,
    w: number,
    h: number,
    d: number,
    index: number,
  ) {
    const color = [slate, rust, "#ba5134", "#de7341", "#9b4130"][index % 5];
    rect(stone, x, y * 0.5, z, w + 0.025, y + 0.015, d + 0.024);
    rect(index % 3 ? chalk : "#ccae81", x, y + h / 2, z, w, h, d);
    const peak = y + h;
    rect("#753826", x, peak, z, w + 0.038, 0.028, d + 0.044);
    rect("#ffad54", x, peak + w * 0.2, z, 0.032, 0.024, d + 0.055);
    for (const side of sides) {
      rect(
        color,
        x + w * 0.25 * side,
        peak + w * 0.085,
        z,
        w * 0.62,
        0.036,
        d + 0.046,
        0,
        -side * 0.39,
      );
      for (let i = 0; i < Math.round(h / 0.142); i++)
        for (const pane of [-1, 1])
          rect(
            ink,
            x + pane * w * 0.19,
            y + 0.085 + i * 0.13,
            z + side * d * 0.501,
            w * 0.235,
            0.05,
            0.008,
          );
      rect(ink, x + side * w * 0.502, y + 0.095, z, 0.009, 0.062, d * 0.55);
    }
    rect(stone, x + w * 0.24, peak + 0.056, z + d * 0.19, 0.04, 0.123, 0.047);
  }
  // Stepped slate roofs, boathouses and a central clock tower.
  rect(stone, 0, 0.145, 0.37, 1.66, 0.3, 0.63);
  rect("#bcb197", 0, 0.312, 0.37, 1.65, 0.038, 0.63);
  rect("#b5a48e", 0, 0.18, -0.24, 1.42, 0.37, 0.73);
  for (const side of sides) {
    if (level > 1)
      rect("#b6a47c", 0.349 * side, 0.153, -0.78, 0.724, 0.31, 0.41);
    for (let i = 0; i < (level === 1 ? 2 : 3); i++)
      if (
        !(side === 1 && has("market")) &&
        !(side === -1 && i === 2 && has("shipyard"))
      )
        home(
          side * (0.24 + i * 0.24),
          0.32,
          0.333,
          0.191,
          0.19 + ((i + id) % 3) * 0.058,
          0.34,
          i + (side + 1) * 2,
        );
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 2; i++) {
        if (level === 1 && (i === 1 || j === 1)) continue;
        if ((side === 1 && has("factory")) || (side === -1 && has("depot")))
          continue;
        home(
          side * (0.315 + i * 0.278),
          -0.083 - j * 0.34,
          0.369,
          0.235,
          0.21 + ((j * 2 + i + id) % 3) * 0.079,
          0.26,
          i + 2 * j + id,
        );
      }
    if (level >= 2)
      for (let i = 0; i < 2; i++)
        home(
          side * (0.19 + i * 0.317),
          -0.74,
          0.325,
          0.265,
          0.235 + i * 0.068,
          0.24,
          i + id,
        );
  }
  // Tall windbreaks frame the waterfront, leaving the central axis open.
  for (const side of sides) {
    if (side === -1 && has("tower")) continue;
    for (let j = 0; j < 3; j++) {
      const height = 0.24 + 0.053 * ((j + id + (side + 1)) % 3);
      const x = side * (0.773 + 0.032 * (j % 2)),
        z = 0.23 - j * 0.226;
      round("#75503a", x, 0.31, z, 0.023, 0.39);
      kit.add(cypress, "#08383e", x, 0.33 + height, z, 0.109, height, 0.109);
      kit.add(
        cypress,
        "#43804a",
        x - 0.018,
        0.41 + height,
        z - 0.02,
        0.08,
        height * 0.88,
        0.075,
      );
    }
  }
  if (level >= 2 && !has("walls")) {
    // The hillside gate faces inland, opposite the two piers.
    for (const side of sides) {
      for (const x of [0.195, 0.51]) {
        rect("#433535", side * x, 0.376, -0.874, 0.117, 0.141, 0.021);
        rect("#166362", side * x, 0.46, -0.905, 0.192, 0.028, 0.088);
        rect(chalk, side * x, 0.478, -0.905, 0.035, 0.009, 0.092);
      }
      rect(stone, side * 0.103, 0.37, -0.9, 0.044, 0.125, 0.16);
    }
    for (let j = 0; j < 4; j++)
      rect(
        "#ffdfa3",
        0,
        0.32 - j * 0.012,
        -0.85 - j * 0.042,
        0.168,
        0.023,
        0.048,
      );
  }
  const high = 0.55 + level * 0.204;
  rect(chalk, 0, high / 2, -0.14, 0.304, high, 0.38);
  for (let i = 0; i < level + 1; i++)
    rect(ink, 0, 0.475 + i * 0.121, -0.14, 0.319, 0.043, 0.392);
  rect(trim, 0, high, -0.14, 0.339, 0.106, 0.41);
  rect(chalk, 0, high + 0.094, -0.14, 0.31, 0.105, 0.37);
  kit.add(
    roof,
    "#b4472b",
    0,
    high + 0.244,
    -0.14,
    0.294,
    0.233,
    0.32,
    Math.PI / 4,
  );
  // Higher ports gain a copper lantern and gilded finial above the arcade.
  if (level >= 2) {
    round("#183b46", 0, high + 0.373, -0.14, 0.107, 0.16);
    round("#ffc065", 0, high + 0.407, -0.14, 0.112, 0.059);
    kit.add(
      new T.ConeGeometry(0.148, 0.198, 8),
      "#278983",
      0,
      high + 0.54,
      -0.14,
    );
    round("#ffd47a", 0, high + 0.65, -0.14, 0.026, 0.102);
  }
  if (
    level >= 3 &&
    !has("walls") &&
    !has("tower") &&
    !has("depot") &&
    !has("factory")
  ) {
    for (const s of sides) {
      round(stone, s * 0.759, 0.456, -0.45, 0.117, 0.93);
      round(trim, s * 0.759, 0.963, -0.45, 0.13, 0.084);
      round(ink, s * 0.759, 0.825, -0.45, 0.124, 0.062);
      kit.add(
        roof,
        "#d66238",
        s * 0.759,
        1.14,
        -0.45,
        0.178,
        0.286,
        0.178,
        0.78,
      );
    }
  }
  // Stone apron, timber slips, vertical fenders and warm dock lanterns.
  rect("#63584f", 0, 0.087, 0.754, 1.63, 0.247, 0.19);
  rect(stone, 0, 0.232, 0.754, 1.66, 0.046, 0.21);
  for (let i = -6; i <= 6; i++)
    rect(ink, i * 0.13, 0.106, 0.862, 0.031, 0.245, 0.035);
  for (const s of sides) {
    if (level === 1 && s === -1 && !has("shipyard")) continue;
    const x = 0.43 * s;
    rect("#785237", x, 0.163, 1.013, 0.155, 0.084, 0.433);
    for (let j = 0; j < 6; j++)
      rect("#af8b60", x, 0.207, 0.853 + j * 0.069, 0.159, 0.014, 0.057);
    for (const r of sides)
      for (const z of [0.93, 1.19])
        round(ink, x + r * 0.079, 0.1, z, 0.019, 0.327);
  }
  // Lighthouse and gantry frame opposite ends of the waterfront.
  const lx = lantern.x;
  round(stone, lx, 0.183, 0.651, 0.164, 0.395);
  kit.add(
    new T.CylinderGeometry(0.063, 0.111, 0.533, 10),
    chalk,
    lx,
    0.64,
    0.651,
  );
  round(trim, lx, 0.752, 0.651, 0.09, 0.115);
  round(ink, lx, 0.931, 0.651, 0.109, 0.049);
  round("#ffcb72", lx, lantern.y, lantern.z, 0.069, 0.102);
  kit.add(new T.ConeGeometry(0.104, 0.115, 10), rust, lx, 1.1, 0.651);
  if (has("shipyard")) {
    for (const s of sides) {
      rect(bronze, -0.654 + s * 0.132, 0.623, 0.758, 0.058, 0.981, 0.062);
      rect(bronze, -0.654 + s * 0.132, 1.117, 0.758, 0.057, 0.057, 0.775);
    }
    rect(bronze, -0.654, 1.112, 0.958, 0.419, 0.072, 0.094);
    rect(ink, -0.654, 1.006, 0.958, 0.018, 0.189, 0.018);
  }
  if (has("factory")) {
    rect("#a48162", 0.471, 0.343, -0.237, 0.483, 0.677, 0.597);
    for (let i = 0; i < 3; i++)
      rect(slate, 0.47, 0.72, -0.47 + i * 0.195, 0.495, 0.091, 0.215, 0.34);
    for (const i of [0, 1]) {
      const x = 0.395 + i * 0.18,
        y = 1.25 - 0.158 * i;
      round(rust, x, (y + 0.67) / 2, -0.23, 0.057, y - 0.67);
      for (const d of [0.07, 0.19]) round(chalk, x, y - d, -0.23, 0.061, 0.05);
      round(ink, x, y, -0.23, 0.063, 0.031);
    }
  }
  if (has("depot")) {
    rect(stone, -0.474, 0.223, -0.254, 0.554, 0.447, 0.594);
    for (const x of [-0.338, -0.604])
      for (const z of [-0.104, -0.401]) {
        round(chalk, x, 0.597, z, 0.114, 0.313);
        round(trim, x, 0.677, z, 0.116, 0.045);
        round(slate, x, 0.751, z, 0.118, 0.021);
        round(alloy, x, 0.769, z, 0.092, 0.02);
      }
  }

  if (has("market")) {
    for (let i = 0; i < 4; i++) {
      rect(
        [rust, "#506975", bronze, "#447968"][i],
        0.284 + i * 0.107,
        0.43,
        0.595,
        0.096,
        0.154,
        0.169,
      );
      rect(chalk, 0.284 + i * 0.107, 0.505, 0.595, 0.013, 0.015, 0.16);
    }
    for (let i = 0; i < 3; i++) {
      const x = 0.259 + i * 0.237;
      rect("#9b7651", x, 0.491, 0.321, 0.206, 0.315, 0.326);
      for (let j = 0; j < 5; j++)
        rect(
          j % 2 === 0 ? chalk : i === 1 ? rust : "#3a826d",
          x + 0.042 * (j - 2),
          0.669,
          0.321,
          0.046,
          0.029,
          0.375,
          0.19,
        );
    }
  }
  if (has("tower")) {
    round(slate, -0.833, 0.679, -0.06, 0.059, 1.275);
    for (const side of sides)
      rect(
        rust,
        -0.833 + 0.072 * side,
        0.953,
        -0.06,
        0.028,
        0.86,
        0.028,
        0,
        0.154 * side,
      );
    for (let j = 0; j < 4; j++)
      rect(
        chalk,
        -0.833,
        1.064 + 0.126 * j,
        -0.06,
        0.25 - 0.028 * j,
        0.033,
        0.067,
      );
    round(ink, -0.833, 1.485, -0.06, 0.025, 0.331);
    round("#ff9243", -0.833, 1.665, -0.06, 0.032, 0.064);
  }
  if (has("walls")) {
    for (const side of sides) {
      rect(stone, side * 1.027, 0.314, -0.273, 0.076, 0.432, 1.51);
      rect(slate, side * 1.027, 0.54, -0.273, 0.092, 0.061, 1.52);
      for (const z of [-1.02, 0.455]) {
        round(stone, side * 1.027, 0.365, z, 0.129, 0.729);
        round(slate, side * 1.027, 0.74, z, 0.136, 0.058);
      }
    }

    for (const side of sides) {
      const x = side * 1.027;
      round(slate, x, 0.809, 0.455, 0.121, 0.08);
      kit.add(
        new T.CylinderGeometry(0.075, 0.114, 0.112, 8),
        alloy,
        x,
        0.898,
        0.455,
      );
      rect(ink, x, 0.935, 0.622, 0.045, 0.045, 0.292, -0.251);
      rect(alloy, x, 0.963, 0.75, 0.054, 0.054, 0.061, -0.251);
    }
    const rear = -1.041;
    for (const side of sides) {
      rect(stone, 0.564 * side, 0.232, rear, 0.777, 0.46, 0.081);
      rect(stone, 0.2 * side, 0.301, rear, 0.109, 0.583, 0.148);
      rect(slate, 0.2 * side, 0.613, rear, 0.142, 0.057, 0.168);
      rect(slate, 0.564 * side, 0.488, rear, 0.791, 0.054, 0.097);
    }
  }
  if (has("battery")) {
    rect(slate, 0.012, 0.393, 0.773, 0.466, 0.362, 0.332);
    rect(trim, 0.012, 0.585, 0.773, 0.478, 0.056, 0.343);
    for (let i = 0; i < 4; i++) {
      const x = -0.153 + 0.11 * i;
      rect(ink, x, 0.754, 0.767, 0.098, 0.112, 0.455, -0.72);
      rect("#788073", x, 0.785, 0.738, 0.091, 0.115, 0.317, -0.72);
      rect("#cb994c", x, 0.895, 0.882, 0.098, 0.124, 0.047, -0.72);
      rect(ink, x, 0.916, 0.912, 0.082, 0.102, 0.032, -0.72);
    }
  }

  const scale = portScale(level);
  const core = kit.buildGeometry().scale(scale, 1, scale).rotateY(yaw);
  kit.parts.push(core);
  addDistricts(kit, t, plan, trim, yaw, scale);
  const town = new T.Mesh(kit.buildGeometry(), material);
  town.castShadow = town.receiveShadow = true;
  if (team !== -1) {
    const flag = new SculptKit();
    const y = high + (level >= 2 ? 1.03 : 0.77);
    flag.add(post, "#d2b685", 0, y - 0.29, -0.07, 0.015, 0.82, 0.015);
    for (const [x0, x1, c] of [
      [0.014, 0.091, trim],
      [0.091, 0.145, chalk],
      [0.145, 0.68, trim],
    ] as const) {
      const cloth = new T.PlaneGeometry(
        x1 - x0,
        0.262,
        Math.ceil((x1 - x0) * 48),
        1,
      );
      const attr = cloth.attributes.position;
      for (let i = 0; i < attr.count; i++) {
        const x = attr.getX(i) + (x0 + x1) * 0.5;
        attr.setXYZ(
          i,
          x,
          y - 0.065 + attr.getY(i) - 0.045 * x,
          -0.07 - 0.31 * x,
        );
      }
      flag.add(cloth, c);
    }
    town.add(new T.Mesh(flag.buildGeometry(), flagMaterial));
  }
  return town;
}
