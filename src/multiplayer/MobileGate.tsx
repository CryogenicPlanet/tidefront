import { useState } from "react";
import { portraitShot } from "./GameArt";

/** Shown on phones and tablets: Tidefront needs a keyboard and mouse. */
export function MobileGate() {
  return (
    <main className="fixed inset-0 overflow-y-auto bg-sea font-sans text-parch antialiased">
      <div className="p-2">
        <div className="relative h-[56svh] min-h-[300px] overflow-hidden rounded-xl border border-parch/12 bg-sea-deep">
          <img
            className="absolute inset-0 block size-full object-cover object-[50%_40%]"
            src={portraitShot}
            width="600"
            height="816"
            alt=""
            aria-hidden="true"
          />
          <span
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-b from-sea-deep/70 via-transparent to-transparent"
          />
          <p className="absolute top-5 left-5 m-0 flex items-center gap-2.5 font-serif text-[24px] leading-none">
            <svg aria-hidden="true" viewBox="0 0 20 22" className="h-[22px] w-5 fill-star">
              <path d="M10 0l10 5.5v11L10 22 0 16.5v-11z" />
            </svg>
            Tidefront
          </p>
        </div>
      </div>
      <div className="mx-auto w-full max-w-md px-6 pt-6 pb-10">
        <h1 className="m-0 mb-3 font-serif text-[44px] leading-[1] font-light tracking-[-0.02em]">
          Open on desktop
        </h1>
        <p className="m-0 text-[15px] leading-relaxed text-parch/80">
          Tidefront needs a keyboard and mouse. Open this link on a laptop or
          desktop to play.
        </p>
        <CopyLink />
      </div>
    </main>
  );
}

export function CopyLink() {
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
    <>
        <button
          className="cmd mt-4 h-12 w-full cursor-pointer"
          onClick={copyLink}
          aria-live="polite"
        >
          {status === "copied" ? "Link copied" : "Copy link"}
        </button>
        {status === "manual" && (
          <input
            aria-label="Link to copy"
            className="mt-3 w-full rounded-md border border-parch/20 bg-sea-deep p-3 text-base text-parch"
            readOnly
            value={location.href}
            onFocus={(event) => event.currentTarget.select()}
          />
        )}
    </>
  );
}
