import { COHORT_VAR } from "../relay/cohort.ts";

/**
 * Every host this run starts inherits the variable and tells the relay it is test traffic, so its fresh key never
 * reaches the product counts. Test runners call it first (Playwright configs, qa scripts); bunfig preloads this module.
 */
export function markTestTraffic(env: Record<string, string | undefined> = process.env): void {
  env[COHORT_VAR] ??= "test";
}

markTestTraffic();
