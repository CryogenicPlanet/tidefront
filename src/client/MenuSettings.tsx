import {
  ChevronDown,
  Monitor,
  AudioLines,
  Video,
  ChartNoAxesColumn,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "../components/ui/button";
import { BattleMusic } from "./BattleMusic";
import {
  analyticsAvailable,
  analyticsOn,
  browserPage,
  setAnalytics,
} from "./analytics/capture";

function Section({
  icon: Icon,
  children,
}: {
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <div className="mx-2 mt-2 mb-1 flex items-center gap-2 text-[11px] font-semibold tracking-[.13em] text-mist uppercase">
      <Icon size={14} />
      {children}
    </div>
  );
}

// Keep native pickers for the phone and the board's preference bindings.
function Choice({
  id,
  title,
  label,
  children,
}: {
  id: string;
  title: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="grid h-10 cursor-pointer grid-cols-[1fr_62%] items-center gap-2 rounded-md px-2 hover:bg-deck phone:min-h-11">
      {title}
      <select
        id={id}
        aria-label={label}
        className="col-start-2 row-start-1 h-8 w-full min-w-0 cursor-pointer appearance-none rounded-md border border-solid border-input bg-deck pr-7 pl-2.5 font-sans text-sm text-foam shadow-xs outline-none transition-colors [color-scheme:dark] hover:border-mist focus-visible:ring-2 focus-visible:ring-brass/70 phone:h-10"
      >
        {children}
      </select>
      <ChevronDown className="col-start-2 row-start-1 mr-2.5 size-4 justify-self-end text-mist" />
    </label>
  );
}

const track =
  "flex h-5 w-9 shrink-0 items-center rounded-full bg-haze/55 transition-colors before:block before:size-4 before:translate-x-0.5 before:rounded-full before:bg-foam before:shadow-sm before:transition-transform before:content-[''] motion-reduce:before:transition-none";
const switchStyle =
  track +
  " m-0 cursor-pointer appearance-none border-0 p-0 checked:bg-brass checked:before:translate-x-[18px] checked:before:bg-abyss focus-visible:ring-2 focus-visible:ring-brass/70";

// Hidden on local builds, where nothing is ever reported.
function ShareStats() {
  const [page] = useState(browserPage);
  const [on, setOn] = useState(() => analyticsOn(page));
  const [saved, setSaved] = useState(true);
  if (!analyticsAvailable(page)) return null;
  return (
    <>
      <div className="mx-2 my-2 h-px bg-rule" />
      <Section icon={ChartNoAxesColumn}>Privacy</Section>
      <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-md px-2 text-foam hover:bg-deck phone:min-h-11">
        Share anonymous play stats
        <input
          type="checkbox"
          role="switch"
          id="shareStats"
          checked={on}
          disabled={page.refused}
          title={
            page.refused
              ? "Off because of your browser's privacy setting"
              : undefined
          }
          onChange={(event) => {
            setSaved(setAnalytics(event.target.checked, page));
            setOn(analyticsOn(page));
          }}
          className={switchStyle}
        />
      </label>
      {!saved && (
        <p role="status" className="px-2 text-sm text-brass">
          Sharing is off for this page. Your browser couldn’t save the setting.
        </p>
      )}
    </>
  );
}

export function MenuSettings() {
  return (
    <div className="col-span-2">
      <Section icon={AudioLines}>Audio</Section>
      <Button
        id="audio"
        variant="ghost"
        role="switch"
        aria-checked="true"
        className="group hud-btn h-9 w-full justify-between px-2 phone:min-h-11"
      >
        Sound effects
        <span
          aria-hidden="true"
          className={
            track +
            " pointer-events-none group-aria-checked:bg-brass group-aria-checked:before:translate-x-[18px] group-aria-checked:before:bg-abyss"
          }
        />
      </Button>
      <BattleMusic />
      <div className="mx-2 my-2 h-px bg-rule" />
      <Section icon={Monitor}>Graphics</Section>
      <div id="visualSettings">
        <Choice id="visualStyle" title="Lighting" label="Lighting preset">
          <option value="standard">Standard</option>
          <option value="cinematic">Cinematic</option>
        </Choice>
        <div
          id="cinemaOptions"
          role="group"
          aria-label="Cinematic effects"
          hidden
          className="my-1 rounded-[4px] bg-black/15"
        >
          <Choice id="skyTime" title="Sky" label="Time of day">
            <option value="day">Daylight</option>
            <option value="sunset">Sunset</option>
            <option value="moon">Moonlight</option>
            <option value="cycle">Day / night cycle</option>
          </Choice>
          {[
            ["sun", "Moving sun & shadows"],
            ["rays", "Sun shafts"],
            ["weather", "Cloud shadows & mist"],
            ["lighting", "Battle light & reflections"],
            ["trace", "Ray-traced hulls · close up"],
            ["terrainRays", "Ray-traced terrain & waves"],
          ].map(([key, label]) => (
            <label
              key={key}
              className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-md px-2 text-[13px] text-foam hover:bg-deck"
            >
              {label}
              <input
                type="checkbox"
                role="switch"
                id={"cinema-" + key}
                defaultChecked={key !== "trace" && key !== "terrainRays"}
                className={switchStyle}
              />
            </label>
          ))}
        </div>
      </div>
      <Choice
        id="renderLimit"
        title="Resolution"
        label="Board resolution limit"
      >
        <option value="0">Auto</option>
        <option value="1440">Up to 1440p</option>
        <option value="1080">Up to 1080p</option>
      </Choice>
      <div className="mx-2 my-2 h-px bg-rule" />
      <Section icon={Video}>Battle playback</Section>
      <Choice id="battleCamera" title="Camera" label="Combat camera">
        <option value="manual">Manual</option>
        <option value="follow">Follow battles</option>
      </Choice>
      <Choice id="battleSpeed" title="Speed" label="Combat playback">
        <option value="normal">Normal</option>
        <option value="slow">Slow moments</option>
      </Choice>
      <ShareStats />
    </div>
  );
}
