// Four Settings sections flung (#3459 A3: Keybindings 2772 ms CPU at d6180b2c, the ScrollArea viewport path).
import { PHONE, scenario } from "../scenario.ts";
import { openSettings } from "../screens.ts";

export default ["Keybindings", "Terminal", "Appearance", "Machines"].map((section) =>
  scenario({
    name: `settings-${section}-scroll`,
    surfaces: PHONE,
    async setup(page, h) {
      await openSettings(page, section);
      await h.markScroller(page.locator("[data-settings-sheet]"), "y");
    },
    run: (_page, h) => h.fling({ px: 1600 }),
  }),
);
