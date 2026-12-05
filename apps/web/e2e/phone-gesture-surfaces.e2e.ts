// The phone's gesture surfaces (#3459 P2, design 3.3): a pushed screen holds no blocking touch listener at rest, so the
// compositor scrolls a list or the terminal on its own; only a touch that lands on the leading edge, the one that can
// become Back, waits on the page for its moves. And no scroller hands a drag on past its end to the page.
import { devices, type Page } from "@playwright/test";
import { atRest } from "./at-rest.ts";
import { expect, test } from "./fixtures.ts";
import { openPhoneTerminal } from "./phone-key-bar.ts";
import { endOwnTerminals } from "./own-terminals.ts";

endOwnTerminals();

const { defaultBrowserType: _engine, ...phone } = devices["iPhone 14"];
test.use({ ...phone, viewport: { width: 390, height: 844 }, serviceWorkers: "block" });

/** Counts, per page, the `touchmove` listeners on elements that may cancel the move (not passive), as they come and go. */
const countBlocking = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    type Held = {
      readonly target: EventTarget;
      readonly listener: EventListenerOrEventListenerObject;
      readonly capture: boolean;
    };
    const held: Held[] = [];
    const at = (target: EventTarget, listener: EventListenerOrEventListenerObject, capture: boolean): number =>
      held.findIndex((each) => each.target === target && each.listener === listener && each.capture === capture);
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    EventTarget.prototype.addEventListener = function (type, listener, options) {
      const passive = typeof options === "object" && options.passive === true;
      const capture = typeof options === "boolean" ? options : options?.capture === true;
      if (
        type === "touchmove" &&
        listener !== null &&
        this instanceof Element &&
        !passive &&
        at(this, listener, capture) === -1
      )
        held.push({ target: this, listener, capture });
      add.call(this, type, listener, options);
    };
    EventTarget.prototype.removeEventListener = function (type, listener, options) {
      const capture = typeof options === "boolean" ? options : options?.capture === true;
      const index = type === "touchmove" && listener !== null ? at(this, listener, capture) : -1;
      if (index !== -1) held.splice(index, 1);
      remove.call(this, type, listener, options);
    };
    Reflect.set(
      window,
      "blockingTouchMoves",
      () => held.filter((each) => each.target instanceof Node && each.target.isConnected).length,
    );
  });
};

const blockingNow = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const read: unknown = Reflect.get(window, "blockingTouchMoves");
    return typeof read === "function" ? Number(read()) : Number.NaN;
  });

test("a pushed terminal screen holds no blocking touchmove at rest; an edge touch takes one and lets it go on lift", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "the touches are sent as CDP touch events, which only Chromium takes");
  await countBlocking(page);
  await openPhoneTerminal(page);
  expect(await blockingNow(page), "at rest the compositor scrolls the screen on its own").toBe(0);

  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 4, y: 420 }] });
    expect(await blockingNow(page), "a touch on the leading edge may become Back").toBeGreaterThan(0);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await atRest(page);
    expect(await blockingNow(page), "lifted, the screen is passive again").toBe(0);
  } finally {
    await cdp.detach();
  }
});

/** Every element on the page that scrolls along an axis, and whether it stops a drag at its end on that axis. */
const scrollers = (page: Page) =>
  page.evaluate(() => {
    const loose: string[] = [];
    for (const element of document.querySelectorAll("*")) {
      if (element === document.documentElement || element === document.body) continue;
      const style = getComputedStyle(element);
      const slot = element.getAttribute("data-slot");
      const name = `${element.tagName.toLowerCase()}${slot === null ? "" : `[data-slot=${slot}]`}.${[...element.classList].slice(0, 4).join(".")}`;
      if (["auto", "scroll"].includes(style.overflowY) && style.overscrollBehaviorY === "auto")
        loose.push(`${name} (y)`);
      if (["auto", "scroll"].includes(style.overflowX) && style.overscrollBehaviorX === "auto")
        loose.push(`${name} (x)`);
    }
    return loose;
  });

test("no scroller on the phone's screens hands a drag on past its end to the page", async ({ page }) => {
  const loose = new Set<string>();
  const look = async (): Promise<void> => {
    await atRest(page);
    for (const each of await scrollers(page)) loose.add(each);
  };
  await openPhoneTerminal(page);
  await look();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Agents" })).toBeVisible({ timeout: 20_000 });
  await look();
  const sections = page.getByRole("navigation", { name: "Sections" });
  await sections.getByRole("button", { name: "Spaces", exact: true }).click();
  await look();
  await sections.getByRole("button", { name: "Devices", exact: true }).click();
  await look();
  expect([...loose], "each scroller declares overscroll-behavior on the axis it scrolls").toEqual([]);
});
