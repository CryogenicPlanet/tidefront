import { createRoot } from "react-dom/client";
import { MobileGate } from "../multiplayer/MobileGate";

function isMobileDevice() {
  // iPadOS can request a desktop page and identify as a Mac.
  return (
    /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(
      navigator.userAgent,
    ) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ||
    matchMedia("(pointer: coarse) and (hover: none)").matches
  );
}

const root = createRoot(document.getElementById("root")!);
if (isMobileDevice()) {
  root.render(<MobileGate />);
} else {
  void import("./App").then(({ App }) => root.render(<App />));
}
