import { mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { startShell } from "./agents.ts";
import { setCoreDoc } from "./core-doc.ts";
import { expect, test } from "./fixtures.ts";
import { LAYOUT_DOC } from "./layout-doc.ts";
import { hcOn } from "./machine-switch.ts";

test.use({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });

const started: string[] = [];
test.afterEach(() => {
  for (const address of started.splice(0)) hcOn("host", ["kill", address]);
});

/**
 * A terminal whose program writes the pty's size to a file each time the pty takes one: each size is one SIGWINCH, and a
 * trapped signal ends `wait` at once, so no size waits on a sleep. The sizes read as [rows, cols], the first one first.
 */
function sizeLogger(): { readonly address: string; readonly sizes: () => (readonly [number, number])[] } {
  const log = join(realpathSync(mkdtempSync(join(tmpdir(), "pane-resize-pty-"))), "sizes");
  const script = `trap 'stty size >> ${log}' WINCH; stty size > ${log}; while :; do sleep 60 & wait $!; done`;
  const out = hcOn("host", ["run", "--bg", "--name", "resize-pty", "--label", "space=api", "--", "sh", "-c", script]);
  const answer: unknown = JSON.parse(out);
  if (typeof answer !== "object" || answer === null || !("address" in answer)) throw new Error(out);
  const address = String(answer.address);
  started.push(address);
  const sizes = (): (readonly [number, number])[] =>
    readFileSync(log, "utf8")
      .split("\n")
      .filter((line) => /^\d+ \d+$/.test(line))
      .map((line) => {
        const [rows = 0, cols = 0] = line.split(" ").map(Number);
        return [rows, cols] as const;
      });
  return { address, sizes };
}

/** Presses at `from` and moves `steps` times by `by` pixels, each move in a frame of its own, as a person's drag does. */
async function dragBy(page: Page, from: { x: number; y: number }, steps: number, by: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let step = 1; step <= steps; step += 1) {
    // oxlint-disable-next-line no-await-in-loop -- each move lands in a frame of its own
    await page.mouse.move(from.x + step * by, from.y);
    // oxlint-disable-next-line no-await-in-loop -- as above
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  }
}

test("a divider drag sizes the terminal's pty once, when it ends, at the grid it ends on (#3459)", async ({ page }) => {
  const logger = sizeLogger();
  const other = startShell("host", "resize-other");
  started.push(other);
  setCoreDoc(LAYOUT_DOC, {
    spaces: [
      {
        folder: "/tmp",
        id: "spc-resize",
        name: "",
        tabs: [
          {
            id: "tb-r",
            name: "resize",
            root: {
              children: [
                { content: { terminal: logger.address }, id: "p-t", type: "block" },
                { content: { terminal: other }, id: "p-o", type: "block" },
              ],
              id: "tb-r",
              type: "row",
            },
          },
        ],
      },
    ],
  });
  await page.goto("/");
  await expect(page.locator(`[data-terminal="${logger.address}"]`)).toHaveAttribute("data-ready", "true", {
    timeout: 15_000,
  });
  // The pty has taken the grid the view attached with: the size the drag starts from.
  await expect.poll(() => logger.sizes().length, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  const before = logger.sizes();
  const [rows, cols] = before.at(-1) ?? [0, 0];

  const divider = page.locator('[role="separator"][data-container="tb-r"]');
  const line = await divider.boundingBox();
  if (line === null) throw new Error("no divider");
  await dragBy(page, { x: line.x + line.width / 2, y: line.y + line.height / 2 }, 16, 20);
  // Sixteen steps of the line, and the program has been asked to redraw for none of them.
  expect(logger.sizes()).toEqual(before);

  await page.mouse.up();
  await expect.poll(() => logger.sizes().length, { timeout: 15_000 }).toBe(before.length + 1);
  // The one size is the grid the pane ends at: 320 pixels wider, the same rows.
  const [rowsAfter, colsAfter] = logger.sizes().at(-1) ?? [0, 0];
  expect(rowsAfter).toBe(rows);
  expect(colsAfter).toBeGreaterThan(cols + 20);

  // A keyboard step still sizes it, once.
  await divider.focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => logger.sizes().length, { timeout: 15_000 }).toBe(before.length + 2);
});
