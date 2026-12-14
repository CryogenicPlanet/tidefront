#!/usr/bin/env python3
"""Build Tidefront's studio-clean adaptive music chapters from local-music/music-base.mp3.

Uses the untouched master recording (no stem-separation artifacts), cuts exact
phrase-aligned movements with equal-power loop wraps, and matches perceived
loudness across chapters with EBU R128 loudnorm so transitions never jump in volume.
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
OUT_DIR = ROOT / "social" / "assets" / "music"
MANIFEST_TS = ROOT / "src" / "client" / "music-manifest.ts"

# Comb-refined grid measured on local-music/music-base.mp3:
BPM = 155.0
BEATS_PER_BAR = 4
BEAT_SEC = 60.0 / BPM
BAR_SEC = BEATS_PER_BAR * BEAT_SEC
BEAT_PHASE = 0.010968


def snap_beat(t: float) -> float:
    return BEAT_PHASE + round((t - BEAT_PHASE) / BEAT_SEC) * BEAT_SEC


def decode_source(sr: int = 44100) -> np.ndarray:
    if not SOURCE.exists():
        sys.exit(f"Missing source track: {SOURCE}")
    tmp = OUT_DIR / "_source.tmp.wav"
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-i",
            str(SOURCE),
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


def seamless_loop(
    audio: np.ndarray, sr: int, start_s: float, duration_s: float, xfade_s: float = 0.45
) -> np.ndarray:
    """Cut [start_s, start_s + duration_s) and wrap pre-roll into the tail with an equal-power crossfade."""
    n = int(round(duration_s * sr))
    s0 = int(round(start_s * sr))
    xf = min(int(round(xfade_s * sr)), s0, n // 4)
    out = audio[s0 : s0 + n].copy()
    pre = audio[s0 - xf : s0]
    t = np.linspace(0.0, 0.5 * np.pi, xf, dtype=np.float32)[:, None]
    out[-xf:] = out[-xf:] * np.cos(t) + pre * np.sin(t)
    return out


def oneshot(
    audio: np.ndarray,
    sr: int,
    start_s: float,
    duration_s: float,
    fade_in_s: float,
    fade_out_s: float,
) -> np.ndarray:
    s0 = int(round(start_s * sr))
    n = min(int(round(duration_s * sr)), len(audio) - s0)
    out = audio[s0 : s0 + n].copy()
    fi = min(int(round(fade_in_s * sr)), n // 2)
    fo = min(int(round(fade_out_s * sr)), n // 2)
    if fi > 0:
        out[:fi] *= np.sin(np.linspace(0.0, 0.5 * np.pi, fi, dtype=np.float32))[:, None]
    if fo > 0:
        out[-fo:] *= np.cos(np.linspace(0.0, 0.5 * np.pi, fo, dtype=np.float32))[:, None]
    return out


def measure_lufs(wav_path: Path) -> float:
    proc = subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "info",
            "-i",
            str(wav_path),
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
    matches = re.findall(r"I:\s+(-?\d+\.\d+)\s+LUFS", proc.stderr)
    return float(matches[-1]) if matches else -18.0


def level_and_encode(
    audio: np.ndarray,
    sr: int,
    out_path: Path,
    target_lufs: float,
    af_extra: str = "",
    bitrate: str = "160k",
) -> dict:
    """Apply optional gentle filter, measure true EBU R128 LUFS, apply constant gain, and encode MP3."""
    raw_wav = out_path.with_suffix(".raw.wav")
    pre_wav = out_path.with_suffix(".pre.wav")
    sf.write(raw_wav, np.clip(audio, -1.0, 1.0), sr, subtype="FLOAT")

    if af_extra:
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-i",
                str(raw_wav),
                "-af",
                af_extra,
                "-c:a",
                "pcm_f32le",
                str(pre_wav),
            ],
            check=True,
        )
        raw_wav.unlink(missing_ok=True)
    else:
        raw_wav.rename(pre_wav)

    measured = measure_lufs(pre_wav)
    gain_db = target_lufs - measured
    # Constant linear gain preserves musical phrasing & seamless loop continuity,
    # followed by a gentle transparent limiter only for stray true peaks > -1.5 dBFS.
    af = f"volume={gain_db:.2f}dB,alimiter=limit=0.85:attack=5:release=60"
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-i",
            str(pre_wav),
            "-af",
            af,
            "-c:a",
            "libmp3lame",
            "-b:a",
            bitrate,
            "-ar",
            str(sr),
            "-ac",
            "2",
            str(out_path),
        ],
        check=True,
    )
    pre_wav.unlink(missing_ok=True)
    final_lufs = measure_lufs(out_path)
    dur = len(audio) / sr
    size_kb = out_path.stat().st_size / 1024.0
    print(
        f"  {out_path.name:20s} | {dur:6.2f}s | {final_lufs:6.1f} LUFS (gain {gain_db:+5.1f} dB) | {size_kb:6.1f} KB"
    )
    return {
        "duration": round(dur, 6),
        "lufs": round(final_lufs, 2),
        "sizeBytes": out_path.stat().st_size,
    }


def main() -> None:
    sr = 44100
    audio = decode_source(sr)

    # Remove stale stem/stinger MP3s from earlier pipeline if present
    for stale in [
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
    print("Building studio-clean adaptive chapters (true EBU R128 loudness matched):")

    # 1. Planning: noble French horns & pulsing strings from the intro (16 bars = 24.77s, sim=0.9959)
    # Gently compressed internally so quiet bars and horn swells stay rock-steady.
    plan_start = snap_beat(24.785)
    plan_bars = 16
    plan_dur = plan_bars * BAR_SEC
    plan_loop = seamless_loop(audio, sr, plan_start, plan_dur, xfade_s=0.75)
    encoded["planning"] = level_and_encode(
        plan_loop,
        sr,
        OUT_DIR / "planning.mp3",
        target_lufs=-18.0,
        af_extra="acompressor=threshold=-22dB:ratio=2.5:attack=40:release=300:makeup=2dB",
    )

    # 2. Battle: pure instrumental Ace Combat orchestral action (36 bars = 55.74s, sim=0.9935)
    # Zero vocals, zero stem artifacts — cohesive driving strings, brass & percussion.
    battle_start = snap_beat(223.366)
    battle_bars = 36
    battle_dur = battle_bars * BAR_SEC
    battle_loop = seamless_loop(audio, sr, battle_start, battle_dur, xfade_s=0.45)
    encoded["battle"] = level_and_encode(
        battle_loop,
        sr,
        OUT_DIR / "battle.mp3",
        target_lufs=-17.5,
    )

    # 3. Climax: unbroken operatic Latin choir chorus from bar 1 beat 1 (32 bars = 49.55s)
    # Tightly matched (+0.5 dB over battle) so entering climax feels epic without any volume jump.
    climax_start = snap_beat(284.5271)
    climax_bars = 32
    climax_dur = climax_bars * BAR_SEC
    climax_loop = seamless_loop(audio, sr, climax_start, climax_dur, xfade_s=0.50)
    encoded["climax"] = level_and_encode(
        climax_loop,
        sr,
        OUT_DIR / "climax.mp3",
        target_lufs=-17.0,
    )

    # 4. Victory coda: natural orchestral finale cadence -> big final chord -> ethereal string fade
    vic_start = snap_beat(334.85)
    vic_clip = oneshot(audio, sr, vic_start, 25.0, fade_in_s=0.65, fade_out_s=1.8)
    encoded["coda-victory"] = level_and_encode(
        vic_clip,
        sr,
        OUT_DIR / "coda-victory.mp3",
        target_lufs=-18.5,
    )

    # 5. Defeat coda: solemn sustained final string chord gently fading into ocean ambience
    def_start = 347.8
    def_clip = oneshot(audio, sr, def_start, 12.2, fade_in_s=0.9, fade_out_s=2.2)
    encoded["coda-defeat"] = level_and_encode(
        def_clip,
        sr,
        OUT_DIR / "coda-defeat.mp3",
        target_lufs=-21.0,
        af_extra="lowpass=f=3200",
    )

    total_kb = sum(v["sizeBytes"] for v in encoded.values()) / 1024.0
    print(f"Total adaptive score pack size: {total_kb:.1f} KB ({total_kb/1024:.2f} MB)")

    manifest_source = f"""// Auto-generated by tools/audio/build-music.py from local-music/music-base.mp3.
export const musicManifest = {{
  bpm: {BPM},
  beatsPerBar: {BEATS_PER_BAR},
  barDuration: {round(BAR_SEC, 6)},
  baseUrl: "/assets/music/",
  tracks: {json.dumps(encoded, indent=2)},
}} as const;

export type MusicChapter = "planning" | "battle" | "climax";
export type MusicCoda = "coda-victory" | "coda-defeat";
export type MusicTrack = MusicChapter | MusicCoda;
"""
    MANIFEST_TS.write_text(manifest_source, encoding="utf-8")
    print(f"Wrote {MANIFEST_TS.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
