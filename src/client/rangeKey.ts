// Only annotate circles actually drawn by the overlay, including temporary
// targeting modes. Keep the key stable while the camera moves.
function label(d: DOMStringMap) {
  if (d.fleetRadius !== undefined) return "Fleet cover";
  if (d.cover !== undefined) return "Escort cover";
  if (d.emissions !== undefined) return "Enemy detects you";
  if (d.sight !== undefined || d.cityVision !== undefined) return "Vision";
  if (d.blockade !== undefined) return "Blockade";
  if (d.sonar) return d.sonar === "active" ? "Active sonar" : "Passive sonar";
  if (d.interceptorRange !== undefined) return "Air defense";
  if (d.coastal !== undefined) return "Coastal guns";
  if (d.patrolLimit !== undefined) return "From home";
  if (d.patrolPreview !== undefined || d.awacsVision !== undefined)
    return "AWACS vision";
  if (d.scout !== undefined) return "Flight range";
  if (d.railRange !== undefined) return "Railgun";
  if (d.logistics !== undefined) return "Ship support";
  if (d.repairZone !== undefined || d.yard !== undefined) return "Repair";
  if (d.cityRange)
    return d.cityRange === "battery"
      ? "City missile"
      : d.cityRange === "bomber"
        ? "Bomber"
        : "Air strike";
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
        const name = label(ring.dataset);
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
