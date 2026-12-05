import type { Page } from "@playwright/test";
import { atRest } from "../e2e/at-rest.ts";
import { fling, markScroller } from "./gestures.ts";
import type { Harness, Surface } from "./scenario.ts";
import { seedPhone } from "./seed.ts";

export const harnessOf = (page: Page, surface: Surface): Harness => ({
  surface,
  engine: surface.startsWith("webkit") ? "webkit" : "chromium",
  atRest: () => atRest(page),
  seed: (agents) => seedPhone(agents),
  markScroller,
  fling: (options) => fling(page, options),
});
