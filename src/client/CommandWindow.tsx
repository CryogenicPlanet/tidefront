// The command window's lists: a selected unit's orders, or a port's
// production. islands.ts decides what can be done and passes plain data;
// this file only lays it out. Every row shares two edges: labels start at
// the gutter (pl-7, after the pointer) and values end at the window's
// right padding (pr-4).
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Select } from "radix-ui";
import {
  Anchor,
  CheckIcon,
  ChevronDownIcon,
  CircleDot,
  CircleX,
  Crosshair,
  Navigation,
  Radar,
  Shield,
  Ship,
  type LucideIcon,
} from "lucide-react";
import { cn } from "../lib/utils";

export type Tone = "active" | "attacking" | "defending";

export type Command = {
  label: string;
  /** Right-aligned value: a cost, a timer, a status. */
  detail?: string;
  /** A second line under the label, for what a building does. */
  note?: string;
  run: () => void;
  disabled?: boolean;
  tone?: Tone;
  title?: string;
  pressed?: boolean;
  /** Legacy class names that tests and the tutorial look for. */
  hook?: string;
};

export type Choice<T extends string = string> = {
  readonly value: T;
  readonly label: string;
  readonly detail?: string;
  readonly disabled?: boolean;
};

export type Picker<T extends string = string> = {
  /** Id for the trigger; the option list gets id + "Menu". */
  readonly id: string;
  readonly label: string;
  readonly value: T | undefined;
  readonly placeholder?: string;
  readonly choices: ReadonlyArray<Choice<T>>;
  readonly disabled?: boolean;
  readonly title?: string;
  readonly onChange: (value: T) => void;
};

export type Orders = {
  kind: "orders";
  rows: Command[];
  /** EMCON, shown in a dedicated row beneath the hull readout. */
  sensors?: Picker;
  /** Fire stance, the last row of the list. */
  stance?: Picker;
};

export type Job = {
  name: string;
  status: string;
  cancel: Command;
  rush?: Command;
};

export type Port = {
  kind: "port";
  /** Units / Buildings. */
  tabs: Command[];
  /** Naval / Air / Land, or Industry / Defense. */
  categories: Command[];
  branch?: string;
  jobs: Job[];
  items: Command[];
  upgrade?: Command;
  hub?: { text: string; title: string };
};

export type CommandModel = Orders | Port | null;

/** Mounts the lists into the controller's #actions element. Rendering is
 * synchronous so the tutorial and tests can find buttons right after each
 * refresh, except during React's own commit (the first frame of the game). */
export function mountCommands(host: HTMLElement): (model: CommandModel) => void {
  const root = createRoot(host);
  const state = { committing: true };
  queueMicrotask(() => {
    state.committing = false;
  });
  return (model) => {
    const view = <Commands model={model} />;
    if (state.committing) root.render(view);
    else flushSync(() => root.render(view));
  };
}

function Commands({ model }: { model: CommandModel }) {
  if (!model) return null;
  if (model.kind === "port") return <PortPanel port={model} />;
  if (!model.rows.length && !model.sensors && !model.stance) return null;
  return (
    <>
      {model.sensors && (
        <div className="emissionPicker">
          <Dropdown picker={model.sensors} />
        </div>
      )}
      <div className="flex flex-col">
        {model.rows.map((command, i) => (
          <Row key={command.label + i} command={command} />
        ))}
      </div>
      {model.stance && (
        <div className="stancePicker mt-1 flex h-9 items-center justify-between border-t border-[var(--hud-line)] pr-4 pl-7 text-[13px] text-mist">
          <span>{model.stance.label}</span>
          <Dropdown picker={model.stance} />
        </div>
      )}
    </>
  );
}

const pointer =
  "pointer-events-none absolute top-1/2 left-[13px] h-2 w-[5px] -translate-y-1/2 bg-[var(--paint)] opacity-0 [clip-path:polygon(0_0,100%_50%,0_100%)]";

const rowBase =
  "hud-btn group relative flex w-full items-center justify-between gap-3 pr-4 pl-7 text-left font-sans leading-none whitespace-nowrap text-foam/90 outline-none focus-visible:outline-none enabled:hover:bg-foam/5 enabled:hover:text-foam focus-visible:bg-foam/5 disabled:cursor-default disabled:opacity-40";

