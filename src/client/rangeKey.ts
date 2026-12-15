// Only annotate circles actually drawn by the overlay, including temporary
// targeting modes. Keep the key stable while the camera moves.
export const rangeRingLabels = {
  fleetRadius: "Fleet cover",
  cover: "Escort cover",
  emissions: "Enemy detects you",
  sight: "Vision",
  cityVision: "Vision",
  portSonar: "Port sonar",
  blockade: "Blockade",
  samCover: "Laser air cover",
  interceptorRange: "Air defense",
  coastal: "Coastal guns",
  patrolLimit: "From home",
  patrolPreview: "AWACS vision",
  awacsVision: "AWACS vision",
  scout: "Flight range",
  railRange: "Railgun",
  logistics: "Ship support",
  repairZone: "Repair",
  yard: "Repair",
  buoyFix: "Buoy fix",
  buoy: "Sonobuoy",
  droneSight: "Drone sight",
  droneRange: "ASW drone",
  droneLimit: "Drone tether",
} as const satisfies Record<string, string>;

export type RangeRingKey = keyof typeof rangeRingLabels;

export function rangeRingAttr(
  key: RangeRingKey | { readonly unlabelled: true },
): string {
  if (typeof key !== "string") return "";
  const kebab = key.replace(/[A-Z]/g, (ch) => "-" + ch.toLowerCase());
  return `data-${kebab}=""`;
}

export function rangeRingLabel(d: DOMStringMap): string | undefined {
  if (d.sonar) return d.sonar === "active" ? "Active sonar" : "Passive sonar";
  if (d.cityRange)
    return d.cityRange === "battery"
      ? "City missile"
      : d.cityRange === "bomber"
        ? "Bomber"
        : "Air strike";
  for (const key of Object.keys(rangeRingLabels) as RangeRingKey[]) {
    if (d[key] !== undefined) return rangeRingLabels[key];
  }
  return d.reach;
}

export function rangeKey(panel: HTMLElement, routes: HTMLElement) {
  let previous = "";
  let selected = "";
  function highlight(id: string) {
    selected = id;
    for (const ring of routes.querySelectorAll("[data-key-ring]")) {
      ring.classList.toggle(
        "litRange",
        ring.getAttribute("data-key-ring") === id,
      );
      ring.classList.toggle(
        "mutedRange",
        !!id && !ring.classList.contains("litRange"),
      );
    }
  }
  return (scale: number, enabled: boolean) => {
    const entries = new Map<
      string,
      { name: string; value: number; ink: string; dash: string }
    >();
    if (enabled)
      for (const ring of routes.querySelectorAll<SVGEllipseElement>(
        "ellipse[data-key-ring], ellipse[stroke]",
      )) {
        const name = rangeRingLabel(ring.dataset);
        if (!name) continue;
        const value =
          Math.round(
            (10 * Number(ring.getAttribute("rx"))) / (Math.sqrt(3) * scale),
          ) / 10;
        const ink = ring.getAttribute("stroke")!;
        const dash = ring.getAttribute("stroke-dasharray") || "none";
        const id = [name, value, ink, dash].join("/");
        ring.dataset.keyRing = id;
        entries.set(id, { name, value, ink, dash });
      }
    const key = [...entries.keys()].join("|");
    if (key === previous) {
      if (selected) highlight(selected);
      return;
    }
    previous = key;
    selected = "";
    panel.hidden = !key;
    panel.replaceChildren();
    for (const [id, { name, value, ink, dash }] of [...entries].sort(
      (a, b) => a[1].value - b[1].value,
    )) {
      const row = document.createElement("button");
      row.type = "button";
      row.innerHTML = `<svg width="24" height="8" aria-hidden="true"><path d="M0 4H24" stroke="${ink}" stroke-width="2.5" stroke-dasharray="${dash}"/></svg>${name}<strong>${value}</strong>`;
      row.setAttribute("aria-label", name + ", " + value + " hexes");
      row.onpointerenter = row.onfocus = () => highlight(id);
      row.onpointerleave = row.onblur = () => highlight("");
      panel.appendChild(row);
    }
  };
}
