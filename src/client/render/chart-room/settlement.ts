import { openFooting } from "./streets";
import { inkArchitecture } from "./port-finish";
import { addDistricts, type District } from "./districts";
import { wallHP } from "../../../game/capture";
import { runwayHP } from "../../../game/port-combat";
import type { City, Specialty } from "../../../game/isles";
import * as T from "three";
import { SculptKit, type TeamId } from "./palette";
import type { Grid } from "../../../game/grid";

const box = openFooting(),
  post = new T.CylinderGeometry(1, 1, 1, 10);
const alloy = "#96a1a6",
  slate = "#344e59",
  stone = "#928977",
  bronze = "#c97743",
  ink = "#152934",
  chalk = "#e1d5b8",
  rust = "#b74d2e";
export const officeHeight = (level: number) => 0.536 + 0.085 * level;
export const portScale = (level: number) =>
  [0, 0.749, 0.817, 0.858, 0.897][level];
export const lantern = { x: 0.75, y: 0.998, z: 0.651 };
// One continuous strip of cloth per port. Keep the mast fixed and
// weight the wind response toward the free edge.
export const portTime = { value: 0 };
export const flagMaterial = new T.MeshStandardMaterial({
  roughness: 0.88,
  vertexColors: true,
  side: T.DoubleSide,
});
flagMaterial.customProgramCacheKey = () => "chart-flag";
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
const sides = [-1, 1];

export type Reservation = Specialty | "upgrade";