const toneClass: Record<Tone, string> = {
  active: "bg-linear-to-r from-[#f1c36b1f] to-transparent text-brass-soft",
  defending: "bg-linear-to-r from-[#f1c36b1f] to-transparent text-brass-soft",
  attacking: "bg-linear-to-r from-[#ef7a5224] to-transparent text-[#ffc9b5]",
};

function Row({ command, className }: { command: Command; className?: string }) {
  const { tone } = command;
  return (
    <button
      type="button"
      className={cn(
        rowBase,
        command.note ? "min-h-12 py-2" : "h-9",
        tone && toneClass[tone],
        tone,
        command.hook,
        className,
      )}
      disabled={command.disabled}
      title={command.title}
      aria-pressed={command.pressed}
      onClick={command.run}
    >
      <span
        className={cn(
          pointer,
          tone ? "opacity-100" : "group-focus-visible:opacity-100",
          tone === "attacking" && "bg-[#ef7a52]",
        )}
      />
      <OrderGlyph label={command.label} />
      <span className="grid min-w-0 gap-1">
        <span className="truncate text-[14px] font-medium">{command.label}</span>
        {command.note && (
          <span className="truncate text-[12px] text-mist">{command.note}</span>
        )}
      </span>
      {command.detail && (
        <span data-command-detail className="shrink-0 text-[12.5px] text-mist tabular-nums">
          {command.detail}
        </span>
      )}
    </button>
  );
}

/** The phone's quick-order rail pairs every order with an icon. */
const glyphs: [RegExp, LucideIcon][] = [
  [/^cancel/i, CircleX],
  [/^move/i, Navigation],
  [/attack|strike|rail|missile|torpedo|fire|bombard/i, Crosshair],
  [/fleet|escort|follow/i, Ship],
  [/defen|guard|shield|hold/i, Shield],
  [/ASW|drone|buoy|scout|patrol|radar|sonar|awacs|search/i, Radar],
  [/land|unload|board|embark|dock|capture/i, Anchor],
];

function OrderGlyph({ label }: { label: string }) {
  const Glyph = glyphs.find(([pattern]) => pattern.test(label))?.[1] ?? CircleDot;
  return <Glyph aria-hidden className="orderGlyph" />;
}

