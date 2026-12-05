// The command palette from the Agents screen (#3459 A3 "jump").
import { expect } from "@playwright/test";
import { PHONE, scenario } from "../scenario.ts";
import { onAgents } from "../screens.ts";

export default scenario({
  name: "jump-open",
  surfaces: PHONE,
  async setup(page, h) {
    h.seed();
    await onAgents(page);
  },
  async run(page) {
    await page.getByRole("button", { name: "Command palette" }).click();
    await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
  },
});
