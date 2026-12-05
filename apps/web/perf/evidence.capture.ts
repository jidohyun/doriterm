// The evidence recorder's capture (README.md, "Evidence kit"), one test per side, run by evidence.ts through
// evidence.config.ts. Each side is recorded twice in fresh contexts:
//  1. Seeked: right after the trigger every animation is paused (evidence-page.ts) and then seeked to each time the strip
//     and the videos show, so the frames are the same on every run and every engine. A motion that is not an animation
//     (none appears within 120 frames) falls back to screenshots against the wall clock, and says so.
//  2. Real time: a Playwright recording of the motion as it plays, with the profile's CPU throttle on Chromium.
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { atRest } from "../e2e/at-rest.ts";
import { CASES } from "../e2e/capture-motion-cases.ts";
import { connectedPage } from "../e2e/connected-page.ts";
import { test } from "../e2e/fixtures.ts";
import { type FrozenMotion, freezeMotion, seekMotion } from "./evidence-page.ts";
import { type CapturePlan, frameGrid, seekPlan } from "./evidence-plan.ts";

/** A motion to record: how to reach the state before it, and how to play it (capture-motion-cases.ts's shape). */
export interface Scenario {
  readonly name: string;
  readonly setup: (page: Page) => Promise<void>;
  readonly act: (page: Page) => Promise<void>;
}

/** What one side's capture leaves for evidence.ts, as `capture.json` in the side's directory. */
export interface SideCapture {
  readonly label: string;
  readonly url: string;
  readonly mode: "seek" | "wall-clock";
  readonly motions: readonly FrozenMotion[];
  readonly offsets: readonly number[];
  readonly endMs: number;
  readonly strip: readonly { readonly file: string; readonly ms: number }[];
  /** Frame sequences sampled at hz (ffmpeg patterns), present in seek mode. */
  readonly sequences: readonly { readonly hz: number; readonly pattern: string; readonly count: number }[];
  readonly recording: { readonly file: string; readonly startS: number; readonly durationS: number };
}

/** A perf-harness scenario module (perf/scenario.ts of the Lane 1 harness): `run` plays what `setup` prepared. */
interface HarnessScenario {
  readonly name: string;
  setup(page: Page, h: object): Promise<unknown>;
  run(page: Page, h: object, context: unknown): Promise<void>;
}

const plan = JSON.parse(process.env["EVIDENCE_PLAN"] ?? "null") as CapturePlan;

/**
 * The harness a perf scenario is handed, as far as a recording needs it: where it runs and atRest. Its other helpers
 * (seeding agents, flings) belong to the perf runner and throw here, naming themselves.
 */
const harnessFor = (page: Page): object =>
  new Proxy(
    {
      surface: `${plan.profile.browser}-${plan.profileName === "desktop" ? "desktop" : "phone"}`,
      engine: plan.profile.browser,
      atRest: () => atRest(page),
    },
    {
      get: (target, key) => {
        if (key in target || typeof key === "symbol") return Reflect.get(target, key);
        throw new Error(`the evidence recorder's harness has no ${key}; record this scenario with the perf runner`);
      },
    },
  );

const fromHarness = (s: HarnessScenario): Scenario => {
  let context: unknown;
  return {
    name: s.name,
    setup: async (page) => {
      context = await s.setup(page, harnessFor(page));
    },
    act: (page) => s.run(page, harnessFor(page), context),
  };
};

/** `case:<capture-motion case>`, or a module path whose default export is a scenario (`path#name` picks one of a list). */
async function loadScenario(spec: string): Promise<Scenario> {
  if (spec.startsWith("case:")) {
    const found = CASES.find((c) => c.name === spec.slice("case:".length));
    if (found === undefined)
      throw new Error(`no capture-motion case ${spec}; cases: ${CASES.map((c) => c.name).join(", ")}`);
    return found;
  }
  const [path = "", name] = spec.split("#");
  const file = isAbsolute(path) ? path : resolve(process.env["EVIDENCE_CWD"] ?? process.cwd(), path);
  const exported = ((await import(file)) as { default?: unknown }).default;
  const all = (Array.isArray(exported) ? exported : [exported]) as (Scenario | HarnessScenario | undefined)[];
  const found = all.find((s) => s !== undefined && (name === undefined || s.name === name));
  if (found === undefined)
    throw new Error(`${spec}: no default-exported scenario${name === undefined ? "" : ` named ${name}`}`);
  return "run" in found ? fromHarness(found) : found;
}

