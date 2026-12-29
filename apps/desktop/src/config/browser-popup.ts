import { browsableUrl } from "../shared/browser.ts";

/** What a browser pane's `window.open` or target=_blank link becomes. */
export type BrowserWindowOpenDecision =
  | { readonly kind: "popup"; readonly width: number; readonly height: number }
  | { readonly kind: "navigate"; readonly url: string }
  | { readonly kind: "deny" };

export interface BrowserWindowOpenInput {
  readonly url: string;
  readonly disposition: string;
  readonly features: string;
  readonly driven: boolean;
}

const DEFAULT_WIDTH = 520;
const DEFAULT_HEIGHT = 680;
const MIN_WIDTH = 360;
const MAX_WIDTH = 1200;
const MIN_HEIGHT = 400;
const MAX_HEIGHT = 900;

function parseDimension(
  features: string,
  name: "width" | "height",
  fallback: number,
  min: number,
  max: number,
): number {
  const match = new RegExp(`(?:^|[,\\s])${name}\\s*=\\s*(\\d+)(?=$|[,\\s])`, "i").exec(features);
  if (match === null) return fallback;
  const parsed = Number(match[1]);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

const isBlankPopupUrl = (url: string): boolean => url === "" || url === "about:blank";

/**
 * Allows popup windows (`disposition === "new-window"`, e.g. OAuth sign-in dialogs using `window.opener`) for
 * http(s) and `about:blank` URLs while a person uses the pane. Regular new-tab links stay in the same pane,
 * agent-driven panes never open popups, and non-web schemes are always refused.
 */
export function browserWindowOpen(input: BrowserWindowOpenInput): BrowserWindowOpenDecision {
  const target = browsableUrl(input.url);
  if (!input.driven && input.disposition === "new-window" && (target !== null || isBlankPopupUrl(input.url))) {
    return {
      kind: "popup",
      width: parseDimension(input.features, "width", DEFAULT_WIDTH, MIN_WIDTH, MAX_WIDTH),
      height: parseDimension(input.features, "height", DEFAULT_HEIGHT, MIN_HEIGHT, MAX_HEIGHT),
    };
  }
  return target === null ? { kind: "deny" } : { kind: "navigate", url: target };
}
