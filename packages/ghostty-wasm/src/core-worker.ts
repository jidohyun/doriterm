/// <reference lib="webworker" />
import { type GhosttyCore, loadGhosttyWasm } from "@wterm/ghostty";
import { EnginePool } from "./engine-pool.ts";
import type { CellExtras, FromWorker, Snapshot, ToWorker } from "./worker-protocol.ts";

interface PackedViewport {
  readonly view: DataView;
  readonly cellBytes: number;
  readonly cols: number;
  readonly size: number;
}
type Core = GhosttyCore & { viewportCells(): PackedViewport | null };

const scope = self as unknown as DedicatedWorkerGlobalScope;
let engines: EnginePool | null = null;
/** Each terminal's operations run in the order the page sent them, after its core has loaded. */
const queues = new Map<number, Promise<Core | null>>();

function post(message: FromWorker, transfer: Transferable[] = []): void {
  scope.postMessage(message, transfer);
}

function snapshot(id: number, core: Core): void {
  const cols = core.getCols();
  const rows = core.getRows();
  const packed = core.viewportCells();
  const cells = packed
    ? new Uint8Array(packed.view.buffer, packed.view.byteOffset, packed.size).slice()
    : new Uint8Array(0);
  const cellBytes = packed?.cellBytes ?? 20;
  const dirty = new Uint8Array(rows);
  const rowFlags = new Int8Array(rows);
  const extras: Array<readonly [number, CellExtras]> = [];
  for (let row = 0; row < rows; row++) {
    dirty[row] = core.isDirtyRow(row) ? 1 : 0;
    const meta = core.getRowMetadata(row);
    rowFlags[row] = meta === null ? -1 : (meta.wrapsToNext ? 1 : 0) | (meta.continuesPrevious ? 2 : 0);
    for (let col = 0; col < cols; col++) {
      const at = (row * cols + col) * cellBytes;
      if (at + cellBytes > cells.byteLength || ((cells[at + 13] ?? 0) & 3) === 0) continue;
      const cell = core.getCell(row, col) as CellExtras;
      extras.push([
        row * cols + col,
        { chars: cell.chars, linkUri: cell.linkUri, linkId: cell.linkId, linkKey: cell.linkKey },
      ]);
    }
  }
  core.clearDirty();
  const responses: string[] = [];
  for (let response = core.getResponse(); response !== null; response = core.getResponse()) responses.push(response);
  const message: Snapshot = {
    t: "snapshot",
    id,
    cols,
    rows,
    cellBytes,
    cells,
    dirty,
    rowFlags,
    extras,
    cursor: core.getCursor(),
    modes: {
      cursorKeysApp: core.cursorKeysApp(),
      bracketedPaste: core.bracketedPaste(),
      usingAltScreen: core.usingAltScreen(),
      mouseTracking: core.mouseTracking(),
      mouseSgr: core.mouseSgr(),
      mouseEncoding: core.mouseEncoding(),
      focusEvents: core.focusEvents(),
      synchronizedOutput: core.synchronizedOutput(),
      synchronizedOutputGeneration: core.synchronizedOutputGeneration(),
      modifyOtherKeys: core.modifyOtherKeys(),
      kittyKeyboardFlags: core.kittyKeyboardFlags(),
    },
    scrollbackCount: core.getScrollbackCount(),
    scrollbackDiscardedCount: core.getScrollbackDiscardedCount(),
    colorOverrides: core.getColorOverrides(),
    responses,
    bells: core.getBellCount(),
    title: core.getTitle(),
    clipboard: core.getClipboardWrite(),
    shell: core.getShellIntegrationState(),
    workingDirectory: core.getWorkingDirectory(),
  };
  post(message, [cells.buffer, dirty.buffer, rowFlags.buffer]);
}

/** Runs `op` on terminal `id` after everything sent before it, then sends the state it left. */
function enqueue(id: number, op: (core: Core) => boolean): void {
  const queue = queues.get(id) ?? Promise.resolve(null);
  queues.set(
    id,
    queue.then((core) => {
      if (core === null) return null;
      try {
        if (op(core)) snapshot(id, core);
      } catch (error) {
        post({ t: "error", id, message: String(error) });
      }
      return core;
    }),
  );
}

scope.addEventListener("message", (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  switch (message.t) {
    case "init": {
      const { id, wasmUrl, options, cols, rows } = message;
      engines ??= new EnginePool(() => loadGhosttyWasm(wasmUrl));
      queues.set(
        id,
        engines.core(options).then(
          (core) => {
            core.init(cols, rows);
            snapshot(id, core as Core);
            return core as Core;
          },
          (error: unknown) => {
            post({ t: "error", id, message: String(error) });
            return null;
          },
        ),
      );
      return;
    }
    case "write":
      enqueue(message.id, (core) => {
        core.writeRaw(message.bytes);
        return true;
      });
      return;
    case "resize":
      enqueue(message.id, (core) => {
        core.resize(message.cols, message.rows);
        return true;
      });
      return;
    case "theme":
      enqueue(message.id, (core) => {
        core.setThemeColors({ ...message.colors, palette: [...message.colors.palette] }, { quiet: message.quiet });
        return true;
      });
      return;
    case "scrollback":
      enqueue(message.id, (core) => {
        core.setScrollbackLines(message.lines);
        return false;
      });
      return;
    case "dispose":
      enqueue(message.id, (core) => {
        core.dispose();
        return false;
      });
      queues.delete(message.id);
      return;
  }
});