function PortPanel({ port }: { port: Port }) {
  const hasTabs = port.tabs.length > 0 || port.categories.length > 0;
  return (
    <div className="flex flex-col">
      {hasTabs && (
        <div
          className="productionTabs flex h-11 items-center justify-between gap-3 border-b border-[var(--hud-line)] pr-4 pl-7"
          role="group"
          aria-label="City production"
        >
          <div className="-ml-2.5 flex items-center">
            {port.tabs.map((tab) => (
              <button
                key={tab.label}
                type="button"
                className={cn(
                  "production hud-btn relative h-11 px-2.5 text-[14px] font-medium text-mist outline-none focus-visible:outline-none enabled:hover:text-foam focus-visible:text-foam disabled:opacity-40",
                  tab.pressed &&
                    "active text-brass-soft after:absolute after:inset-x-2.5 after:bottom-[-1px] after:h-0.5 after:rounded-full after:bg-[var(--paint)]",
                )}
                aria-pressed={tab.pressed}
                disabled={tab.disabled}
                onClick={tab.run}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {port.categories.length > 0 && (
            <div className="-mr-1 flex items-center rounded-[4px] border border-[var(--hud-line)] p-0.5">
              {port.categories.map((category) => (
                <button
                  key={category.label}
                  type="button"
                  className={cn(
                    "category hud-btn h-6 rounded-[3px] px-2.5 text-[12.5px] font-medium text-mist outline-none focus-visible:outline-none enabled:hover:text-foam focus-visible:text-foam disabled:opacity-40",
                    category.pressed && "active bg-foam/10 text-foam",
                  )}
                  aria-pressed={category.pressed}
                  disabled={category.disabled}
                  onClick={category.run}
                >
                  {category.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {port.jobs.length > 0 && (
        <Section caption="In production">
          {port.jobs.map((job, i) => (
            <div
              key={job.name + i}
              className="productionJob flex h-9 items-center gap-3 pr-4 pl-7 text-[14px]"
            >
              <span className="min-w-0 flex-1 truncate font-medium text-foam">
                {job.name}
              </span>
              <span data-command-detail className="shrink-0 text-[12.5px] text-mist tabular-nums">
                {job.status}
              </span>
              <span className="-mr-2 flex shrink-0 items-center">
                {job.rush && (
                  <JobAction command={job.rush} className="text-brass-soft" />
                )}
                <JobAction command={job.cancel} className="text-mist" />
              </span>
            </div>
          ))}
        </Section>
      )}
      <div
        className="productionItems flex flex-col py-1.5"
        data-branch={port.branch}
      >
        {port.items.map((item, i) => (
          <Row key={item.label + i} command={item} />
        ))}
      </div>
      {(port.upgrade || port.hub) && (
        <div className="border-t border-[var(--hud-line)] py-1.5">
          {port.upgrade && (
            <Row
              command={port.upgrade}
              className="cityUpgrade text-brass-soft enabled:hover:text-brass-soft"
            />
          )}
          {port.hub && (
            <p
              className="hubStatus m-0 flex h-8 items-center pr-4 pl-7 text-[12.5px] text-mist"
              title={port.hub.title}
            >
              {port.hub.text}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Section({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <div className="border-b border-[var(--hud-line)] py-1.5">
      <p className="m-0 flex h-7 items-center pr-4 pl-7 text-[12px] text-mist">
        {caption}
      </p>
      {children}
    </div>
  );
}

function JobAction({ command, className }: { command: Command; className?: string }) {
  return (
    <button
      type="button"
      className={cn(
        "hud-btn h-7 rounded-md px-2 text-[12.5px] font-medium whitespace-nowrap outline-none focus-visible:outline-none enabled:hover:bg-foam/7 enabled:hover:text-foam focus-visible:bg-foam/7 disabled:cursor-default disabled:opacity-40",
        className,
      )}
      disabled={command.disabled}
      title={command.title}
      onClick={command.run}
    >
      {command.label}
      {command.detail && <span className="ml-1.5 tabular-nums">{command.detail}</span>}
    </button>
  );
}

function Dropdown({ picker }: { picker: Picker }) {
  const current = picker.choices.find((c) => c.value === picker.value);
  const shown = current?.label ?? picker.placeholder ?? "";
  return (
    <Select.Root
      value={picker.value ?? ""}
      disabled={picker.disabled}
      onValueChange={(value) => {
        const choice = picker.choices.find((c) => c.value === value);
        if (choice && choice.value !== picker.value) picker.onChange(choice.value);
      }}
    >
      <Select.Trigger
        id={picker.id}
        title={picker.title}
        aria-label={`${picker.label}: ${shown}`}
        className="hud-btn -mr-2.5 inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium whitespace-nowrap text-foam outline-none focus-visible:outline-none enabled:hover:bg-foam/6 focus-visible:ring-2 focus-visible:ring-[#f1c36b99] disabled:cursor-default disabled:opacity-50 data-[state=open]:bg-foam/6"
      >
        <span>{shown}</span>
        <Select.Icon asChild>
          <ChevronDownIcon aria-hidden className="size-3.5 shrink-0 text-mist" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          position="popper"
          side="bottom"
          align="end"
          sideOffset={6}
          collisionPadding={8}
          // Keys used in the list stay in the list: Escape closes it without
          // also clearing the selection, and letters don't fire map shortcuts.
          onEscapeKeyDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          className="z-[1000] w-[260px] rounded-none border border-[#efe6d224] bg-[#0d1f2bf5] p-1 font-sans text-foam shadow-[0_18px_48px_-18px_#02080ccc,0_2px_6px_#02080c40] backdrop-blur-md"
        >
          <Select.Viewport id={picker.id + "Menu"} aria-label={picker.label}>
            {picker.choices.map((choice) => (
              <Select.Item
                key={choice.value}
                value={choice.value}
                disabled={choice.disabled}
                data-value={choice.value}
                className="relative grid cursor-pointer gap-[3px] rounded-[3px] py-2 pr-3 pl-8 outline-none focus-visible:outline-none select-none data-[disabled]:cursor-default data-[disabled]:opacity-40 data-[highlighted]:bg-foam/7"
              >
                <Select.ItemIndicator className="absolute top-2 left-2.5 flex">
                  <CheckIcon aria-hidden className="size-3.5 text-[var(--paint)]" />
                </Select.ItemIndicator>
                <Select.ItemText asChild>
                  <span className="text-[13.5px] leading-tight font-medium in-data-[state=checked]:text-brass-soft">
                    {choice.label}
                  </span>
                </Select.ItemText>
                {choice.detail && (
                  <span className="text-[12px] leading-snug text-mist">
                    {choice.detail}
                  </span>
                )}
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
