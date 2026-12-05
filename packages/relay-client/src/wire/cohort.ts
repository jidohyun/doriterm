/**
 * Who an uplink's traffic belongs to, for the relay's anonymous active counts only. A host dials
 * `/v1/host/<hostId>?traffic=test` (e2e runs, CI) or `?traffic=internal` (the operators' own machines), and the relay
 * counts it, and every session to it, apart from product use. Without the query a host counts as product, as before;
 * the value is one of these fixed words, so it adds no identifier.
 */
export const COHORT_QUERY = "traffic";
export const RELAY_COHORTS = ["test", "internal"] as const;
export type RelayCohort = (typeof RELAY_COHORTS)[number];

/** The cohort `value` names, or undefined for none or any other text. */
export const relayCohortOf = (value: string | null | undefined): RelayCohort | undefined =>
  RELAY_COHORTS.find((cohort) => cohort === value);

let declared: RelayCohort | undefined;

/**
 * Declares this process's cohort once at start (a host from its env, a browser from its build or its opt-in): every
 * client dial that names none carries it, so a test or internal device is counted apart from product use too.
 */
export function declareRelayCohort(cohort: RelayCohort | undefined): void {
  declared = cohort;
}

export const declaredRelayCohort = (): RelayCohort | undefined => declared;
