import { declareRelayCohort, type RelayCohort, relayCohortOf } from "@doriface/relay-client";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const COHORT_VAR = "DORITERM_RELAY_COHORT";
/** The opt-in file in the host's state dir that marks an operator's own machine (`internal`) for good. */
export const COHORT_FILE = "relay-cohort";

/**
 * The cohort this host's uplink declares (wire/cohort.ts): $DORITERM_RELAY_COHORT when it names one, else `test` under
 * CI, else the word in `<stateDir>/relay-cohort`, else none, which is product use.
 */
export function relayCohort(
  env: Readonly<Record<string, string | undefined>>,
  stateDir: string,
): RelayCohort | undefined {
  const named = relayCohortOf(env[COHORT_VAR]);
  if (named !== undefined) return named;
  const ci = env["CI"];
  if (ci !== undefined && ci !== "" && ci !== "false" && ci !== "0") return "test";
  let file: string;
  try {
    file = readFileSync(join(stateDir, COHORT_FILE), "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
  return relayCohortOf(file.trim());
}

/** Resolves the cohort and declares it for this process, so the host's own client dials (mesh, connect) carry it too. */
export function declaredCohort(
  env: Readonly<Record<string, string | undefined>>,
  stateDir: string,
): RelayCohort | undefined {
  const cohort = relayCohort(env, stateDir);
  declareRelayCohort(cohort);
  return cohort;
}
