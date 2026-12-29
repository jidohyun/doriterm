import { expect, test } from "bun:test";
import { browserWindowOpen } from "../src/config/browser-popup.ts";
import { browsableUrl, isBrowserBounds, parseBrowserCommand } from "../src/shared/browser.ts";

test("only http and https pages load in a browser pane, never with credentials in the URL", () => {
  expect(browsableUrl("https://example.com/a")).toBe("https://example.com/a");
  expect(browsableUrl("http://localhost:5173")).toBe("http://localhost:5173/");
  for (const bad of ["file:///etc/passwd", "app://doriterm/", "javascript:alert(1)", "https://u:p@example.com/", 7]) {
    expect(browsableUrl(bad)).toBeNull();
  }
});

test("commands and boxes from the page are parsed, never trusted", () => {
  expect(parseBrowserCommand({ kind: "back" })).toEqual({ kind: "back" });
  expect(parseBrowserCommand({ kind: "navigate", url: "https://a.example" })).toEqual({
    kind: "navigate",
    url: "https://a.example/",
  });
  expect(parseBrowserCommand({ kind: "navigate", url: "file:///x" })).toBeNull();
  expect(parseBrowserCommand({ kind: "exec" })).toBeNull();
  expect(parseBrowserCommand({ kind: "zoom", factor: 1.5 })).toEqual({ kind: "zoom", factor: 1.5 });
  for (const factor of [0, 9, "2", Number.NaN]) expect(parseBrowserCommand({ kind: "zoom", factor })).toBeNull();
  expect(isBrowserBounds({ x: 0, y: 0, width: 10, height: 10 })).toBe(true);
  expect(isBrowserBounds({ x: 0, y: 0, width: -1, height: 10 })).toBe(false);
  expect(isBrowserBounds({ x: Number.NaN, y: 0, width: 1, height: 1 })).toBe(false);
});

test("browser pane window.open allows clamped OAuth popups only for person-driven web URLs and about:blank", () => {
  expect(
    browserWindowOpen({
      url: "https://accounts.example/oauth",
      disposition: "new-window",
      features: "width=500,height=640,popup",
      driven: false,
    }),
  ).toEqual({ kind: "popup", width: 500, height: 640 });
  expect(
    browserWindowOpen({
      url: "about:blank",
      disposition: "new-window",
      features: "width=50,height=5000",
      driven: false,
    }),
  ).toEqual({ kind: "popup", width: 360, height: 900 });
  expect(
    browserWindowOpen({
      url: "https://docs.example/page",
      disposition: "foreground-tab",
      features: "",
      driven: false,
    }),
  ).toEqual({ kind: "navigate", url: "https://docs.example/page" });
  expect(
    browserWindowOpen({
      url: "https://accounts.example/oauth",
      disposition: "new-window",
      features: "width=500,height=640",
      driven: true,
    }),
  ).toEqual({ kind: "navigate", url: "https://accounts.example/oauth" });
  expect(
    browserWindowOpen({
      url: "about:blank",
      disposition: "new-window",
      features: "popup",
      driven: true,
    }),
  ).toEqual({ kind: "deny" });
  for (const bad of ["file:///etc/passwd", "app://doriface/", "javascript:alert(1)", "https://u:p@example.com/"]) {
    expect(
      browserWindowOpen({ url: bad, disposition: "new-window", features: "width=500,height=640", driven: false }),
    ).toEqual({ kind: "deny" });
  }
});
