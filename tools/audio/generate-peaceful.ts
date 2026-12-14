// Run from tidefront/ with Bun (Bun automatically reads .env.local for FAL_KEY).
import { createFalClient, ApiError } from "@fal-ai/client";
import { mkdir, writeFile } from "node:fs/promises";

const endpoint = "fal-ai/elevenlabs/music";
const outPath = "local-music/music-peaceful.mp3";

async function main() {
  const credentials = process.env.FAL_KEY;
  if (!credentials) throw new Error("Missing FAL_KEY (expected in .env.local or env)");
  const force = process.argv.includes("--force");
  if (!force && (await Bun.file(outPath).exists())) {
    console.log("Already exists (pass --force to regenerate):", outPath);
    return;
  }

  const client = createFalClient({ credentials });
  console.log("Generating 2-minute c-horizon calm naval theme via", endpoint);

  const { data, requestId } = await client.subscribe(endpoint, {
    input: {
      prompt:
        "Calm dawn aircraft carrier flight deck and naval briefing theme in A major and F# minor, 78 BPM, sleek modern Japanese orchestral-electronic flight-sim game soundtrack. Shimmering clean electric guitar harmonics and arpeggios with subtle stereo delay, expansive lush modern orchestral strings, warm noble distant French horn and airy brass pads, gentle glowing analog synth atmosphere and soft deep bass warmth. Evolving peacefully across calm phrases like an early-morning fleet staging over misty ocean islands—poised, sleek, heroic yet serene. Strictly instrumental, no flute, no folk instruments, no heavy drums or war percussion, no trailer hits, no vocals, no choir, steady calm volume throughout, resolving peacefully.",
      music_length_ms: 120000,
      force_instrumental: true,
    },
    logs: true,
    onQueueUpdate(update) {
      if (update.status === "IN_PROGRESS") {
        console.log("Generation in progress...");
      }
    },
  });

  console.log("Request ID:", requestId);
  const audioUrl = (data as { audio?: { url?: string } })?.audio?.url;
  if (!audioUrl) throw new Error("No audio URL returned from fal");
  const url = new URL(audioUrl);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".fal.media")) {
    throw new Error("Unexpected audio host: " + url.hostname);
  }
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error("Download failed: " + response.status);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length < 4096) throw new Error("Downloaded audio unexpectedly small");

  await mkdir("local-music", { recursive: true });
  await writeFile(outPath, bytes);
  console.log("Saved", outPath, `(${(bytes.length / 1024).toFixed(1)} KB)`);
}

main().catch((e) => {
  console.error(
    e instanceof ApiError
      ? [e.status, e.requestId, e.message]
      : e instanceof Error
        ? e.message
        : e,
  );
  process.exit(1);
});
