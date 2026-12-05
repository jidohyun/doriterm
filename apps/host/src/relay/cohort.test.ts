import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COHORT_FILE, COHORT_VAR, relayCohort } from "./cohort.ts";

const root = mkdtempSync(join(tmpdir(), "dh-cohort-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function stateDir(file?: string): string {
  const dir = mkdtempSync(join(root, "s-"));
  if (file !== undefined) writeFileSync(join(dir, COHORT_FILE), file);
  return dir;
}

test("a host with no variable, no CI and no file declares no cohort: product use, as before", () => {
  expect(relayCohort({}, stateDir())).toBeUndefined();
  expect(relayCohort({}, join(root, "never-made"))).toBeUndefined();
});

test.each([
  [{ [COHORT_VAR]: "internal", CI: "true" }, "test", "internal"],
  [{ [COHORT_VAR]: "test" }, "internal\n", "test"],
  [{ CI: "true" }, "internal", "test"],
  [{ CI: "1" }, undefined, "test"],
  [{}, "internal\n", "internal"],
  [{ CI: "false" }, "internal", "internal"],
  [{ CI: "" }, undefined, undefined],
  [{ [COHORT_VAR]: "staging" }, undefined, undefined],
  [{}, "everyone", undefined],
] as const)("env %p with file %p declares %p", (env, file, expected) => {
  expect(relayCohort(env, stateDir(file))).toBe(expected);
});

test("a state dir whose cohort file cannot be read fails the start instead of counting the host as product", () => {
  const dir = stateDir();
  mkdirSync(join(dir, COHORT_FILE));
  expect(() => relayCohort({}, dir)).toThrow();
});
