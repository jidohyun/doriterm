/**
 * Who an uplink's traffic belongs to, for the relay's anonymous active counts only. A host dials
 * `/v1/host/<hostId>?cohort=test` (e2e runs, CI) or `?cohort=internal` (the operators' own machines), and the relay
 * counts it, and every session to it, apart from product use. Without the query a host counts as product, as before;
 * the value is one of these fixed words, so it adds no identifier.
 */
export const COHORT_QUERY = "cohort";
export const RELAY_COHORTS = ["test", "internal"] as const;
export type RelayCohort = (typeof RELAY_COHORTS)[number];

/** The cohort `value` names, or undefined for none or any other text. */
export const relayCohortOf = (value: string | null | undefined): RelayCohort | undefined =>
  RELAY_COHORTS.find((cohort) => cohort === value);
