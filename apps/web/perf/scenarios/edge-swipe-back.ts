// Back from an agent's terminal by the left-edge swipe (#3459 A3).
import { expect } from "@playwright/test";
import { swipe } from "../../e2e/touch-swipe.ts";
import { scenario } from "../scenario.ts";
import { agentsHeading, onAgents, openAgent } from "../screens.ts";

export default scenario({
  name: "edge-swipe-back",
  surfaces: ["chromium-phone"],
  skip: { "webkit-phone": "the swipe is sent as CDP touch events, which only Chromium takes" },
  async setup(page, h) {
    h.seed();
    await onAgents(page);
    await openAgent(page);
  },
  async run(page) {
    await swipe(page, 4, 300, 600);
    await expect(agentsHeading(page)).toBeVisible();
  },
});
