// The evidence recorder's plan (README.md, "Evidence kit"): what to record, where and when. Pure, so it is unit-tested;
// evidence.ts runs it, evidence.capture.ts records it and evidence-media.ts turns the frames into the strip and videos.

export type BrowserName = "chromium" | "webkit";

export interface Profile {
  readonly browser: BrowserName;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly deviceScaleFactor: number;
  readonly isMobile: boolean;
  readonly hasTouch: boolean;
  /** Chromium's CPU throttling for the real-time recording; WebKit has no CDP to throttle with, so it runs at 1x. */
  readonly cpuThrottle: number;
}

/** The device profiles of #3459's measurement rule: a phone on Chromium at 4x CPU, an iPhone-size WebKit, a desktop. */
export const PROFILES = {
  phone: {
    browser: "chromium",
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    cpuThrottle: 4,
  },
  iphone: {
    browser: "webkit",
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    cpuThrottle: 1,
  },
  desktop: {
    browser: "chromium",
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    cpuThrottle: 1,
  },
} as const satisfies Record<string, Profile>;

export type ProfileName = keyof typeof PROFILES;

export interface Side {
  /** "base" or "candidate": the strip's row and the video's half. */
  readonly label: string;
  /** A URL the app is served at, or a built web app's directory (evidence.ts serves it). */
  readonly build: string;
}

export interface EvidencePlan {
  readonly scenario: string;
  readonly sides: readonly [Side, Side];
  readonly profileName: ProfileName;
  readonly profile: Profile;
  /** Milliseconds after the trigger that the strip shows. */
  readonly at: readonly number[];
  /** How many times slower the slowed video plays. */
  readonly slow: number;
  readonly out: string;
}

/** What evidence.ts hands the capture (EVIDENCE_PLAN): the plan with each side's build served at a URL. */
export interface CapturePlan extends Omit<EvidencePlan, "sides"> {
  readonly sides: readonly { readonly label: string; readonly url: string }[];
}

const isProfileName = (name: string): name is ProfileName => Object.hasOwn(PROFILES, name);

export function parseTimestamps(value: string): number[] {
  const times = value.split(",").map((part) => Number(part.trim()));
  if (times.length === 0 || times.some((t) => !Number.isInteger(t) || t < 0))
    throw new Error(`--at takes comma-separated whole milliseconds, got ${value}`);
  return [...new Set(times)].toSorted((a, b) => a - b);
}

export interface PlanArgs {
  readonly scenario?: string | undefined;
  readonly base?: string | undefined;
  readonly candidate?: string | undefined;
  readonly profile?: string | undefined;
  readonly browser?: string | undefined;
  readonly at?: string | undefined;
  readonly slow?: string | undefined;
  readonly out?: string | undefined;
}

export const DEFAULT_AT = "0,16,33,50,83,116,166,240,400";

export function planOf(args: PlanArgs): EvidencePlan {
  const { scenario, base, candidate } = args;
  if (scenario === undefined) throw new Error("--scenario is required: case:<capture-motion case> or a module path");
  if (base === undefined || candidate === undefined)
    throw new Error("--base and --candidate are required: a URL or a built web app's directory each");
  const profileName = args.profile ?? "phone";
  if (!isProfileName(profileName))
    throw new Error(`--profile is one of ${Object.keys(PROFILES).join(", ")}, got ${profileName}`);
  const browser = args.browser ?? PROFILES[profileName].browser;
  if (browser !== "chromium" && browser !== "webkit")
    throw new Error(`--browser is chromium or webkit, got ${browser}`);
  const slow = Number(args.slow ?? "4");
  if (!Number.isInteger(slow) || slow < 1)
    throw new Error(`--slow takes a whole factor of 1 or more, got ${args.slow}`);
  return {
    scenario,
    sides: [
      { label: "base", build: base },
      { label: "candidate", build: candidate },
    ],
    profileName,
    profile: {
      ...PROFILES[profileName],
      browser,
      cpuThrottle: browser === "webkit" ? 1 : PROFILES[profileName].cpuThrottle,
    },
    at: parseTimestamps(args.at ?? DEFAULT_AT),
    slow,
    out: args.out ?? "evidence-out",
  };
}

/**
 * One animation as the recorder paused it: its start on the document timeline (startTime, a frame's time, so animations
 * started in one frame share it exactly) and its end.
 */
export interface Frozen {
  readonly start: number;
  /** effect.getComputedTiming().endTime: Infinity for an endless one (a spinner), which is held still instead. */
  readonly endTime: number;
}

export interface SeekPlan {
  /** Each animation's start, in ms after the trigger (the earliest finite animation's start). */
  readonly offsets: readonly number[];
  /** When the last finite animation ends, in ms after the trigger. */
  readonly endMs: number;
  /** Each animation's currentTime that shows the page `t` ms after the trigger. */
  readonly at: (t: number) => number[];
}

/**
 * Where each animation stands `t` ms after the trigger. Animations are paused one by one as they appear, so each has run
 * for a different while; the trigger is the first finite one's start, and each is seeked to `t` less its own start.
 */
export function seekPlan(frozen: readonly Frozen[]): SeekPlan {
  const starts = frozen.map((f) => f.start);
  const finiteStarts = starts.filter((_, i) => Number.isFinite(frozen[i]?.endTime));
  const trigger = finiteStarts.length === 0 ? 0 : Math.min(...finiteStarts);
  const offsets = starts.map((start, i) => (Number.isFinite(frozen[i]?.endTime) ? start - trigger : 0));
  const ends = frozen.flatMap((f, i) => (Number.isFinite(f.endTime) ? [(offsets[i] ?? 0) + f.endTime] : []));
  return {
    offsets,
    endMs: ends.length === 0 ? 0 : Math.max(...ends),
    at: (t) => frozen.map((f, i) => (Number.isFinite(f.endTime) ? t - (offsets[i] ?? 0) : 0)),
  };
}

/** The times a video sampled at `hz` shows, from the trigger to `endMs` (that last one included). */
export function frameGrid(endMs: number, hz: number): number[] {
  const step = 1000 / hz;
  const count = Math.ceil(endMs / step - 1e-9);
  return Array.from({ length: count + 1 }, (_, i) => Math.min(endMs, Number((i * step).toFixed(3))));
}
