// Six key-bar keys tapped in a row, each sent to the shell (#3459 A3 "keybar").
import { key, openPhoneTerminal } from "../../e2e/phone-key-bar.ts";
import { PHONE, scenario } from "../scenario.ts";

export default scenario({
  name: "keybar-taps",
  surfaces: PHONE,
  setup: (page) => openPhoneTerminal(page, 393).then(() => undefined),
  async run(page) {
    for (const name of ["Tab", "Escape", "Up arrow", "Down arrow", "Left arrow", "Right arrow"]) {
      // oxlint-disable-next-line no-await-in-loop -- taps land one after another, as a finger's do
      await key(page, name).click();
    }
  },
});
