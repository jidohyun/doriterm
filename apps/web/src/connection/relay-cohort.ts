import { declareRelayCohort, type RelayCohort, relayCohortOf } from "@doriface/relay-client";
import type { StorageLike } from "../storage/guarded.ts";

export const COHORT_KEY = "doriterm.relay-cohort";
export const COHORT_PARAM = "relay-cohort";

/**
 * Declares this device's relay cohort (doriface docs/transport.md, "Counting cohort"): a build made for tests carries
 * `test`; otherwise an operator's device opts in once by opening the app with `?relay-cohort=internal` (`none` opts
 * out), which this device then keeps. A device that never opts in is product use, as before.
 */
export function startRelayCohort(
  storage: StorageLike,
  search: string,
  built: string | undefined,
): RelayCohort | undefined {
  const asked = new URLSearchParams(search).get(COHORT_PARAM);
  if (asked === "none") storage.removeItem(COHORT_KEY);
  else if (relayCohortOf(asked) !== undefined && asked !== null) storage.setItem(COHORT_KEY, asked);
  const cohort = relayCohortOf(built) ?? relayCohortOf(storage.getItem(COHORT_KEY));
  declareRelayCohort(cohort);
  return cohort;
}
