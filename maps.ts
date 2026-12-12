export type Point = { x: number; z: number };
type MapSpec = {
  name: string;
  sites: [name: string, x: number, z: number][];
  links: [number, number][];
  owners: (-1 | 0 | 1)[];
};
export const map: MapSpec = {
  name: "Beacon Strait",
  sites: [
    ["West HQ", -31, 0],
    ["Harbor", -16, -10],
    ["Airfield", 0, -10],
    ["Northport", 16, -10],
    ["Wharf", -16, 10],
    ["Foundry", 0, 10],
    ["Bay", 16, 10],
    ["East HQ", 31, 0],
  ],
  links: [
    [0, 1],
    [0, 4],
    [1, 2],
    [2, 3],
    [3, 7],
    [4, 5],
    [5, 6],
    [6, 7],
    [2, 5],
  ],
  owners: [0, 0, -1, 1, 0, -1, 1, 1],
};
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
export const sites = map.sites.map(([name, x, z], id) => ({
  name,
  x,
  z,
  id,
  r: id === 0 || id === map.sites.length - 1 ? 8 : 6.7,
}));
export function ground(p: Point) {
  return (
    sites.some((s) => dist(s, p) < s.r - 0.3) ||
    map.links.some(([i, j]) => {
      const a = sites[i]!,
        b = sites[j]!,
        x = b.x - a.x,
        z = b.z - a.z,
        t = ((p.x - a.x) * x + (p.z - a.z) * z) / (x * x + z * z);
      return (
        t >= 0 &&
        t <= 1 &&
        Math.abs(x * (p.z - a.z) - z * (p.x - a.x)) < 1.85 * dist(a, b)
      );
    })
  );
}
