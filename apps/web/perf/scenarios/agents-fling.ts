// The Agents list flung four times (#3459 A3: 1889 ms CPU at d6180b2c, the kept-scroll and ScrollArea path).
import { expect } from "@playwright/test";
import { PHONE, scenario } from "../scenario.ts";
import { agentRow } from "../screens.ts";

export default scenario({
  name: "agents-fling",
  surfaces: PHONE,
  async setup(page, h) {
    h.seed();
    await page.goto("/");
    await expect(agentRow(page, "agent-59")).toBeAttached({ timeout: 30_000 });
    await h.atRest();
    await h.markScroller(page.getByRole("main"), "y");
  },
  run: (_page, h) => h.fling(),
});
