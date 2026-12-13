import { createRoot } from "react-dom/client";
import { CopyLink, MobileGate } from "../multiplayer/MobileGate";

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
  const query = new URLSearchParams(location.search);
  const mobileHome = location.pathname !== "/islands.html" &&
    !["duel", "mission", "navy"].some((key) => query.has(key));
  const renderMobile = async () => {
    if (!mobileHome || location.hash) {
      document.body.classList.remove("duel");
      root.render(<MobileGate key={location.hash} />);
      return;
    }
    const { Landing } = await import("../multiplayer/lobby");
    if (location.hash) return;
    document.body.classList.add("duel");
    root.render(
      <Landing panel={
        <div>
          <h2 className="m-0 font-serif text-2xl font-normal">Play on desktop</h2>
          <p className="mt-2 text-sm leading-relaxed text-parch/75">
            Copy the link to play solo or invite a friend on a computer with a keyboard and mouse.
          </p>
          <CopyLink />
        </div>
      } />
    );
  };
  window.addEventListener("hashchange", renderMobile);
  void renderMobile();
} else {
  void import("./App").then(({ App }) => root.render(<App />));
}
