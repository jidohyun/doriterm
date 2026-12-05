// Back from an agent's terminal to the Agents list by the header's button (#3459 A3).
import { expect } from "@playwright/test";
import { PHONE, scenario } from "../scenario.ts";
import { agentsHeading, backButton, onAgents, openAgent } from "../screens.ts";

export default scenario({
  name: "agent-back",
  surfaces: PHONE,
  async setup(page, h) {
    h.seed();
    await onAgents(page);
    await openAgent(page);
  },
  async run(page) {
    await backButton(page).click();
    await expect(agentsHeading(page)).toBeVisible();
  },
});
