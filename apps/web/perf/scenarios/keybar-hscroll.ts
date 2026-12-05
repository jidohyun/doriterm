// The phone terminal's key bar slid sideways (#3459 A3 "keybar").
import { keysBar, openPhoneTerminal } from "../../e2e/phone-key-bar.ts";
import { PHONE, scenario } from "../scenario.ts";

export default scenario({
  name: "keybar-hscroll",
  surfaces: PHONE,
  async setup(page, h) {
    await openPhoneTerminal(page, 393);
    await h.markScroller(keysBar(page), "x");
  },
  run: (_page, h) => h.fling({ px: 400, frames: 30, flings: 4 }),
});
