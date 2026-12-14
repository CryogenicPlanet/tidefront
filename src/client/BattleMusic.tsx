import { useEffect, useRef, useState } from "react";

import { saveVolume, volume, type Channel } from "./volume";

function Level({
  channel,
  onLevel,
  current,
}: {
  channel: Channel;
  current?: number;
  onLevel?: (value: number) => void;
}) {
  const [stored, setLevel] = useState(() => volume(channel));
  const level = current ?? stored;
  return (
    <label className="grid min-h-9 grid-cols-[5rem_1fr_2.5rem] items-center gap-2 text-sm phone:min-h-11">
      {channel}
      <input
        type="range"
        min="0"
        max="100"
        id={"volume-" + channel}
        aria-label={channel + " volume"}
        className="m-0 h-9 w-full min-w-0 cursor-pointer accent-brass phone:h-11"
        value={level}
        onChange={(e) => {
          const value = e.target.valueAsNumber;
          setLevel(value);
          saveVolume(channel, value);
          onLevel?.(value / 100);
        }}
      />
      <span className="text-right text-xs tabular-nums text-mist">
        {level}%
      </span>
    </label>
  );
}

export function BattleMusic() {
  const audio = useRef<HTMLAudioElement>(null);
  const [music, setMusic] = useState(() => volume("Music"));
  const [file, setFile] = useState<File>();
  const [error, setError] = useState(false);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("tf-music-override", { detail: Boolean(file) }),
    );
    const player = audio.current;
    if (!file || !player) return;
    const url = URL.createObjectURL(file);
    player.volume = volume("Music") / 100;
    player.src = url;
    void player.play().catch(() => {
      // Native controls allow another gesture if autoplay was blocked.
    });
    return () => {
      player.pause();
      player.removeAttribute("src");
      player.load();
      URL.revokeObjectURL(url);
    };
  }, [file]);

  return (
    <div className="shrink-0 px-2 text-sm">
      <Level channel="Ocean" />
      <Level channel="Engines" />
      <Level channel="Combat" />
      <Level channel="Interface" />
      <div className="my-1 h-px bg-rule" />
      <Level
        channel="Music"
        current={music}
        onLevel={(level) => {
          setMusic(Math.round(level * 100));
          if (audio.current) audio.current.volume = level;
        }}
      />
      <div className="flex min-h-10 items-center justify-between gap-2">
        <label className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-md focus-within:ring-2">
          <span className="shrink-0">Track</span>
          <span className="min-w-0 truncate text-brass">
            {file?.name ?? "Adaptive score"}
          </span>
          <input
            className="sr-only"
            type="file"
            accept="audio/*"
            aria-label="Choose music"
            onChange={(e) => {
              const next = e.target.files?.[0];
              if (next) {
                setError(false);
                setFile(next);
              }
              e.target.value = "";
            }}
          />
        </label>
        <button
          type="button"
          hidden={!file}
          data-keep-menu=""
          aria-label="Use adaptive score"
          className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-xs text-mist hover:text-foam"
          onClick={() => {
            setError(false);
            setFile(undefined);
          }}
        >
          Reset
        </button>
      </div>
      <audio
        ref={audio}
        onVolumeChange={(e) => {
          const level = Math.round(e.currentTarget.volume * 100);
          setMusic(level);
          saveVolume("Music", level);
        }}
        controls
        loop
        hidden={!file}
        className="h-9 w-full"
        onError={() => setError(true)}
      />
      {file && error && (
        <p role="alert">Can't play this file. Try MP3 or AAC.</p>
      )}
    </div>
  );
}
