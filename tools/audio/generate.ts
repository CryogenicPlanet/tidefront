// Run from the repository root with Bun. Only finished audio ships to browsers.
import { createFalClient, ApiError } from "@fal-ai/client";
import { mkdir, writeFile } from "node:fs/promises";

const endpoint = "fal-ai/elevenlabs/sound-effects/v2";
const cues: Record<string, [number, string]> = {
  "engine-capital": [
    8,
    "Continuous sound of a huge ocean liner from outside, deep smooth marine turbine drone, subtle resonant metal vibration and slow pulsing propeller thrum. Constant low idle, no horns, no events, seamless ambience",
  ],
  "engine-escort": [
    8,
    "Steady marine diesel engines of a small fast workboat idling, distinct rhythmic muted mechanical chug and soft gearbox whir, a little water burble, constant speed and perspective, no acceleration or horns",
  ],
  "engine-sub": [
    8,
    "Underwater electric motor hum on a quiet research submersible, softly beating low propeller pulses, delicate fizz of bubbles, muffled by deep water. Subtle and steady, no pings or music",
  ],
  "engine-flight": [
    8,
    "Steady cruising jet aircraft engines heard from outside at a fixed distance, airy turbine hiss over a broad soft low roar, no flyby, no takeoff, no pitch sweep, seamless constant flight ambience",
  ],
  "engine-armor": [
    8,
    "A heavy tracked tractor engine idling outdoors at a steady low RPM, textured diesel clatter over a warm low rumble, subtle metallic rattle. Even continuous loop, no revving or starting",
  ],
  charge: [
    2,
    "Anime electromagnetic energy charging up, turbine whine rising continuously in pitch, crackling high voltage, increasing frantic intensity ending at maximum tension without firing",
  ],
  compress: [
    1,
    "Sudden reverse cinematic vacuum sucking all air inward into a sharp cutoff, supernatural tension",
  ],
  discharge: [
    3,
    "Single enormous instantaneous anime sci-fi rail cannon blast, shattering metallic KRAK and gigantic sub bass punch with a searing electrical scream, thunder rolling away",
  ],
  beam: [
    1.4,
    "A supersonic bolt of energy shrieks past from left to right, razor sharp whip and ripping fabric of air, classic Japanese mecha anime",
  ],
  cooldown: [
    4,
    "Huge sci-fi electromagnetic machine powers down, resonant descending pitch glissando, cooling hiss and metallic echoes dissipate across the sea",
  ],
  boom: [
    2.8,
    "Supersonic jet sonic boom, sudden double thundercrack at the start with tremendous low frequency shock, rolling thunder tail across open ocean",
  ],
  mach: [
    3,
    "High speed fighter jet ripping past camera, piercing turbine scream bending sharply lower with doppler, rushing wind receding rapidly",
  ],
  wind: [
    2,
    "Violent rush of turbulent wind and compressed air ripping by in a single burst",
  ],
  stealth: [
    6,
    "Eerie extremely quiet futuristic electric vehicle passing overhead, deep soft smooth electric motor hum with ghostly high singing overtones drifting down in pitch, serene",
  ],
  wing: [
    5,
    "Silky wind whispering over a glider wing, subtle smooth air displacement as it glides silently overhead",
  ],
  drop: [
    1.8,
    "Muted mechanical knock followed by a deep turbulent rush of air, non-tonal, no whistle or pitch bend",
  ],
  destroyer: [
    1.6,
    "Single anime naval turret gunshot, instantly punches with a hard sharp metallic crack, deep cannon thud and heavy recoil mechanism clanks, short open air echo",
  ],
  frigate: [
    1.1,
    "One quick sharp small deck cannon shot, snappy metallic pop and light mechanical cycling",
  ],
  secondary: [
    2,
    "One huge naval gun report, concussive bass drum thud, heavy steel mechanism slams back and forth, fading echo",
  ],
  aa: [
    1.2,
    "Short controlled burst of defensive autocannon fire, staccato rattling percussion, crisp and distant",
  ],
  breakup: [
    1.5,
    "Small midair interception explosion, sharp snap and glittering fragments whizzing apart",
  ],
  underwater: [
    2,
    "Deep muffled underwater detonation followed by bubbling fizz",
  ],
  coast: [
    2.5,
    "Single distant cannon blast echoing over rocky cliffs and ocean, long airy decay",
  ],
  tank: [
    1.4,
    "One punchy tank cannon shot and short mechanical recoil clank on dry land",
  ],
  catapult: [
    3,
    "Aircraft carrier catapult launch, heavy mechanical snap and jet turbine surges forward into a rapidly receding roar",
  ],
  runway: [
    4,
    "Jet engine smoothly spooling up to full power and accelerating away on runway",
  ],
  arrest: [
    2,
    "Aircraft carrier landing, brief wheel chirp, steel cable catches with a heavy metallic twang, turbine rapidly decelerates",
  ],
  touchdown: [
    2.5,
    "Jet wheels touch asphalt with a short tire squeal followed by rolling rumble and descending turbine hiss",
  ],
  strafe: [
    1.1,
    "Jet fighter cannon firing one short rapid BRRRT burst, stuttering metallic texture",
  ],
  awacs: [
    5,
    "Steady low heavy four engine transport jet drone, distant turbine hum, gentle wind",
  ],
  shell: [
    1.4,
    "Sharp steel hull hit, ringing metal shattering with a small explosive pop",
  ],
  bomb: [
    4,
    "Massive aerial bomb impact, single colossal bass laden explosion immediately then long rolling secondary rumbles and fine crackling debris",
  ],
  fall: [
    2.8,
    "Damaged jet engine sputters, screaming downward pitch as aircraft spirals away trailing fire",
  ],
  implode: [
    3,
    "Deep ocean submarine implosion, groaning steel crushed suddenly into an eerie hollow boom and bubbles",
  ],
  fire: [
    6,
    "Quiet crackling wreckage fire and occasional small pops in the breeze",
  ],
  wake: [
    6,
    "Boat moving steadily, soft low diesel rumble beneath water splashing in a foaming wake",
  ],
  sonar: [
    2.6,
    "One lonely clear submarine sonar ping, pure bell tone echoing into the deep",
  ],
  missile: [
    2,
    "Single cinematic sci-fi missile launch, short metal clunk into a fierce rising jet hiss racing away, crisp attack and fast fade",
  ],
  "missile-flash": [
    2.5,
    "Vintage Japanese mecha anime, one outrageous supersonic missile launch. K-CHANG! A razor sharp metallic snap instantly leaps into a screaming upward electronic pitch bend, riding a bright ripping rocket whoosh. Streaks away into the distance with a descending whistle and short shimmering metallic echo. Punchy hand-crafted analog sci-fi cartoon Foley",
  ],
  "missile-thunder": [
    3.2,
    "One colossal cinematic anime missile liftoff. A split second of air sucking inward, then a crushing bass punch and a vicious wide ripping rocket exhaust roar, like fabric tearing in slow motion. A piercing turbine shriek rockets away over deep rolling echoes across the ocean. Dramatic exaggerated dynamics, one launch only",
  ],
  torpedo: [
    1.8,
    "Underwater torpedo launch, a low pneumatic thump immediately followed by a rushing stream of fizzy bubbles, submerged perspective",
  ],
  splash: [
    3,
    "A tremendous underwater explosion, immediate deep muffled impact, a towering splash of water then a broad rain of droplets falling back on the sea",
  ],
  impact: [
    1.7,
    "One punchy naval arcade game explosion, sharp instant crack, warm deep boom and short metallic debris tail",
  ],
  heavy: [
    3,
    "A single massive stylized cinematic explosion, hard transient at the start, powerful low bass thud with rolling thunder and crackling debris fading away",
  ],
  rail: [
    2.5,
    "Futuristic anime railgun, a very short electric rising charge for a third of a second, then a deafening sharp electric thunderclap, tearing air and a resonant metallic echo",
  ],
  gun: [
    0.85,
    "One short stylized naval cannon report, deep tight punch then snappy mechanical metallic clank and quick decay",
  ],
  jet: [
    2.6,
    "Single fast jet aircraft flyby across open ocean, rapidly approaching turbine whine and deep rushing Doppler whoosh receding",
  ],
  sink: [
    3.6,
    "Large ship sinking in an animated film, steel hull slowly groans and creaks over a churning rush of seawater and bubbling foam",
  ],
  sea: [
    10,
    "Quiet gentle ocean waves lapping against a boat, airy sea breeze and soft shifting water, tranquil open sea ambience, no birds",
  ],
};
const dir = "social/assets/sfx";
const auditions = "../.art-previews/tidefront/audio";
export async function generate(name: string) {
  const credentials = process.env.FAL_KEY;
  if (!credentials) throw Error("Missing server-side FAL_KEY");
  if (!Object.hasOwn(cues, name)) throw Error("Unknown cue");
  const folder = name.startsWith("missile-") ? auditions : dir;
  const path = folder + "/" + name + ".mp3";
  if (await Bun.file(path).exists()) return;
  const [duration_seconds, prompt] = cues[name];
  // Prevent the SDK from retrying an ambiguous billable POST.
  let sent = false;
  const client = createFalClient({
    credentials,
    fetch: Object.assign(
      async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
        if (sent) throw new Error("Submission already attempted");
        sent = true;
        return fetch(url, { ...init, redirect: "error" });
      },
      { preconnect: fetch.preconnect },
    ),
  });
  const { data, requestId } = await client.run(endpoint, {
    input: {
      text:
        prompt + ". Isolated stereo game sound effect, no music, no voices.",
      duration_seconds,
      loop: name.startsWith("engine-") || ["sea", "wake", "fire", "awacs"].includes(name),
      output_format: "mp3_44100_128",
    },
    abortSignal: AbortSignal.timeout(90000),
  });
  console.log(name, requestId);
  const url = new URL(data.audio.url);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".fal.media"))
    throw Error("Unexpected audio host");
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw Error("Download failed");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (
    bytes.length < 512 ||
    !(bytes[0] === 255 || new TextDecoder().decode(bytes.slice(0, 3)) === "ID3")
  )
    throw Error("Invalid MP3");
  await mkdir(folder, { recursive: true });
  await writeFile(path, bytes, { flag: "wx" });
}
if (import.meta.main) {
  const names = process.argv.slice(2);
  if (!names.length)
    console.log("Choose sound(s):", Object.keys(cues).join(" "));
  for (const name of names)
    try {
      await generate(name);
    } catch (e) {
      console.error(
        "Stopped at",
        name,
        e instanceof ApiError
          ? [e.status, e.requestId, e.message]
          : e instanceof Error
            ? e.message
            : "Unknown error",
      );
      process.exitCode = 1;
      break;
    }
}
