// Opening a space's first tab from the Spaces screen (#3459 A3).
import { expect } from "@playwright/test";
import { PHONE, scenario } from "../scenario.ts";

export default scenario({
  name: "space-tab-open",
  surfaces: PHONE,
  async setup(page, h) {
    const seeded = h.seed();
    await page.goto("/?v=spaces");
    await page
      .getByRole("main")
      .getByRole("button", { name: /^website\b/ })
      .first()
      .click();
    const tabs = page.getByRole("region", { name: "Tabs" });
    await expect(tabs.getByRole("button").first()).toBeVisible({ timeout: 30_000 });
    return { tabs, first: seeded.tabs["website"]?.[0] ?? "" };
  },
  async run(page, _h, { tabs, first }) {
    await tabs.getByRole("button").first().click();
    await expect(page.locator(`[data-terminal="${first}"]`)).toBeVisible({ timeout: 20_000 });
  },
});
