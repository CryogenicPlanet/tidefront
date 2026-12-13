import { useState } from "react";
import { portraitArt } from "./TitleArt";

/** Shown on phones and tablets: Tidefront needs a keyboard and mouse. */
export function MobileGate() {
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
    <main className="fixed inset-0 overflow-y-auto bg-ink font-sans text-ivory antialiased">
      <div className="relative h-[58svh] min-h-[300px] overflow-hidden bg-ink-deep">
        <img
          className="absolute inset-0 block size-full object-cover object-[50%_40%]"
          src={portraitArt}
          width="600"
          height="816"
          alt=""
          aria-hidden="true"
        />
        <span
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-[3px] bg-vermilion"
        />
        <p className="absolute top-5 left-5 flex items-center gap-3 font-display text-[26px] leading-none font-bold tracking-[0.08em] uppercase [text-shadow:0_1px_3px_#0d2230]">
          <span
            aria-hidden="true"
            lang="ja"
            className="grid size-8 place-items-center bg-vermilion font-serif text-[19px] text-ink [text-shadow:none]"
          >
            潮
          </span>
          Tidefront
        </p>
      </div>
      <div className="mx-auto w-full max-w-md px-6 pt-7 pb-10">
        <span className="font-display text-[13px] font-semibold tracking-[0.2em] text-vermilion uppercase">
          Turn-based naval strategy
        </span>
        <h1 className="mt-2 mb-3 font-display text-[48px] leading-[0.9] font-bold uppercase">
          Open on desktop
        </h1>
        <p className="m-0 text-[15px] leading-relaxed text-ivory/80">
          Tidefront requires a keyboard and mouse. Open this link on a laptop or
          desktop to play.
        </p>
        <button
          className="mt-7 h-13 w-full cursor-pointer rounded-none border-0 bg-vermilion font-display text-[20px] font-bold tracking-[0.08em] text-ink uppercase"
          onClick={copyLink}
          aria-live="polite"
        >
          {status === "copied" ? "Link copied" : "Copy link"}
        </button>
        {status === "manual" && (
          <input
            aria-label="Link to copy"
            className="mt-3 w-full border border-ivory/20 bg-ink-deep p-3 text-base text-ivory"
            readOnly
            value={location.href}
            onFocus={(event) => event.currentTarget.select()}
          />
        )}
      </div>
    </main>
  );
}
