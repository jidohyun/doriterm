// A new terminal from the header's New tab, until its shell prompt shows (#3459 A3 "terminal").
import { expect } from "@playwright/test";
import { PHONE, scenario } from "../scenario.ts";
import { agentsHeading, shownTerminal } from "../screens.ts";

export default scenario({
  name: "terminal-open",
  surfaces: PHONE,
  async setup(page) {
    await page.goto("/");
    await expect(agentsHeading(page)).toBeVisible({ timeout: 30_000 });
  },
  async run(page) {
    await page.getByRole("banner").getByRole("button", { name: "New tab" }).click();
    await expect(shownTerminal(page)).toContainText("$", { timeout: 20_000 });
  },
});
