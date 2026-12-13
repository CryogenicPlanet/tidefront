// Local solo experiments. Keep the room protocol and existing seeds stable.
export const formats = {
  domination: {
    title: "Archipelago Domination",
    goal: "Hold the star ports",
    rule: "Only supplied stars score. Each turn, 2★ earn 2 VP, 3★ earn 5 VP, 4★ earn 8 VP and 5★ earn 11 VP.",
  },
  crown: {
    title: "Crown Island",
    goal: "Hold the central island",
    rule: "The single gold port at the map center earns 10 VP each turn it is supplied. Lost turns pause your total.",
  },
  trade: {
    title: "Trading League",
    goal: "Grow a connected network",
    rule: "Each supplied port after your first earns 1 VP per turn. Star ports count just like any other port.",
  },
};
export type Format = keyof typeof formats;
export function localModes(host: string) {
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "127.0.0.1" ||
    host === "[::1]"
  );
}
export function experiment(params: URLSearchParams, host = "") {
  const rail = params.get("rail");
  const layout = params.get("layout"),
    format = params.get("format");
  return {
    rail: rail === "friendly" || rail === "pulse" ? rail : "standard",
    trials: params.get("trials") === "1",
    grand: params.get("size") === "grand",
    layout:
      layout === "canal" || layout === "atolls" || layout === "fjords"
        ? layout
        : undefined,
    format:
      localModes(host) && (format === "crown" || format === "trade")
        ? format
        : "domination",
  } as const;
}
