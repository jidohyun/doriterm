// Phone screens the scenarios start from, reached the way a person does: tap by tap, each step waited out to rest.
import { type Page, expect } from "@playwright/test";
import { atRest } from "../e2e/at-rest.ts";

export const agentsHeading = (page: Page) => page.getByRole("heading", { name: "Agents" });
export const shownTerminal = (page: Page) => page.locator("[data-terminal]").first();
export const agentRow = (page: Page, name = "agent-00") =>
  page
    .getByRole("main")
    .getByRole("button", { name: new RegExp(`\\b${name}\\b`) })
    .first();

/** The Agents list with the seeded agents drawn. */
export async function onAgents(page: Page): Promise<void> {
  await page.goto("/");
  await expect(agentRow(page)).toBeVisible({ timeout: 30_000 });
  await atRest(page);
}

/** Opens agent-00's terminal from the Agents list. */
export async function openAgent(page: Page): Promise<void> {
  await agentRow(page).click();
  await expect(shownTerminal(page)).toBeVisible({ timeout: 20_000 });
  await atRest(page);
}

/** The Back button of the phone's header. */
export const backButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: /^Back/ });

/** Opens Settings from the Agents screen, at `section`. */
export async function openSettings(page: Page, section: string): Promise<void> {
  await page.goto("/");
  await expect(agentsHeading(page)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Settings" }).first().click();
  await page.locator("[data-settings-sheet]").getByRole("button", { name: section, exact: true }).first().click();
  await atRest(page);
}
