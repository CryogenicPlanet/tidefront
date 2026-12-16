import type { Layout } from "../../../schema";
import { WORLD_COLORS } from "./palette";

// The renderer also sees classic maps, which omit the layout field entirely.
// Use the original layout rather than the simulation's fallback rule for them.
export const chartLight = {
  classic: {
    sun: "#ffdfa9",
    sky: WORLD_COLORS.skyZenith,
    bounce: WORLD_COLORS.seaBounce,
    power: 3.65,
    id: 0,
  },
  fjords: {
    sun: "#fff1dc",
    sky: "#91b7e0",
    bounce: "#234465",
    power: 3.34,
    id: 1,
  },
  atolls: {
    sun: "#ffebc6",
    sky: "#61b9ea",
    bounce: "#155853",
    power: 3.8,
    id: 2,
  },
  canal: {
    sun: "#ffd398",
    sky: "#76a3c1",
    bounce: "#313c48",
    power: 3.85,
    id: 3,
  },
} satisfies Record<
  Layout | "classic",
  {
    sun: string;
    sky: string;
    bounce: string;
    power: number;
    id: number;
  }
>;

// Uniform branches keep a single program per material across maps. Only
// environment shaders use these pigments, never the fleet enamel or HUD.
export const climateShader = `
  uniform int uClimate;
  const int FJORDS=${chartLight.fjords.id};
  const int ATOLLS=${chartLight.atolls.id};
  const int LOCKS=${chartLight.canal.id};
`;
