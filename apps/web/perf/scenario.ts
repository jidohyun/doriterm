import type { Locator, Page } from "@playwright/test";
import type { Seeded } from "./seed.ts";

/**
 * Where a scenario runs, one Playwright project each (perf/playwright.config.ts): the phone at 393x852@3 on Chromium
 * with a 4x CPU throttle and on WebKit unthrottled, as #3459 measured it, and the desktop window at 1280x720 on both,
 * unthrottled.
 */
export const SURFACES = ["chromium-phone", "webkit-phone", "chromium-desktop", "webkit-desktop"] as const;
export type Surface = (typeof SURFACES)[number];
export const PHONE: readonly Surface[] = ["chromium-phone", "webkit-phone"];
export const DESKTOP: readonly Surface[] = ["chromium-desktop", "webkit-desktop"];
export const ALL: readonly Surface[] = SURFACES;

/** What the runner hands a scenario: the surface it runs on and the helpers every scenario needs. */
export interface Harness {
  readonly surface: Surface;
  readonly engine: "chromium" | "webkit";
  /** Waits until nothing on the page moves (e2e/at-rest.ts). */
  atRest(): Promise<void>;
  /** Starts agents on the e2e core spread over a few spaces, each with two tabs (perf/seed.ts). */
  seed(agents?: number): Seeded;
  /** Marks the element under `scope` that scrolls furthest along `axis`, for `fling`. */
  markScroller(scope: Locator, axis: "x" | "y"): Promise<void>;
  /** Flings the marked scroller away and back from the page's own frames (perf/gestures.ts). */
  fling(options?: { readonly px?: number; readonly frames?: number; readonly flings?: number }): Promise<void>;
}

/**
 * One measured interaction. `setup` brings the page to the state the interaction starts from and is not measured; `run`
 * is the interaction itself, recorded from its first step until the page is at rest again (the runner waits for that
 * after `run` returns, so `run` ends with its last input). What `setup` returns is handed to `run`.
 *
 * A scenario is the default export of one module in perf/scenarios/ (a family of like scenarios may export an array);
 * the runner finds every module there, so adding a scenario touches no other file.
 */
export interface Scenario<Context = void> {
  /** Unique, kebab-case, the key of its rows in every report (`agents-fling`, `settings-Keybindings-scroll`). */
  readonly name: string;
  readonly surfaces: readonly Surface[];
  /** Why the engines it skips are skipped, shown in the run (e.g. the gesture needs CDP touch events). */
  readonly skip?: Partial<Record<Surface, string>>;
  setup(page: Page, h: Harness): Promise<Context>;
  run(page: Page, h: Harness, context: Context): Promise<void>;
}

/** Declares a scenario; typed so `run` gets what `setup` returned. */
export const scenario = <Context>(definition: Scenario<Context>): Scenario<Context> => definition;
