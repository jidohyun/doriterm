// Opening an agent's terminal from the Agents list (#3459 A3).
import { PHONE, scenario } from "../scenario.ts";
import { onAgents, openAgent } from "../screens.ts";

export default scenario({
  name: "agent-open",
  surfaces: PHONE,
  async setup(page, h) {
    h.seed();
    await onAgents(page);
  },
  run: (page) => openAgent(page),
});