const contextOptions = (url: string) => ({
  baseURL: url,
  viewport: plan.profile.viewport,
  deviceScaleFactor: plan.profile.deviceScaleFactor,
  isMobile: plan.profile.isMobile,
  hasTouch: plan.profile.hasTouch,
});

const shoot = (page: Page, path: string): Promise<Buffer> =>
  page.screenshot({ path, scale: "css", animations: "allow" });

async function seeked(browser: Browser, scenario: Scenario, url: string, dir: string) {
  const context = await browser.newContext(contextOptions(url));
  try {
    const page = await connectedPage(context);
    await scenario.setup(page);
    await scenario.act(page);
    const motions = await page.evaluate(freezeMotion);
    const seek = seekPlan(motions);
    if (!motions.some((m) => Number.isFinite(m.endTime))) return { motions, seek: null };
    const strip = [];
    for (const [i, ms] of plan.at.entries()) {
      const file = join(dir, "strip", `${String(i).padStart(2, "0")}.png`);
      // oxlint-disable-next-line no-await-in-loop -- one page, seeked to one time after another
      await page.evaluate(seekMotion, seek.at(ms));
      // oxlint-disable-next-line no-await-in-loop -- as above
      await shoot(page, file);
      strip.push({ file, ms });
    }
    const sequences = [];
    for (const hz of [60, 60 * plan.slow]) {
      const times = frameGrid(seek.endMs, hz);
      const sequence = join(dir, `frames-${hz}`);
      for (const [i, ms] of times.entries()) {
        // oxlint-disable-next-line no-await-in-loop -- as above
        await page.evaluate(seekMotion, seek.at(ms));
        // oxlint-disable-next-line no-await-in-loop -- as above
        await shoot(page, join(sequence, `${String(i).padStart(4, "0")}.png`));
      }
      sequences.push({ hz, pattern: join(sequence, "%04d.png"), count: times.length });
    }
    return { motions, seek, strip, sequences };
  } finally {
    await context.close();
  }
}

/** The fallback strip: each time waited for on the wall clock after the trigger, labelled with when the shot was taken. */
async function wallClockStrip(page: Page, dir: string, actAt: number) {
  const strip = [];
  for (const [i, ms] of plan.at.entries()) {
    const file = join(dir, "strip", `${String(i).padStart(2, "0")}.png`);
    const wait = actAt + ms - Date.now();
    // oxlint-disable-next-line no-await-in-loop -- the shots are taken one after another at their times
    if (wait > 0) await page.waitForTimeout(wait);
    const at = Date.now() - actAt;
    // oxlint-disable-next-line no-await-in-loop -- as above
    await shoot(page, file);
    strip.push({ file, ms: at });
  }
  return strip;
}

async function realTime(browser: Browser, scenario: Scenario, url: string, dir: string, wallClock: boolean) {
  const size = plan.profile.viewport;
  const context: BrowserContext = await browser.newContext({
    ...contextOptions(url),
    recordVideo: { dir: join(dir, "recording"), size },
  });
  const page = await connectedPage(context);
  // The recording starts with the page; the trigger's place in it is measured from here.
  const startedAt = Date.now();
  if (plan.profile.cpuThrottle > 1) {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: plan.profile.cpuThrottle });
  }
  await scenario.setup(page);
  const actAt = Date.now();
  await scenario.act(page);
  const strip = wallClock ? await wallClockStrip(page, dir, actAt) : [];
  await atRest(page);
  const endAt = Date.now();
  await context.close();
  const file = (await page.video()?.path()) ?? "";
  return { strip, recording: { file, startS: (actAt - startedAt) / 1000, durationS: (endAt - actAt) / 1000 } };
}

for (const side of plan.sides) {
  test(side.label, async ({ browser }) => {
    const scenario = await loadScenario(plan.scenario);
    const dir = join(plan.out, side.label);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(join(dir, "strip"), { recursive: true });
    const still = await seeked(browser, scenario, side.url, dir);
    const live = await realTime(browser, scenario, side.url, dir, still.seek === null);
    const capture: SideCapture = {
      label: side.label,
      url: side.url,
      mode: still.seek === null ? "wall-clock" : "seek",
      motions: still.motions,
      offsets: still.seek?.offsets ?? [],
      endMs: still.seek?.endMs ?? 0,
      strip: still.strip ?? live.strip,
      sequences: still.sequences ?? [],
      recording: live.recording,
    };
    writeFileSync(join(dir, "capture.json"), JSON.stringify(capture, null, 1));
  });
}
