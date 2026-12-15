import * as T from "three";

// Plan views in the same hundredths of a unit as the airframe moulds.
// A single mipmapped atlas per WebGLRenderer keeps small type quiet at map zoom
// without leaking GPU textures across contexts.
const flightAtlases = new WeakMap<T.WebGLRenderer, T.CanvasTexture>();

export function flightPaint(renderer: T.WebGLRenderer) {
  const cached = flightAtlases.get(renderer);
  if (cached) return cached;
  const cell = 512;
  const page = document.createElement("canvas");
  page.width = 3 * cell;
  page.height = 2 * cell;
  const c = page.getContext("2d")!;
  for (let side = 0; side < 2; side++) {
    for (let type = 0; type < 3; type++) {
      c.save();
      c.translate((type + 0.5) * cell, (side + 0.5) * cell);
      c.scale(cell / 172, -cell / 132);
      paint(c, type, !!side);
      c.restore();
    }
  }
  const atlas = new T.CanvasTexture(page);
  atlas.colorSpace = T.SRGBColorSpace;
  atlas.flipY = false;
  flightAtlases.set(renderer, atlas);
  return atlas;
}

function paint(c: CanvasRenderingContext2D, type: number, red: boolean) {
  const ink = "#142532",
    chalk = "#e2e2d2";
  const color = red ? "#af3c32" : "#215781";
  const signal = red ? "#ffb24c" : "#f45b32";
  const skin = red ? "#baa59a" : "#91adb3";
  const path = (d: string, fill: string) => {
    c.fillStyle = fill;
    c.fill(new Path2D(d));
  };
  const seam = (d: string, width = 0.29, stroke = "#0c2035a8") => {
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke(new Path2D(d));
  };
  const heavy = type === 2;
  const base = heavy
    ? red
      ? "#45383e"
      : "#26374a"
    : type === 1
      ? skin
      : red
        ? "#cc5540"
        : "#487999";
  c.fillStyle = base;
  c.fillRect(-84, -63, 168, 126);
  for (const dir of [1, -1]) {
    c.save();
    c.scale(dir, 1);
    if (type === 0) {
      // Painted spine, unpainted radome and contrasting tail caps.
      path("M0 32 L10 40 L9 60 H0Z", chalk);
      path("M0 34 L7 13 L9 -26 L0 -36Z", color);
      path("M11 13 L14 7 L36 -6 V-9 L13 3Z", chalk);
      path("M12 -11 H37 V-16 H11Z", skin);
      path("M10 -24 L23 -37 V-50 L7 -40Z", ink);
      path("M34 -2 H40 V-18 H34Z", color);
      seam(
        "M10 8 L13 4 L36 -9 M11 -11 H36 M14 -14 V5 M30 -12 V-5 M20 0 V-11 M5 29 L8 5 V-23 M7 -31 L18 -38 L20 -43",
      );
      seam("M35 -5 V-15", 1.3, signal);
    } else if (type === 1) {
      // Swept ceramic inserts follow the diamond wing. One narrow hot edge.
      path("M0 35 L9 4 L7 -26 H0Z", ink);
      path("M8 10 L16 0 L16 -30 L7 -26Z", red ? "#805451" : "#496775");
      path("M18 15 L48 -4 L19 -13Z", chalk);
      path("M16 -17 L52 -4 L53 -10 L16 -26Z", color);
      path("M0 40 L7 31 L10 63 H0Z", chalk);
      seam(
        "M13 20 L49 -4 L16 -16 M22 14 L23 -18 M35 5 L35 -13 M17 -2 L43 -6 M8 14 L9 -23 H16 M3 2 L5 -19 M9 -11 H16 M8 -17 H16",
      );
      seam("M24 15 L51 -3", 1.6, signal);
      seam("M28 11 L46 -.8", 0.5, ink);
    } else {
      path("M2 35 L77 -27 L44 -11 L15 7Z", red ? "#634950" : "#354b5d");
      path("M0 35 L23 -15 L12 -34 L0 -16Z", ink);
      path("M56 -10 L80 -28 L78 -14Z", color);
      seam(
        "M9 30 L76 -25 M13 22 L13 -26 M27 12 L27 -15 M44 -1 L44 -24 M11 -22 L25 -4 L41 -19 L52 -9 L66 -17 M3 30 L20 -11 L28 -7",
        0.5,
        "#0b1721cc",
      );
      seam("M12 29 L36 9 L39 9 L63 -11", 0.68, red ? "#e08154" : "#8ba9ba");
    }
    c.restore();
  }
  const x = [23, 29, 36][type],
    z = [-6, -2, -7][type];
  c.translate(-x, z);
  // A gull over a split disc, opposite the individual aircraft number.
  c.fillStyle = heavy ? "#85919a" : color;
  c.beginPath();
  c.arc(0, 0, 3.4, 0, Math.PI * 2);
  c.fill();
  path("M-4 1 L-1.1 .8 L0 0 L1.1 .8 L4 1 L0 -1.55Z", heavy ? ink : chalk);
  c.translate(2 * x, 0);
  c.scale(-0.85, -1);
  c.font = "bold 5px monospace";
  c.textAlign = "center";
  c.fillStyle = heavy ? "#96a3aa" : type === 1 ? ink : chalk;
  c.fillText(["207", "041", "09"][type], 0, 1.7);
}

