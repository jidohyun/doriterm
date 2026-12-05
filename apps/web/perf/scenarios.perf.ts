// Every scenario in perf/scenarios/ (perf/scenario.ts), one test each, on every surface it names. PERF_SCENARIOS
// (comma-separated names) narrows the run.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { endOwnTerminals } from "../e2e/own-terminals.ts";
import { test } from "./fixtures.ts";
import { harnessOf } from "./harness.ts";
import { measure } from "./measure.ts";
import { type Scenario, SURFACES, type Surface } from "./scenario.ts";

endOwnTerminals();

const DIR = join(import.meta.dirname, "scenarios");
const ONLY = new Set((process.env["PERF_SCENARIOS"] ?? "").split(",").filter((name) => name !== ""));
const isSurface = (name: string): name is Surface => SURFACES.some((surface) => surface === name);

const modules = readdirSync(DIR)
  .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
  .toSorted();
const scenarios: Scenario<unknown>[] = [];
for (const file of modules) {
  // oxlint-disable-next-line no-await-in-loop -- modules load in name order, so the test order is stable
  const loaded: { default: Scenario<unknown> | readonly Scenario<unknown>[] } = await import(join(DIR, file));
  scenarios.push(...[loaded.default].flat());
}
const names = scenarios.map((each) => each.name);
const twice = names.filter((name, at) => names.indexOf(name) !== at);
if (twice.length > 0) throw new Error(`perf scenarios share a name: ${twice.join(", ")}`);

for (const each of scenarios.filter((one) => ONLY.size === 0 || ONLY.has(one.name))) {
  test(each.name, async ({ page }, info) => {
    const surface = info.project.name;
    if (!isSurface(surface)) throw new Error(`${surface} is not a perf surface`);
    test.skip(!each.surfaces.includes(surface), each.skip?.[surface] ?? `${each.name} does not run on ${surface}`);
    const h = harnessOf(page, surface);
    const context = await each.setup(page, h);
    await h.atRest();
    await measure(page, each.name, async () => {
      await each.run(page, h, context);
      await h.atRest();
    });
  });
}
