#!/usr/bin/env python3
"""Build Tidefront's studio-clean music cues, guard-padded segment pools, and ocean bed.

Zero stem separation, zero hard clipping before scaling, zero alimiter auto-leveling.
Every looping asset is encoded with 0.5s guard audio before and after the loop region,
decoded back to verify exact interior loopStart/loopEnd offsets and minimal seam jump,
and measured with EBU R128 so the runtime mix calibrates gain precisely in dB.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "local-music" / "music-base.mp3"
PEACEFUL_SOURCE = ROOT / "local-music" / "music-peaceful.mp3"
SEA_SOURCE = ROOT / "social" / "assets" / "sfx" / "sea.mp3"
OUT_DIR = ROOT / "social" / "assets" / "music"
MANIFEST_TS = ROOT / "src" / "client" / "music-manifest.ts"

SR = 44100
BPM = 155.0
BEATS_PER_BAR = 4
BEAT_SEC = 60.0 / BPM
BAR_SEC = BEATS_PER_BAR * BEAT_SEC
GUARD_SEC = 0.50


def snap_bar(t: float, bar_phase: float) -> float:
    return bar_phase + round((t - bar_phase) / BAR_SEC) * BAR_SEC


def decode_audio(path: Path, sr: int = SR) -> np.ndarray:
    if not path.exists():
        sys.exit(f"Missing source audio: {path}")
    tmp = OUT_DIR / f"_{path.stem}.tmp.wav"
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-i",
            str(path),
            "-ar",
            str(sr),
            "-ac",
            "2",
            "-c:a",
            "pcm_f32le",
            str(tmp),
        ],
        check=True,
    )
    data, _ = sf.read(tmp, dtype="float32", always_2d=True)
    tmp.unlink(missing_ok=True)
    return data


def measure_ebur128(path: Path) -> tuple[float, float, float]:
    proc = subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "info",
            "-i",
            str(path),
            "-af",
            "ebur128=peak=true",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    i_m = re.findall(r"I:\s+(-?\d+\.\d+)\s+LUFS", proc.stderr)
    lra_m = re.findall(r"LRA:\s+(-?\d+\.\d+)\s+LU", proc.stderr)
    pk_m = re.findall(r"Peak:\s+(-?\d+\.\d+)\s+dBFS", proc.stderr)
    return (
        float(i_m[-1]) if i_m else -18.0,
        float(lra_m[-1]) if lra_m else 0.0,
        float(pk_m[-1]) if pk_m else -1.0,
    )


def equal_power_loop(
    audio: np.ndarray, start_s: float, duration_s: float, xfade_s: float = 0.35
) -> tuple[np.ndarray, np.ndarray]:
    """Return (loop_core, guarded_audio) where guarded_audio has GUARD_SEC before and after."""
    n = int(round(duration_s * SR))
    g = int(round(GUARD_SEC * SR))
    s0 = int(round(start_s * SR))
    xf = min(int(round(xfade_s * SR)), s0, n // 4)

    core = audio[s0 : s0 + n].copy()
    pre = audio[s0 - xf : s0]
    t = np.linspace(0.0, 0.5 * np.pi, xf, dtype=np.float32)[:, None]
    core[-xf:] = core[-xf:] * np.cos(t) + pre * np.sin(t)

    # Guard before loopStart is the tail of core (continuous into sample 0);
    # guard after loopEnd is the head of core (continuous past sample n-1).
    guarded = np.vstack([core[-g:], core, core[:g]])
    return core, guarded


def oneshot(
    audio: np.ndarray,
    start_s: float,
    duration_s: float,
    fade_in_s: float,
    fade_out_s: float,
) -> np.ndarray:
    s0 = int(round(start_s * SR))
    n = min(int(round(duration_s * SR)), len(audio) - s0)
    out = audio[s0 : s0 + n].copy()
    fi = min(int(round(fade_in_s * SR)), n // 2)
    fo = min(int(round(fade_out_s * SR)), n // 2)
    if fi > 0:
        out[:fi] *= np.sin(np.linspace(0.0, 0.5 * np.pi, fi, dtype=np.float32))[:, None]
    if fo > 0:
        out[-fo:] *= np.cos(np.linspace(0.0, 0.5 * np.pi, fo, dtype=np.float32))[:, None]
    return out


def build_ocean_bed(sea: np.ndarray, total_s: float = 44.0) -> tuple[np.ndarray, np.ndarray]:
    """Overlap-add four offset grains of sea.mp3 with smooth crossfades for steady ocean foam."""
    grain_n = len(sea)
    # Remove any DC offset and normalize softly before overlap-add
    base = sea - np.mean(sea, axis=0, keepdims=True)
    # Build two decorrelated staggered layers so wave peaks never line up into 19 dB swings
    n = int(round(total_s * SR))
    out = np.zeros((n, 2), dtype=np.float32)
    offsets = [0.0, 0.27, 0.53, 0.79]
    xf = int(round(2.0 * SR))
    win = np.ones(grain_n, dtype=np.float32)
    win[:xf] = np.sin(np.linspace(0.0, 0.5 * np.pi, xf, dtype=np.float32))
    win[-xf:] = np.cos(np.linspace(0.0, 0.5 * np.pi, xf, dtype=np.float32))

    step = grain_n - xf
    for layer_idx, frac in enumerate(offsets):
        # Swap L/R on odd layers for wider stereo image
        src = base[:, ::-1] if layer_idx % 2 == 1 else base
        shift = int(round(frac * grain_n))
        pos = -shift
        while pos < n + grain_n:
            g_start = max(0, -pos)
            g_end = min(grain_n, n - pos)
            if g_end > g_start:
                out[pos + g_start : pos + g_end] += (
                    src[g_start:g_end] * win[g_start:g_end, None] * 0.55
                )
            pos += step

    # Seamless loop wrap on the finished 44s bed
    wrap = int(round(2.5 * SR))
    t = np.linspace(0.0, 0.5 * np.pi, wrap, dtype=np.float32)[:, None]
    core = out[:-wrap].copy()
    core[-wrap:] = core[-wrap:] * np.cos(t) + out[-wrap:] * np.sin(t)
    g = int(round(GUARD_SEC * SR))
    guarded = np.vstack([core[-g:], core, core[:g]])
    return core, guarded


def encode_asset(
    audio: np.ndarray,
    out_path: Path,
    target_lufs: float,
    loop_duration: float | None = None,
    af_pre: str = "",
    bitrate: str = "128k",
) -> dict:
    """Encode clean float PCM -> leveled MP3 with zero auto-leveling or uncompensated limiter latency."""
    raw_wav = out_path.with_suffix(".raw.wav")
    pre_wav = out_path.with_suffix(".pre.wav")
    # Preserve full floating-point headroom (never hard-clip before scaling!).
    sf.write(raw_wav, audio.astype(np.float32), SR, subtype="FLOAT")

    if af_pre:
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-i",
                str(raw_wav),
                "-af",
                af_pre,
                "-c:a",
                "pcm_f32le",
                str(pre_wav),
            ],
            check=True,
        )
        raw_wav.unlink(missing_ok=True)
    else:
        raw_wav.rename(pre_wav)

    # Measure integrated LUFS strictly on the core region (excluding guards) if looping
    if loop_duration is not None:
        pre_data, _ = sf.read(pre_wav, dtype="float32", always_2d=True)
        g = int(round(GUARD_SEC * SR))
        n_core = int(round(loop_duration * SR))
        core_wav = out_path.with_suffix(".core.wav")
        sf.write(core_wav, pre_data[g : g + n_core], SR, subtype="FLOAT")
        measured, _, _ = measure_ebur128(core_wav)
        core_wav.unlink(missing_ok=True)
    else:
        measured, _, _ = measure_ebur128(pre_wav)

    gain_db = target_lufs - measured
    pre_data, _ = sf.read(pre_wav, dtype="float32", always_2d=True)
    pre_wav.unlink(missing_ok=True)

    scaled = pre_data * float(10.0 ** (gain_db / 20.0))
    peak = float(np.max(np.abs(scaled)))
    # Keep true peaks safely below -1.5 dBFS without an auto-leveling limiter;
    # if a stray transient exceeds 0.84, apply transparent peak-only attenuation.
    if peak > 0.84:
        scaled = scaled * (0.84 / peak)

    final_wav = out_path.with_suffix(".final.wav")
    sf.write(final_wav, scaled.astype(np.float32), SR, subtype="FLOAT")
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-i",
            str(final_wav),
            "-c:a",
            "libmp3lame",
            "-b:a",
            bitrate,
            "-ar",
            str(SR),
            "-ac",
            "2",
            str(out_path),
        ],
        check=True,
    )
    final_wav.unlink(missing_ok=True)

    final_lufs, final_lra, final_peak = measure_ebur128(out_path)
    decoded = decode_audio(out_path)

    loop_start = 0.0
    loop_end = round(len(decoded) / SR, 6)
    seam_note = ""
    if loop_duration is not None:
        # Cross-correlate decoded guard-padded audio with scaled reference to find
        # exact sub-millisecond interior loopStart after LAME encoder framing.
        g = int(round(GUARD_SEC * SR))
        ref = scaled[g : g + int(0.4 * SR)].mean(axis=1)
        search_lo = max(0, g - int(0.06 * SR))
        search_hi = min(len(decoded) - len(ref), g + int(0.06 * SR))
        dec_mono = decoded.mean(axis=1)
        best_pos = g
        best_corr = -1e18
        for pos in range(search_lo, search_hi + 1):
            seg = dec_mono[pos : pos + len(ref)]
            c = float(np.dot(seg, ref))
            if c > best_corr:
                best_corr = c
                best_pos = pos
        n_core = int(round(loop_duration * SR))
        end_pos = min(len(decoded) - 1, best_pos + n_core)
        seam_jump = float(np.max(np.abs(decoded[end_pos - 1] - decoded[best_pos])))
        loop_start = round(best_pos / SR, 6)
        loop_end = round(end_pos / SR, 6)
        seam_note = f" | seam={seam_jump:.4f} [{loop_start:.3f}..{loop_end:.3f}s]"

    size_kb = out_path.stat().st_size / 1024.0
    dur = loop_duration if loop_duration is not None else len(decoded) / SR
    print(
        f"  {out_path.name:18s} | {dur:5.2f}s | {final_lufs:5.1f} LUFS (LRA {final_lra:4.1f}, pk {final_peak:+4.1f}) | {size_kb:5.1f} KB{seam_note}"
    )
    return {
        "duration": round(dur, 6),
        "loopStart": loop_start,
        "loopEnd": loop_end,
        "lufs": round(final_lufs, 2),
        "sizeBytes": out_path.stat().st_size,
    }


def main() -> None:
    audio = decode_audio(SOURCE)
    peaceful = decode_audio(PEACEFUL_SOURCE)
    sea = decode_audio(SEA_SOURCE)

    # Clean old superseded assets
    for stale in [
        "opening.mp3",
        "planning.mp3",
        "tension.mp3",
        "battle.mp3",
        "climax.mp3",
        "ambient.mp3",
        "bed.mp3",
        "tactical.mp3",
        "combat.mp3",
        "hero.mp3",
        "stinger-commit.mp3",
        "stinger-event.mp3",
    ]:
        (OUT_DIR / stale).unlink(missing_ok=True)

    encoded: dict[str, dict] = {}
    print("Building guard-padded music cues, peaceful exploration theme, and steady ocean bed:")

    # 0. Steady ocean foam bed (eliminates 19 dB wave splashes & tanh clipping)
    _, ocean_guarded = build_ocean_bed(sea, total_s=44.0)
    ocean_core_dur = 41.5
    encoded["ocean-bed"] = encode_asset(
        ocean_guarded,
        OUT_DIR / "ocean-bed.mp3",
        target_lufs=-24.0,
        loop_duration=ocean_core_dur,
        af_pre="acompressor=threshold=-30dB:ratio=3:attack=35:release=350",
        bitrate="128k",
    )

    # 1. Peaceful exploration theme (2-minute sunlit A-major / F#-minor electric guitar, strings & distant horn).
    # Gently level internal dynamics so the quiet opening guitar arpeggio stays audible over ocean waves
    # without the middle string swell jumping louder.
    mono_p = np.abs(peaceful).max(axis=1)
    active_idx = np.where(mono_p > 1e-4)[0]
    p_start = max(0, int(active_idx[0]) - int(0.05 * SR)) if len(active_idx) else 0
    p_end = min(len(peaceful), int(active_idx[-1]) + int(0.4 * SR)) if len(active_idx) else len(peaceful)
    peace_clip = oneshot(peaceful, p_start / SR, (p_end - p_start) / SR, fade_in_s=0.12, fade_out_s=1.2)
    encoded["peaceful"] = encode_asset(
        peace_clip,
        OUT_DIR / "peaceful.mp3",
        target_lufs=-19.0,
        af_pre="acompressor=threshold=-22dB:ratio=2.4:attack=60:release=400:makeup=2dB",
        bitrate="128k",
    )

    # 2. Contact (one-shot on first enemy sighting, Turn >= 2: 16 bars dark tension, sub-bass tamed)
    contact_start = snap_bar(0.01, 0.0058)
    contact_dur = 16 * BAR_SEC
    contact_clip = oneshot(audio, max(0.0, contact_start), contact_dur, fade_in_s=1.8, fade_out_s=2.4)
    encoded["contact"] = encode_asset(
        contact_clip,
        OUT_DIR / "contact.mp3",
        target_lufs=-19.0,
        af_pre="lowshelf=f=120:g=-5",
    )

    # 3. Call to arms (one-shot on first real exchange of fire: 16 bars noble French horns)
    cta_start = snap_bar(24.785, 0.0058)
    cta_dur = 16 * BAR_SEC
    cta_clip = oneshot(audio, cta_start, cta_dur, fade_in_s=1.6, fade_out_s=1.8)
    encoded["call-to-arms"] = encode_asset(
        cta_clip,
        OUT_DIR / "call-to-arms.mp3",
        target_lufs=-18.0,
    )

    # 4. Operations pool (wartime planning turns: A-major orchestral march, bar_ph = 0.0097s)
    ops_start_1 = snap_bar(114.98, 0.0097)
    ops_dur = 16 * BAR_SEC
    ops_start_2 = ops_start_1 + ops_dur
    _, ops1_g = equal_power_loop(audio, ops_start_1, ops_dur, xfade_s=0.35)
    _, ops2_g = equal_power_loop(audio, ops_start_2, ops_dur, xfade_s=0.35)
    encoded["ops-1"] = encode_asset(ops1_g, OUT_DIR / "ops-1.mp3", target_lufs=-18.0, loop_duration=ops_dur)
    encoded["ops-2"] = encode_asset(ops2_g, OUT_DIR / "ops-2.mp3", target_lufs=-18.0, loop_duration=ops_dur)

    # 5. Battle pool (active combat: F#-minor instrumental action bridge, bar_ph = 0.3987s)
    # Two contiguous 18-bar halves whose 36-bar combined wrap has 0.9935 chroma match.
    bat_start_1 = snap_bar(223.37, 0.3987)
    bat_dur = 18 * BAR_SEC
    bat_start_2 = bat_start_1 + bat_dur
    _, bat1_g = equal_power_loop(audio, bat_start_1, bat_dur, xfade_s=0.35)
    _, bat2_g = equal_power_loop(audio, bat_start_2, bat_dur, xfade_s=0.35)
    encoded["battle-1"] = encode_asset(bat1_g, OUT_DIR / "battle-1.mp3", target_lufs=-17.0, loop_duration=bat_dur)
    encoded["battle-2"] = encode_asset(bat2_g, OUT_DIR / "battle-2.mp3", target_lufs=-17.0, loop_duration=bat_dur)

    # 6. Climax pool (earned operatic choir: Chorus 1 & Chorus 2, alternated, 150s cooldown)
    cl1_start = snap_bar(165.30, 0.0097)
    cl2_start = snap_bar(284.53, 0.3994)
    cl_dur = 32 * BAR_SEC
    _, cl1_g = equal_power_loop(audio, cl1_start, cl_dur, xfade_s=0.40)
    _, cl2_g = equal_power_loop(audio, cl2_start, cl_dur, xfade_s=0.40)
    encoded["climax-1"] = encode_asset(cl1_g, OUT_DIR / "climax-1.mp3", target_lufs=-16.5, loop_duration=cl_dur)
    encoded["climax-2"] = encode_asset(cl2_g, OUT_DIR / "climax-2.mp3", target_lufs=-16.5, loop_duration=cl_dur)

    # 7. Resolution codas (played once on match end)
    vic_start = snap_bar(334.85, 0.3994)
    vic_clip = oneshot(audio, vic_start, 25.0, fade_in_s=0.6, fade_out_s=1.8)
    encoded["coda-victory"] = encode_asset(vic_clip, OUT_DIR / "coda-victory.mp3", target_lufs=-18.0)

    def_clip = oneshot(audio, 347.8, 12.2, fade_in_s=0.9, fade_out_s=2.2)
    encoded["coda-defeat"] = encode_asset(
        def_clip,
        OUT_DIR / "coda-defeat.mp3",
        target_lufs=-20.5,
        af_pre="highpass=f=60",
    )

    total_kb = sum(v["sizeBytes"] for v in encoded.values()) / 1024.0
    print(f"Total audio pack size: {total_kb:.1f} KB ({total_kb/1024:.2f} MB)")

    manifest_source = f"""// Auto-generated by tools/audio/build-music.py from local-music/music-base.mp3 & sea.mp3.
export const musicManifest = {{
  bpm: {BPM},
  beatsPerBar: {BEATS_PER_BAR},
  barDuration: {round(BAR_SEC, 6)},
  baseUrl: "/assets/music/",
  tracks: {json.dumps(encoded, indent=2)},
}} as const;

export type MusicTrack = keyof typeof musicManifest.tracks;
export type MusicCue = Exclude<MusicTrack, "ocean-bed">;
"""
    MANIFEST_TS.write_text(manifest_source, encoding="utf-8")
    print(f"Wrote {MANIFEST_TS.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
