#!/usr/bin/env python3
"""Build Tidefront's phase-locked adaptive music pack from local-music/music-base.mp3.

Separates local-music/music-base.mp3 into 6 stems with Demucs (htdemucs_6s, cached in
local-music/stems/) and carves bar-exact, equal-power seamless loops, stingers, and
codas into social/assets/music/, plus writes src/client/music-manifest.ts.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfiltfilt

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "local-music" / "music-base.mp3"
STEM_DIR = ROOT / "local-music" / "stems"
OUT_DIR = ROOT / "social" / "assets" / "music"
MANIFEST_TS = ROOT / "src" / "client" / "music-manifest.ts"

# Measured by comb-refined drum onset autocorrelation on music-base.mp3:
BPM = 155.0
BEATS_PER_BAR = 4
BEAT_SEC = 60.0 / BPM
BAR_SEC = BEATS_PER_BAR * BEAT_SEC
BEAT_PHASE = 0.010968  # Exact beat-0 offset (mod BEAT_SEC)


def snap_beat(t: float) -> float:
    return BEAT_PHASE + round((t - BEAT_PHASE) / BEAT_SEC) * BEAT_SEC


def ensure_stems() -> None:
    expected = ["other", "bass", "guitar", "drums", "vocals", "piano"]
    if all((STEM_DIR / f"{name}.wav").exists() for name in expected):
        return
    if not SOURCE.exists():
        sys.exit(f"Missing source track: {SOURCE}")
    import librosa
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model

    device = "mps" if torch.backends.mps.is_available() else "cpu"
    print(f"Separating {SOURCE} with htdemucs_6s on {device}...", flush=True)
    model = get_model("htdemucs_6s")
    model.to(device)
    model.eval()
    wav, _ = librosa.load(str(SOURCE), sr=model.samplerate, mono=False)
    if wav.ndim == 1:
        wav = np.stack([wav, wav])
    mix = torch.from_numpy(wav).float().unsqueeze(0).to(device)
    with torch.no_grad():
        stems = apply_model(
            model, mix, shifts=1, split=True, overlap=0.25, progress=True, device=device
        )[0]
    STEM_DIR.mkdir(parents=True, exist_ok=True)
    for idx, name in enumerate(model.sources):
        sf.write(STEM_DIR / f"{name}.wav", stems[idx].cpu().numpy().T, model.samplerate, subtype="PCM_16")


def seamless_loop(audio: np.ndarray, sr: int, start_s: float, duration_s: float, xfade_s: float = 0.28) -> np.ndarray:
    """Cut [start_s, start_s + duration_s) and wrap pre-roll into the tail with an equal-power crossfade."""
    n = int(round(duration_s * sr))
    s0 = int(round(start_s * sr))
    xf = min(int(round(xfade_s * sr)), s0, n // 4)
    out = audio[s0 : s0 + n].copy()
    pre = audio[s0 - xf : s0]
    t = np.linspace(0.0, 0.5 * np.pi, xf, dtype=np.float32)[:, None]
    fade_out = np.cos(t)
    fade_in = np.sin(t)
    out[-xf:] = out[-xf:] * fade_out + pre * fade_in
    return out


def envelope_oneshot(audio: np.ndarray, sr: int, start_s: float, duration_s: float, fade_in_s: float, fade_out_s: float) -> np.ndarray:
    s0 = int(round(start_s * sr))
    n = int(round(duration_s * sr))
    out = audio[s0 : s0 + n].copy()
    fi = min(int(round(fade_in_s * sr)), n // 2)
    fo = min(int(round(fade_out_s * sr)), n // 2)
    if fi > 0:
        curve = np.sin(np.linspace(0.0, 0.5 * np.pi, fi, dtype=np.float32))[:, None]
        out[:fi] *= curve
    if fo > 0:
        curve = np.cos(np.linspace(0.0, 0.5 * np.pi, fo, dtype=np.float32))[:, None]
        out[-fo:] *= curve
    return out


def lowpass(audio: np.ndarray, sr: int, cutoff_hz: float, order: int = 3) -> np.ndarray:
    sos = butter(order, cutoff_hz / (0.5 * sr), btype="low", output="sos")
    return sosfiltfilt(sos, audio, axis=0).astype(np.float32)


def soft_limit(audio: np.ndarray, ceiling: float = 0.92) -> np.ndarray:
    peak = float(np.max(np.abs(audio)))
    if peak <= ceiling:
        return audio
    return (np.tanh(audio / ceiling) * ceiling).astype(np.float32)


def encode_mp3(audio: np.ndarray, sr: int, out_path: Path, bitrate: str = "128k") -> dict:
    tmp_wav = out_path.with_suffix(".tmp.wav")
    clipped = soft_limit(audio, 0.94)
    sf.write(tmp_wav, clipped, sr, subtype="PCM_16")
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-i",
            str(tmp_wav),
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
    tmp_wav.unlink(missing_ok=True)
    rms = float(np.sqrt(np.mean(clipped**2)))
    db = 20.0 * np.log10(rms + 1e-9)
    size_kb = out_path.stat().st_size / 1024.0
    print(f"  {out_path.name:20s} | {len(clipped)/sr:6.2f}s | RMS={db:5.1f} dB | {size_kb:6.1f} KB")
    return {"duration": round(len(clipped) / sr, 6), "sizeBytes": out_path.stat().st_size}


def main() -> None:
    ensure_stems()
    stems: dict[str, np.ndarray] = {}
    sr = 44100
    for name in ["other", "bass", "guitar", "drums", "vocals", "piano"]:
        data, file_sr = sf.read(STEM_DIR / f"{name}.wav", dtype="float32", always_2d=True)
        sr = file_sr
        stems[name] = data

    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Phase-locked 4-stem adaptive core (32 bars = 49.548s from the richest full-ensemble climax)
    # Using climax2 (286.0755s -> 335.6239s, chroma similarity 0.9608, 100% hero active).
    core_start = snap_beat(286.0755)
    core_bars = 32
    core_dur = core_bars * BAR_SEC

    raw_bed = stems["other"] + stems["piano"]
    raw_tactical = stems["bass"] + stems["guitar"]
    raw_combat = stems["drums"]
    raw_hero = stems["vocals"]
    raw_full = raw_bed + raw_tactical + raw_combat + raw_hero

    # Compute a SINGLE shared normalization gain on the summed core so the 4 stems
    # preserve their exact original studio mix balance and sum cleanly without clipping!
    core_sum = seamless_loop(raw_full, sr, core_start, core_dur, xfade_s=0.30)
    core_rms = float(np.sqrt(np.mean(core_sum**2)))
    # Target ~ -16.5 dBFS RMS for the full 4-stem climax so SFX & ocean always breathe cleanly
    target_rms = 10 ** (-16.5 / 20.0)
    shared_gain = min(1.0, target_rms / (core_rms + 1e-9))

    print(f"Building adaptive core: {core_start:.4f}s -> {core_start + core_dur:.4f}s ({core_bars} bars = {core_dur:.4f}s, gain={shared_gain:.3f})")
    stem_specs = {
        "bed": raw_bed,
        "tactical": raw_tactical,
        "combat": raw_combat,
        "hero": raw_hero,
    }
    encoded: dict[str, dict] = {}
    for key, src in stem_specs.items():
        loop = seamless_loop(src, sr, core_start, core_dur, xfade_s=0.30) * shared_gain
        encoded[key] = encode_mp3(loop, sr, OUT_DIR / f"{key}.mp3", bitrate="128k")

    # 2. Dedicated calm atmospheric planning loop (16 bars = 24.774s from the tranquil intro)
    # Pure strings + warm bass + soft guitar, drums & vocals stripped out.
    ambient_start = snap_beat(24.0110)
    ambient_bars = 16
    ambient_dur = ambient_bars * BAR_SEC
    raw_ambient = stems["other"] + stems["piano"] + 0.85 * stems["bass"] + 0.75 * stems["guitar"]
    ambient_loop = seamless_loop(raw_ambient, sr, ambient_start, ambient_dur, xfade_s=0.38)
    amb_rms = float(np.sqrt(np.mean(ambient_loop**2)))
    # Keep ambient calm & spacious (~ -22 dBFS RMS)
    amb_gain = (10 ** (-22.0 / 20.0)) / (amb_rms + 1e-9)
    print(f"Building ambient loop: {ambient_start:.4f}s -> {ambient_start + ambient_dur:.4f}s ({ambient_bars} bars = {ambient_dur:.4f}s)")
    encoded["ambient"] = encode_mp3(ambient_loop * amb_gain, sr, OUT_DIR / "ambient.mp3", bitrate="128k")

    # 3. Turn-commit stinger (1.55s = 1 bar riser carved from the build-up right before climax 1)
    print("Building stingers & codas:")
    commit_start = snap_beat(163.7529)
    commit_dur = 1.5 * BAR_SEC
    commit_raw = (stems["other"] + stems["drums"] + 0.8 * stems["guitar"]) * shared_gain * 0.92
    commit_clip = envelope_oneshot(commit_raw, sr, commit_start, commit_dur, fade_in_s=0.28, fade_out_s=0.45)
    encoded["stinger-commit"] = encode_mp3(commit_clip, sr, OUT_DIR / "stinger-commit.mp3", bitrate="128k")

    # 4. Major event stinger (capital ship sunk / city captured — carved from the big finale downbeat hit)
    event_start = 345.95
    event_dur = 2.8
    event_raw = (stems["other"] + stems["drums"] + stems["bass"] + stems["guitar"]) * shared_gain * 0.95
    event_clip = envelope_oneshot(event_raw, sr, event_start, event_dur, fade_in_s=0.04, fade_out_s=1.15)
    encoded["stinger-event"] = encode_mp3(event_clip, sr, OUT_DIR / "stinger-event.mp3", bitrate="128k")

    # 5. Victory coda (~16.5s triumphant final cadence -> natural orchestral resolution into silence)
    vic_start = snap_beat(342.5916)
    vic_dur = 16.5
    vic_raw = raw_full * shared_gain
    vic_clip = envelope_oneshot(vic_raw, sr, vic_start, vic_dur, fade_in_s=0.55, fade_out_s=2.4)
    encoded["coda-victory"] = encode_mp3(vic_clip, sr, OUT_DIR / "coda-victory.mp3", bitrate="128k")

    # 6. Defeat coda (~12.5s somber filtered strings + low bass tail resolving into quiet ocean)
    def_start = 345.5
    def_dur = 12.5
    def_raw = (stems["other"] + 0.9 * stems["bass"] + stems["piano"]) * shared_gain * 1.65
    def_clip = envelope_oneshot(def_raw, sr, def_start, def_dur, fade_in_s=0.85, fade_out_s=2.8)
    def_clip = lowpass(def_clip, sr, cutoff_hz=1550.0, order=3)
    encoded["coda-defeat"] = encode_mp3(def_clip, sr, OUT_DIR / "coda-defeat.mp3", bitrate="128k")

    total_kb = sum(v["sizeBytes"] for v in encoded.values()) / 1024.0
    print(f"Total adaptive score pack size: {total_kb:.1f} KB ({total_kb/1024:.2f} MB)")

    manifest_source = f"""// Auto-generated by tools/audio/build-music.py from local-music/music-base.mp3.
export const musicManifest = {{
  bpm: {BPM},
  beatsPerBar: {BEATS_PER_BAR},
  barDuration: {round(BAR_SEC, 6)},
  coreBars: {core_bars},
  coreDuration: {round(core_dur, 6)},
  ambientBars: {ambient_bars},
  ambientDuration: {round(ambient_dur, 6)},
  baseUrl: "/assets/music/",
  tracks: {json.dumps(encoded, indent=2)},
}} as const;

export type MusicStem = "ambient" | "bed" | "tactical" | "combat" | "hero";
export type MusicStinger =
  | "stinger-commit"
  | "stinger-event"
  | "coda-victory"
  | "coda-defeat";
export type MusicTrack = MusicStem | MusicStinger;
"""
    MANIFEST_TS.write_text(manifest_source, encoding="utf-8")
    print(f"Wrote {MANIFEST_TS.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