// Cache four silhouettes per site. Small repairs within a stage don't
// force a rebuild of the town, apron, and all outlying districts.
const wear = (hp: number) => (hp >= 100 ? 0 : hp > 50 ? 1 : hp > 0 ? 2 : 3);
export function portDamage(city: City) {
  const walls = city.buildings.includes("walls") ? wear(wallHP(city)) : 0;
  const runway = city.level >= 2 ? wear(runwayHP(city)) : 0;
  return 4 * walls + runway;
}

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
  reserved: readonly Reservation[] = [],
  cratered = false,
  damage = 0,
) {
  const t = map.tiles[id];
  const has = (name: Specialty) =>
    buildings.includes(name) &&
    !(
      (name === "factory" && plan.some((d) => d.use === "works")) ||
      (name === "depot" && plan.some((d) => d.use === "storage"))
    );
  const replaces = (name: Specialty) =>
    has(name) ||
    (reserved.includes(name) &&
      !(name === "factory" && plan.some((d) => d.use === "worksSite")) &&
      !(name === "depot" && plan.some((d) => d.use === "storageSite")));
  const kit = new SculptKit(),
    trim = team === 0 ? "#127b9a" : team === 1 ? "#c34027" : "#c58b36";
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
  const zinc = "#668687",
    glass = "#143444",
    lit = "#ffb469";
  const warehouse = (
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    roof: string,
  ) => {
    const eave = 0.335 + h;
    rect("#89928c", x, 0.335 + h / 2, z, w, h, d);
    rect(ink, x, eave, z, w + 0.018, 0.013, d + 0.015);
    for (const s of sides) {
      rect(
        roof,
        x + s * w * 0.25,
        eave + w * 0.068,
        z,
        w * 0.535,
        0.019,
        d + 0.03,
        0,
        -s * 0.27,
      );
      for (let j = 0; j < 3; j++)
        rect(
          slate,
          x + s * w * 0.25,
          eave + w * 0.068 + 0.01,
          z + (j - 1) * d * 0.29,
          w * 0.53,
          0.006,
          0.008,
          0,
          -s * 0.27,
        );
      rect(glass, x + s * w * 0.5, eave - 0.045, z, 0.01, 0.025, d * 0.78);
    }
    rect("#c4c2ac", x, eave + w * 0.137, z, 0.015, 0.013, d + 0.036);
    rect(ink, x, 0.335 + h * 0.32, z + d / 2, w * 0.64, h * 0.65, 0.012);
    rect(
      slate,
      x,
      0.335 + h * 0.29,
      z + d / 2 + 0.006,
      w * 0.56,
      h * 0.58,
      0.008,
    );
    for (let j = -1; j <= 1; j++)
      rect(
        j === 1 ? lit : glass,
        x + j * w * 0.25,
        eave - 0.036,
        z + d / 2,
        0.17 * w,
        0.021,
        0.012,
      );
  };
  // On a one-hex island the aviation building shares the western wharf.
  const compactAir = has("aviation") && !plan.some((d) => d.use === "airfield");
  const reserveAir =
    reserved.includes("aviation") &&
    !plan.some((d) => d.use === "strip" || d.use === "airSite");
  if (compactAir) {
    const x = -0.287;
    rect(zinc, x, 0.406, 0.293, 0.28, 0.148, 0.34);
    const barrel = new T.CylinderGeometry(1, 1, 1, 12);
    kit.add(
      barrel,
      slate,
      x,
      0.465,
      0.293,
      0.141,
      0.348,
      0.108,
      0,
      Math.PI / 2,
    );
    rect(ink, x, 0.413, 0.47, 0.216, 0.142, 0.017);
    rect(trim, x, 0.495, 0.47, 0.26, 0.023, 0.019);
    rect(alloy, x, 0.578, 0.287, 0.035, 0.015, 0.326);
    rect(ink, x, 0.659, 0.242, 0.009, 0.188, 0.009);
    for (let i = 0; i < 4; i++)
      rect(
        i % 2 ? chalk : rust,
        x - 0.019 - 0.038 * i,
        0.746 - i * 0.006,
        0.242,
        0.039,
        0.04 - i * 0.006,
        0.036 - i * 0.005,
      );
  }
  // The waterfront stays in the same place while berths and tenants change.
  rect(stone, 0, 0.14, 0.37, 1.66, 0.32, 0.63);
  rect("#c7b697", 0, 0.314, 0.37, 1.65, 0.038, 0.63);
  rect("#9a9687", 0, 0.178, -0.24, 1.42, 0.37, 0.73);
  rect("#5a6566", 0, 0.337, 0.564, 1.58, 0.009, 0.119);
  for (let j = -5; j <= 5; j++)
    rect(chalk, j * 0.135, 0.343, 0.565, 0.076, 0.004, 0.008);
  for (const side of sides) {
    if (level > 1) {
      rect(stone, side * 0.349, 0.153, -0.78, 0.724, 0.31, 0.41);
      for (let j = 0; j < 2; j++) {
        if (j === 1 && reserved.includes("upgrade")) continue;
        const x = side * (0.19 + 0.317 * j);
        rect("#9caa9e", x, 0.393, -0.737, 0.26, 0.166, 0.232);
        rect(slate, x, 0.48, -0.737, 0.274, 0.023, 0.246);
        rect(zinc, x, 0.503, -0.737, 0.175, 0.03, 0.18);
        rect(ink, x, 0.428, -0.855, 0.206, 0.037, 0.009);
      }
    }
    if (!(side === 1 && replaces("market"))) {
      const x = side * 0.285;
      if (side === 1 || (!compactAir && !reserveAir))
        warehouse(x, 0.303, 0.239, 0.33, 0.165, side === 1 ? slate : zinc);
      if (level >= 2 && !(side === -1 && replaces("shipyard")))
        warehouse(side * 0.571, 0.303, 0.232, 0.33, 0.19, slate);
    }
    if (
      (side === 1 && replaces("factory")) ||
      (side === -1 && replaces("depot"))
    )
      continue;
    // Inland blocks step up behind the low roofline of the sheds.
    for (let i = 0; i < (level === 1 ? 1 : 2); i++)
      for (let j = 0; j < (level >= 3 ? 2 : 1); j++) {
        const x = side * (0.315 + 0.268 * i),
          z = -0.083 - 0.34 * j;
        const floors =
          1 +
          Number(level >= 2 && i === 0) +
          Number(level >= 3 && j === 1) +
          Number(level === 4 && i === 1);
        const h = 0.077 * floors + 0.049 + ((id + i + j) % 3) * 0.018;
        rect(
          i === 0 ? chalk : "#acb8aa",
          x,
          0.363 + h * 0.5,
          z,
          0.225,
          h,
          0.268,
        );
        for (let n = 0; n < floors; n++) {
          const y = 0.421 + n * 0.077;
          rect(glass, x, y, z, 0.232, 0.024, 0.274);
          for (const side of sides)
            rect(stone, x + side * 0.082, y, z, 0.009, 0.026, 0.278);
          rect(
            n === 1 ? lit : stone,
            x + 0.053 * side,
            y,
            z + 0.14,
            0.039,
            0.022,
            0.007,
          );
        }
        rect(slate, x, 0.368 + h, z, 0.244, 0.018, 0.285);
        rect(i === 1 ? zinc : alloy, x, 0.389 + h, z, 0.21, 0.024, 0.245);
        rect(slate, x - 0.036, 0.425 + h, z + 0.03, 0.083, 0.051, 0.107);
        if (j === 1 && level >= 3) {
          rect(ink, x + 0.054, 0.473 + h, z, 0.008, 0.164, 0.008);
          rect(lit, x + 0.054, 0.562 + h, z, 0.013, 0.012, 0.013);
        }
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
  // Harbor office. A glazed lookout replaces the low roof as the port grows.
  const high = officeHeight(level);
  rect("#9da99f", 0, high / 2, -0.14, 0.284, high, 0.362);
  for (let i = 0; i < level; i++)
    rect(glass, 0, 0.46 + i * 0.102, -0.14, 0.292, 0.039, 0.37);
  rect(trim, 0, high - 0.054, -0.14, 0.305, 0.067, 0.381);
  rect(slate, 0, high, -0.14, 0.343, 0.045, 0.427);
  rect(chalk, 0, high + 0.041, -0.14, 0.275, 0.045, 0.338);
  if (level >= 2) {
    rect(ink, 0, high + 0.087, -0.14, 0.327, 0.028, 0.362);
    rect(glass, 0, high + 0.151, -0.14, 0.31, 0.104, 0.343);
    for (let i = -2; i <= 2; i++) {
      rect(stone, i * 0.067, high + 0.15, -0.14, 0.01, 0.105, 0.353);
      if (i === -1)
        rect(lit, i * 0.067 + 0.033, high + 0.157, 0.034, 0.054, 0.038, 0.008);
    }
    rect("#c2c5ab", 0, high + 0.214, -0.14, 0.36, 0.03, 0.394);
    rect(zinc, 0, high + 0.244, -0.14, 0.259, 0.034, 0.262);
  }
  // Deep front shadow, capstones and repeating timber fenders.
  rect("#334754", 0, 0.101, 0.754, 1.63, 0.284, 0.19);
  rect(stone, 0, 0.255, 0.754, 1.66, 0.046, 0.21);
  for (let i = -6; i <= 6; i++) {
    rect(ink, i * 0.13, 0.106, 0.862, 0.024, 0.245, 0.029);
    rect("#b9b8a4", i * 0.13, 0.24, 0.858, 0.12, 0.041, 0.018);
  }
  for (const s of sides) {
    if (level === 1 && s === -1 && !replaces("shipyard")) continue;
    const x = 0.495 * s,
      w = level >= 3 ? 0.238 : 0.151;
    rect("#34454c", x, 0.077, 1.084, w, 0.218, 0.61);
    rect("#baa78b", x, 0.198, 1.084, w + 0.014, 0.026, 0.62);
    rect("#db943c", x + s * (w / 2 - 0.016), 0.213, 1.115, 0.013, 0.006, 0.523);
    for (const r of sides)
      for (const z of [0.931, 1.19, 1.36]) {
        rect(ink, x + r * w * 0.49, 0.104, z, 0.023, 0.271, 0.038);
        rect(bronze, x + r * w * 0.49, 0.244, z, 0.029, 0.014, 0.047);
      }
    if (level >= 3)
      for (let j = 0; j < 3; j++) {
        const cx = x - 0.042 + (j % 2) * 0.083,
          cz = 0.93 + Math.floor(j / 2) * 0.16;
        rect([rust, trim, zinc][j], cx, 0.252, cz, 0.076, 0.08, 0.148);
        for (const end of sides) {
          rect(slate, cx, 0.293, cz + end * 0.069, 0.075, 0.004, 0.006);
          rect(slate, cx + end * 0.034, 0.252, cz + 0.074, 0.005, 0.078, 0.004);
        }
        for (let rib = -1; rib <= 2; rib++)
          rect(ink, cx, 0.292, cz + rib * 0.022, 0.061, 0.002, 0.003);
        rect(chalk, cx, 0.294, cz - 0.04, 0.062, 0.006, 0.009);
      }
  }
  // Traffic, pilot launch and hoist move in the shared harbor-life batch.
  // A rail-mounted gantry spans the cargo stacks, with the outboard
  // spreader clear of the pilot boat, lighthouse and construction lots.
  if (level >= 3) {
    const yellow = "#e7a348";
    for (const x of [0.397, 0.591]) {
      rect(ink, x, 0.222, 1.071, 0.017, 0.022, 0.368);
      for (const z of [1.009, 1.163]) {
        rect(slate, x, 0.249, z, 0.037, 0.036, 0.078);
        rect(yellow, x, 0.435, z, 0.027, 0.355, 0.031);
      }
      rect(slate, x, 0.6, 1.086, 0.039, 0.041, 0.212);
    }
    for (const z of [1.026, 1.146]) {
      rect(yellow, 0.58, 0.645, z, 0.654, 0.052, 0.032);
      rect(slate, 0.58, 0.673, z, 0.656, 0.005, 0.009);
      rect(ink, 0.58, 0.614, z, 0.653, 0.011, 0.028);
      for (let j = 0; j < 8; j++)
        rect(
          bronze,
          0.378 + j * 0.073,
          0.644,
          z,
          0.012,
          0.049,
          0.034,
          0,
          j % 2 ? 0.72 : -0.72,
        );
      for (const foot of [0.397, 0.591])
        for (const sign of sides)
          rect(
            yellow,
            foot + 0.04 * sign,
            0.561,
            z,
            0.012,
            0.133,
            0.012,
            0,
            -sign * 0.68,
          );
    }
    rect(glass, 0.314, 0.644, 1.086, 0.095, 0.094, 0.1);
    rect(chalk, 0.314, 0.702, 1.086, 0.11, 0.021, 0.134);
    rect(zinc, 0.314, 0.716, 1.086, 0.068, 0.008, 0.07);
    for (const side of sides) {
      rect(yellow, 0.314 + side * 0.045, 0.656, 1.086, 0.008, 0.078, 0.109);
      rect(ink, 0.314, 0.634, 1.086 + side * 0.05, 0.096, 0.008, 0.007);
    }
    if (level === 4) {
      rect(trim, 0.534, 0.255, 1.092, 0.071, 0.079, 0.147);
      for (const z of [0.926, 1.092]) {
        rect(
          z === 0.926 ? bronze : chalk,
          0.454,
          0.337,
          z,
          0.071,
          0.079,
          0.147,
        );
      }
    }
  }
  // The working edge of the wharf is picked out in ochre and pool lights.
  for (let i = -3; i <= 3; i++)
    rect("#e1b373", i * 0.209, 0.281, 0.83, 0.139, 0.007, 0.016);
  for (const x of [-0.38, 0.304]) {
    rect(ink, x, 0.432, 0.65, 0.012, 0.212, 0.012);
    rect(slate, x, 0.535, 0.68, 0.019, 0.012, 0.074);
    rect(lit, x, 0.523, 0.71, 0.024, 0.013, 0.026);
  }
  if (level >= 3) {
    // A short return on the leeward pier shelters the inside berth.
    rect(slate, 0.32, 0.065, 1.338, 0.331, 0.187, 0.104);
    rect(stone, 0.32, 0.166, 1.338, 0.339, 0.022, 0.107);
    for (let j = 0; j < 5; j++)
      rect(ink, 0.175 + 0.045 * j, 0.12, 1.392, 0.019, 0.143, 0.016);
    round(rust, 0.186, 0.243, 1.335, 0.029, 0.146);
    round(lit, 0.186, 0.324, 1.335, 0.021, 0.025);
  }
  // Keep the optic exactly registered with the animated lighthouse beam.
  const lx = lantern.x;
  round(stone, lx, 0.173, 0.651, 0.143, 0.395);
  kit.add(
    new T.CylinderGeometry(0.046, 0.083, 0.553, 10),
    chalk,
    lx,
    0.642,
    0.651,
  );
  round(trim, lx, 0.752, 0.651, 0.068, 0.087);
  round(ink, lx, 0.931, 0.651, 0.099, 0.028);
  round("#ffcb72", lx, lantern.y, lantern.z, 0.056, 0.105);
  round(slate, lx, 1.061, 0.651, 0.082, 0.023);
  round(ink, lx, 1.114, 0.651, 0.008, 0.093);
  if (has("shipyard")) {
    const x = -0.604;
    // Endpoints keep the stays attached when the reach changes.
    const strut = (
      x: number,
      y0: number,
      z0: number,
      y1: number,
      z1: number,
      w: number,
      c: string,
    ) => {
      rect(
        c,
        x,
        (y0 + y1) / 2,
        (z0 + z1) / 2,
        w,
        Math.hypot(y1 - y0, z1 - z0),
        w,
        Math.atan2(z1 - z0, y1 - y0),
      );
    };
    const tip = 1.274;
    for (const side of sides) {
      const a = x + side * 0.084;
      for (const z of [0.577, 0.784])
        strut(a, z > 0.7 ? 0.278 : 0.331, z, 0.713, 0.68, 0.035, slate);
      strut(a, 0.712, 0.68, 1.089, 0.599, 0.018, ink);
      strut(a, 1.089, 0.599, 0.77, tip, 0.009, ink);
      strut(a, 1.089, 0.599, 0.77, 0.385, 0.009, ink);
      rect(bronze, a, 0.757, 0.829, 0.025, 0.041, 0.896);
      for (let j = 0; j < 6; j++)
        strut(a, 0.74, 0.41 + j * 0.14, 0.78, 0.52 + j * 0.14, 0.009, slate);
    }
    rect(zinc, x, 0.714, 0.683, 0.235, 0.051, 0.214);
    rect(ink, x, 0.788, 0.736, 0.11, 0.099, 0.11);
    rect(chalk, x, 0.845, 0.736, 0.134, 0.025, 0.135);
    rect(bronze, x, 1.089, 0.599, 0.186, 0.018, 0.022);
    rect(slate, x, 0.768, 0.433, 0.166, 0.097, 0.115);
    rect(bronze, x, 0.751, tip, 0.194, 0.038, 0.029);
    rect(ink, x, 0.613, tip, 0.008, 0.28, 0.009);
    rect(lit, x, 0.466, tip, 0.044, 0.04, 0.035);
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
    warehouse(0.404, 0.31, 0.468, 0.31, 0.208, zinc);
    for (let j = 0; j < 4; j++) {
      rect(
        j % 2 === 0 ? rust : chalk,
        0.245 + 0.106 * j,
        0.592,
        0.377,
        0.106,
        0.014,
        0.155,
        0.23,
      );
      rect(
        [bronze, trim, slate, rust][j],
        0.238 + j * 0.092,
        0.374,
        0.498,
        0.079,
        0.082,
        0.056,
      );
    }
    for (let i = 0; i < 4; i++) {
      rect(
        i % 2 === 0 ? rust : chalk,
        0.254 + i * 0.101,
        0.475,
        0.491,
        0.101,
        0.014,
        0.073,
        0.25,
      );
      rect(ink, 0.208 + i * 0.101, 0.405, 0.51, 0.009, 0.142, 0.009);
    }
  }
  if (has("tower")) {
    const x = -0.807,
      z = -0.198;
    rect(stone, x, 0.18, z, 0.225, 0.412, 0.278);
    rect(slate, x, 0.406, z, 0.218, 0.041, 0.252);
    round(ink, x, 0.895, z, 0.026, 0.97);
    for (const side of sides) {
      rect(
        rust,
        x + 0.055 * side,
        0.761,
        z,
        0.018,
        0.701,
        0.032,
        0,
        side * 0.094,
      );
      for (let j = 0; j < 3; j++)
        rect(
          slate,
          x,
          0.527 + 0.202 * j,
          z,
          0.014,
          0.235,
          0.017,
          0,
          side * 0.56,
        );
    }
    round(slate, x, 1.098, z, 0.148, 0.044);
    round(chalk, x, 1.14, z, 0.112, 0.055);
    round(glass, x, 1.217, z, 0.124, 0.106);
    round(zinc, x, 1.281, z, 0.149, 0.028);
    round(trim, x, 1.305, z, 0.104, 0.02);
    rect(ink, x, 1.433, z, 0.013, 0.258, 0.013);
    rect(ink, x, 1.4, z, 0.205, 0.017, 0.016);
    round("#ff7041", x, 1.576, z, 0.016, 0.032);
  }
  if (has("walls")) {
    // A poured seawall wraps the site and leaves the inland road open.
    for (const side of sides) {
      const x = 0.923 * side;
      const severity = Math.floor(damage / 4);
      // Remove the parapet first, then the masonry beneath. The broken
      // edges stay in place until the player pays to rebuild this wall.
      for (let i = 0; i < 10; i++) {
        const z = -0.95 + i * 0.154;
        const distance = Math.abs(i - (side > 0 ? 6 : 3));
        const breach = severity - distance;
        const top =
          breach <= 0
            ? 0.648
            : breach === 1
              ? 0.51
              : breach === 2
                ? 0.325
                : 0.178;
        rect(
          breach > 0 ? "#433d3c" : "#697f80",
          x,
          top / 2,
          z,
          0.107,
          top,
          0.154,
        );
        rect(
          stone,
          x + side * 0.058,
          top / 2,
          z - 0.025,
          0.027,
          top * 0.94,
          0.024,
        );
        if (breach <= 0) {
          rect(ink, x, 0.579, z, 0.114, 0.047, 0.154);
          rect(stone, x, 0.66, z, 0.132, 0.05, 0.154);
        } else {
          rect("#282730", x, top, z, 0.138, 0.033, 0.156);
          rect(
            "#65534b",
            x - side * 0.041,
            top + 0.027,
            z - 0.033,
            0.088,
            0.065,
            0.08,
            0.35,
            -0.31,
          );
          rect(
            "#98836e",
            x + side * 0.039,
            top + 0.023,
            z + 0.041,
            0.071,
            0.042,
            0.061,
            -0.41,
            0.52,
          );
        }
      }
      for (const z of [-0.956, 0.446]) {
        rect(slate, x, 0.344, z, 0.187, 0.688, 0.218);
        rect(glass, x, 0.718, z, 0.202, 0.064, 0.224);
        rect(alloy, x, 0.759, z, 0.215, 0.026, 0.241);
        rect(lit, x, 0.716, z + 0.114, 0.085, 0.016, 0.007);
        if (z > 0) {
          round(ink, x, 0.794, z, 0.093, 0.047);
          round(zinc, x, 0.838, z, 0.075, 0.066);
          rect(ink, x, 0.846, z + 0.117, 0.032, 0.035, 0.21, -0.18);
          rect(trim, x, 0.89, z, 0.089, 0.013, 0.078);
        }
      }
      rect("#808882", 0.548 * side, 0.25, -1.014, 0.746, 0.508, 0.081);
      rect(slate, 0.548 * side, 0.516, -1.014, 0.757, 0.026, 0.099);
      rect(stone, 0.2 * side, 0.275, -1.014, 0.095, 0.561, 0.137);
      rect(trim, 0.2 * side, 0.493, -1.014, 0.108, 0.065, 0.144);
    }
  }
  if (has("battery")) {
    // Twin silhouettes on a dark waterfront plinth, recognizable from overhead.
    rect(slate, 0, 0.216, 0.844, 0.544, 0.447, 0.378);
    rect("#82938c", 0, 0.429, 0.844, 0.561, 0.05, 0.39);
    for (const side of sides) {
      const x = side * 0.137;
      for (const offset of [-0.067, 0, 0.067])
        rect(ink, x + offset, 0.324, 1.036, 0.044, 0.063, 0.009);
      rect(trim, x, 0.401, 1.041, 0.205, 0.019, 0.015);
      round(ink, x, 0.476, 0.844, 0.119, 0.057);
      rect("#536e71", x, 0.538, 0.844, 0.189, 0.108, 0.19);
      for (const d of [-1, 1]) {
        const cx = x + d * 0.056;
        rect(ink, cx, 0.67, 0.835, 0.104, 0.115, 0.423, -0.74);
        rect("#8d9b90", cx, 0.675, 0.841, 0.09, 0.123, 0.351, -0.74);
        rect(rust, cx, 0.793, 0.971, 0.1, 0.129, 0.045, -0.74);
        rect(ink, cx, 0.812, 0.992, 0.08, 0.084, 0.021, -0.74);
      }
    }
  }

  const scale = portScale(level);
  const core = kit.buildGeometry().scale(scale, 1, scale).rotateY(yaw);
  kit.parts.push(core);
  addDistricts(
    kit,
    t,
    plan,
    trim,
    yaw,
    scale,
    reserved.includes("aviation"),
    cratered,
    damage % 4,
  );
  const town = new T.Mesh(inkArchitecture(kit.buildGeometry()), material);
  town.castShadow = town.receiveShadow = true;
  if (team !== -1) {
    const flag = new SculptKit();
    const y = high + (level >= 2 ? 0.631 : 0.473);
    flag.add(post, "#d2b685", 0, y - 0.29, -0.07, 0.01, 0.82, 0.01);
    for (const [x0, x1, c] of [
      [0.014, 0.091, trim],
      [0.091, 0.145, chalk],
      [0.145, 0.68, trim],
    ] as const) {
      const cloth = new T.PlaneGeometry(
        x1 - x0,
        0.218,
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
    const cloth = flag.buildGeometry();
    cloth.scale(0.66, 0.97, 0.83);
    town.add(new T.Mesh(cloth, flagMaterial));
  }
  return town;
}
