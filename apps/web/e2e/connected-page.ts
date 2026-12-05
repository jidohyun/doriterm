import type { BrowserContext, Page } from "@playwright/test";
import { E2E_HOST_PORT, E2E_TOKEN } from "./config.ts";
import { clearLayouts } from "./layout-doc.ts";
import { pinFonts } from "./pinned-fonts.ts";

/**
 * A page connected to this worker's e2e host, as the `page` fixture makes one, in a context a capture opened itself
 * (capture-motion.e2e.ts, perf/evidence.capture.ts).
 */
export const connectedPage = async (context: BrowserContext): Promise<Page> => {
  const page = await context.newPage();
  await pinFonts(page);
  const settings = { mode: "loopback", relayUrl: "", directUrl: "", hostId: "", token: E2E_TOKEN };
  const loopbackUrl = `ws://127.0.0.1:${E2E_HOST_PORT}/v1/hc`;
  await page.addInitScript(
    (value) => localStorage.setItem("doriface.connection", value),
    JSON.stringify({ ...settings, loopbackUrl }),
  );
  clearLayouts();
  return page;
};
