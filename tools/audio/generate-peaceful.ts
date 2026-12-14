// Run from tidefront/ with Bun (Bun automatically reads .env.local for FAL_KEY).
import { createFalClient, ApiError } from "@fal-ai/client";
import { mkdir, writeFile } from "node:fs/promises";

const endpoint = "fal-ai/elevenlabs/music";
const outPath = "local-music/music-peaceful.mp3";

async function main() {
  const credentials = process.env.FAL_KEY;
  if (!credentials) throw new Error("Missing FAL_KEY (expected in .env.local or env)");
  if (await Bun.file(outPath).exists()) {
    console.log("Already exists:", outPath);
    return;
  }

  const client = createFalClient({ credentials });
  console.log("Generating 2-minute peaceful naval exploration theme via", endpoint);

  const { data, requestId } = await client.subscribe(endpoint, {
    input: {
      prompt:
        "Serene, peaceful naval strategy game exploration theme in A major and F# minor, 78 BPM, inspired by Civilization VI calm ocean exploration and Ace Combat hangar briefing music. Gentle warm felt piano, delicate harp arpeggios, soft lush chamber strings, occasional warm distant solo French horn and airy flute melody over a calm sunlit archipelago horizon. Steady, gentle, contemplative dynamics throughout, no sudden swells. Strictly instrumental, no percussion, no drums, no timpani, no trailer hits, no vocals, no choir. Smooth peaceful resolution.",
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
  await writeFile(outPath, bytes, { flag: "wx" });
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
