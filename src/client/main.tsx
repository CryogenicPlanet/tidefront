import { useState } from "react";
import { createRoot } from "react-dom/client";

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

function DesktopNotice() {
  const [status, setStatus] = useState<"idle" | "copied" | "manual">("idle");
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href);
      setStatus("copied");
    } catch {
      setStatus("manual");
    }
  }
  return (
    <main className="fixed inset-0 grid overflow-y-auto bg-abyss px-6 py-8 font-sans text-foam">
      <div className="m-auto w-full max-w-sm">
        <img
          className="block h-auto w-full rounded-lg"
          src="/assets/tidefront-og.png"
          width="1200"
          height="630"
          alt="Tidefront"
        />
        <h1 className="mt-7 mb-3 font-display text-[38px] leading-none font-semibold">
          Open on desktop
        </h1>
        <p className="m-0 text-[15px] leading-relaxed text-mist">
          Tidefront requires a keyboard and mouse. Open this link on a laptop or
          desktop to play.
        </p>
        <button
          className="mt-6 h-12 w-full rounded-lg border-0 bg-brass font-sans text-[15px] font-semibold text-abyss"
          onClick={copyLink}
          aria-live="polite"
        >
          {status === "copied" ? "Link copied" : "Copy link"}
        </button>
        {status === "manual" && (
          <input
            aria-label="Link to copy"
            className="mt-3 w-full rounded-md border border-rule bg-hull p-3 text-base text-foam"
            readOnly
            value={location.href}
            onFocus={(event) => event.currentTarget.select()}
          />
        )}
      </div>
    </main>
  );
}

const root = createRoot(document.getElementById("root")!);
if (isMobileDevice()) {
  root.render(<DesktopNotice />);
} else {
  void import("./App").then(({ App }) => root.render(<App />));
}