// Flight deck artwork, painted once per WebGLRenderer rather than using
// overlapping strips of geometry. Bow is at the top of the sheet.
const deckTextures = new WeakMap<T.WebGLRenderer, T.CanvasTexture>();
export function deckPaint(renderer: T.WebGLRenderer) {
  const cached = deckTextures.get(renderer);
  if (cached) return cached;
  const page = document.createElement("canvas");
  page.width = 512;
  page.height = 1024;
  const c = page.getContext("2d")!;
  c.translate(256, 512);
  c.scale(-6.4, -5.12);
  c.fillStyle = "#62767c";
  c.fillRect(-40, -100, 80, 200);
  let state = 883;
  const rnd = () => (state = (state * 16807) % 2147483647) / 2147483647;
  for (let i = -4; i < 4; i++)
    for (let j = -6; j < 6; j++) {
      c.fillStyle = rnd() > 0.5 ? "#0b223112" : "#ffdcac0d";
      c.fillRect(i * 10, j * 18, 10, 18);
      c.strokeStyle = "#182e3866";
      c.lineWidth = 0.19;
      c.strokeRect(i * 10, j * 18, 10, 18);
    }
  const ivory = "#e6dec7",
    ink = "#293c46",
    rust = "#ed774c";
  function strip(x: number, z: number, w: number, h: number, color: string) {
    c.fillStyle = color;
    c.fillRect(x, z, w, h);
  }
  for (const s of [-1, 1]) {
    strip(s * 14, -92, 0.32, 185, ivory);
    strip(s * 12, 35, 0.45, 56, ink);
    strip(s * 12, 79, 0.65, 10, rust);
    for (let i = 0; i < 42; i++) strip(s * 13.1, i * 4 - 78, 0.32, 0.45, ink);
  }
  c.save();
  c.translate(-7, -92);
  c.rotate(0.084);
  strip(-8, 0, 16, 133, "#384d58");
  for (const s of [-1, 1]) strip(8 * s, 0, 0.42, 133, ivory);
  for (let i = 0; i < 26; i++) strip(-0.19, i * 5, 0.38, 2.8, ivory);
  for (let i = 0; i < 4; i++) strip(-7.7, 16 + i * 3.1, 15.4, 0.39, ink);
  for (let i = -5; i <= 5; i++) strip(i * 1.15, 2, 0.59, 6, ivory);
  c.restore();
  for (const x of [-6, 6]) {
    strip(x, 6, 0.46, 86, ink);
    strip(x + 0.7, 6, 0.22, 86, ivory);
    for (let j = 0; j < 8; j++) strip(x - 0.74, 66 + j * 3, 1.8, 0.36, ivory);
  }
  for (const z of [-83, 10]) {
    strip(10, z, 13, 18, ink);
    strip(10.4, z + 0.45, 12.2, 17.1, "#74878a");
    for (let i = 0; i < 7; i++) strip(10 + i * 1.92, z, 0.95, 0.62, rust);
  }
  c.save();
  c.scale(-1, -1);
  c.fillStyle = ivory;
  c.textAlign = "center";
  c.font = "bold 9px monospace";
  c.fillText("08", 0, -82);
  c.restore();
  for (let i = 0; i < 5400; i++)
    strip(
      rnd() * 68 - 34,
      rnd() * 196 - 98,
      0.15 + rnd() * 0.44,
      rnd() * 1.4,
      rnd() < 0.52 ? "#09192433" : "#fff2bc27",
    );
  const deck = new T.CanvasTexture(page);
  deck.colorSpace = T.SRGBColorSpace;
  deck.flipY = false;
  deckTextures.set(renderer, deck);
  return deck;
}
