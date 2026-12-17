import type { GhosttyCore } from "@wterm/ghostty";
import type { CoreOptions } from "./engine-pool.ts";
import type {
  CellExtras,
  ColorOverrides,
  CursorState,
  FromWorker,
  Snapshot,
  ThemeColors,
  ToWorker,
} from "./worker-protocol.ts";

const DEFAULT_COLOR = 256;
const UNDERLINE_STYLES = ["none", "single", "double", "curly", "dotted", "dashed"] as const;
const BLANK_CELL = { char: 32, fg: DEFAULT_COLOR, bg: DEFAULT_COLOR, flags: 0, width: 1 };
const encoder = new TextEncoder();

interface Cell {
  char: number;
  fg: number;
  bg: number;
  flags: number;
  width: number;
  underlineStyle?: string;
  underlineRgb?: number;
  fgRgb?: number;
  bgRgb?: number;
  spacerHead?: boolean;
}

/** Terminals are spread over a few workers, each parsing its own terminals' output in parallel with the others. */
const WORKERS = Math.max(1, Math.min(4, Math.floor((globalThis.navigator?.hardwareConcurrency ?? 2) / 2)));
const workers: Worker[] = [];
const cores = new Map<number, WorkerCore>();
let nextId = 1;

function workerFor(id: number): Worker {
  const index = id % WORKERS;
  let worker = workers[index];
  if (worker === undefined) {
    worker = new Worker(new URL("./core-worker.ts", import.meta.url), { type: "module" });
    worker.addEventListener("message", (event: MessageEvent<FromWorker>) => {
      const message = event.data;
      const core = cores.get(message.id);
      if (message.t === "snapshot") core?.receive(message);
      else
        queueMicrotask(() => {
          throw new Error(`terminal worker: ${message.message}`);
        });
    });
    workers[index] = worker;
  }
  return worker;
}

/**
 * A terminal core whose VT parser runs in a worker. Writes are sent there; each state the worker reports replaces this
 * one, and the update listener (WTerm's `_onCoreUpdate`) delivers its side outputs and draws it. Reads answer from the
 * last state reported, so they never wait on the worker.
 *
 * Prototype: scrollback contents, tracked positions, prompt jumps and Kitty images are not mirrored (scrollback reads
 * answer blank, the rest null).
 */
export class WorkerCore {
  readonly #id = nextId++;
  readonly #worker: Worker;
  readonly #wasmUrl: string;
  readonly #options: CoreOptions;
  #cols = 0;
  #rows = 0;
  #snapshot: Snapshot | null = null;
  #view: DataView | null = null;
  #extras = new Map<number, CellExtras>();
  #dirty = new Uint8Array(0);
  #responses: string[] = [];
  #bells = 0;
  #titles: string[] = [];
  #clipboard: string[] = [];
  #shell: unknown[] = [];
  #directories: string[] = [];
  #listener: (() => void) | null = null;
  #disposed = false;

  constructor(wasmUrl: string, options: CoreOptions) {
    this.#wasmUrl = wasmUrl;
    this.#options = options;
    this.#worker = workerFor(this.#id);
    cores.set(this.#id, this);
  }

  #send(message: ToWorker, transfer: Transferable[] = []): void {
    if (!this.#disposed) this.#worker.postMessage(message, transfer);
  }

  receive(snapshot: Snapshot): void {
    if (this.#disposed) return;
    this.#snapshot = snapshot;
    this.#view = new DataView(snapshot.cells.buffer, snapshot.cells.byteOffset, snapshot.cells.byteLength);
    this.#extras = new Map(snapshot.extras);
    if (this.#dirty.length !== snapshot.rows) this.#dirty = new Uint8Array(snapshot.rows).fill(1);
    else
      for (let row = 0; row < snapshot.rows; row++)
        this.#dirty[row] = (this.#dirty[row] ?? 0) | (snapshot.dirty[row] ?? 0);
    this.#responses.push(...snapshot.responses);
    this.#bells += snapshot.bells;
    if (snapshot.title !== null) this.#titles.push(snapshot.title);
    if (snapshot.clipboard !== null) this.#clipboard.push(snapshot.clipboard);
    if (snapshot.shell !== null) this.#shell.push(snapshot.shell);
    if (snapshot.workingDirectory !== null) this.#directories.push(snapshot.workingDirectory);
    this.#listener?.();
  }

  setUpdateListener(listener: (() => void) | null): void {
    this.#listener = listener;
  }

  init(cols: number, rows: number): void {
    this.#cols = cols;
    this.#rows = rows;
    this.#dirty = new Uint8Array(rows).fill(1);
    this.#send({ t: "init", id: this.#id, wasmUrl: this.#wasmUrl, options: this.#options, cols, rows });
  }

  resize(cols: number, rows: number): void {
    this.#cols = cols;
    this.#rows = rows;
    this.#dirty = new Uint8Array(rows).fill(1);
    this.#send({ t: "resize", id: this.#id, cols, rows });
  }

  writeRaw(data: Uint8Array): void {
    const bytes = data.slice();
    this.#send({ t: "write", id: this.#id, bytes }, [bytes.buffer]);
  }

  writeString(text: string): void {
    const bytes = encoder.encode(text);
    this.#send({ t: "write", id: this.#id, bytes }, [bytes.buffer]);
  }

  setThemeColors(colors: ThemeColors, options?: { readonly quiet?: boolean }): void {
    this.#send({
      t: "theme",
      id: this.#id,
      colors: { ...colors, palette: [...colors.palette] },
      quiet: options?.quiet ?? false,
    });
  }

  setScrollbackLines(lines: number): void {
    this.#send({ t: "scrollback", id: this.#id, lines });
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#send({ t: "dispose", id: this.#id });
    this.#disposed = true;
    cores.delete(this.#id);
  }

  getCols(): number {
    return this.#cols;
  }

  getRows(): number {
    return this.#rows;
  }

  /** The packed viewport the worker sent, for a renderer that decodes it in place (GpuGrid.updateRow). */
  viewportCells(): { view: DataView; cellBytes: number; cols: number; size: number } | null {
    const snapshot = this.#snapshot;
    const view = this.#view;
    return snapshot && view
      ? { view, cellBytes: snapshot.cellBytes, cols: snapshot.cols, size: view.byteLength }
      : null;
  }

  getCell(row: number, col: number): Cell {
    const snapshot = this.#snapshot;
    const view = this.#view;
    if (!snapshot || !view || col >= snapshot.cols || row >= snapshot.rows) return BLANK_CELL;
    const bytes = snapshot.cellBytes;
    const at = (row * snapshot.cols + col) * bytes;
    if (at + bytes > view.byteLength) return BLANK_CELL;
    const codepoint = view.getUint32(at, true);
    const flags = view.getUint8(at + 10);
    const width = view.getUint8(at + 11);
    const colorFlags = view.getUint8(at + 12);
    const content = view.getUint8(at + 13);
    if (codepoint === 0 && flags === 0 && colorFlags === 0 && (content & 6) === 0 && width !== 0) return BLANK_CELL;
    const cell: Cell = { char: codepoint || 32, fg: DEFAULT_COLOR, bg: DEFAULT_COLOR, flags, width };
    if (bytes >= 20) {
      cell.underlineStyle = UNDERLINE_STYLES[view.getUint8(at + 16)] ?? "none";
      if (colorFlags & 4)
        cell.underlineRgb = (view.getUint8(at + 17) << 16) | (view.getUint8(at + 18) << 8) | view.getUint8(at + 19);
    }
    if (content & 3) Object.assign(cell, this.#extras.get(row * snapshot.cols + col));
    if (content & 4) cell.spacerHead = true;
    if (colorFlags & 1)
      cell.fgRgb = (view.getUint8(at + 4) << 16) | (view.getUint8(at + 5) << 8) | view.getUint8(at + 6);
    if (colorFlags & 2)
      cell.bgRgb = (view.getUint8(at + 7) << 16) | (view.getUint8(at + 8) << 8) | view.getUint8(at + 9);
    return cell;
  }

  isDirtyRow(row: number): boolean {
    return this.#dirty[row] === 1;
  }

  clearDirty(): void {
    this.#dirty.fill(0);
  }

  getRowMetadata(row: number): { wrapsToNext: boolean; continuesPrevious: boolean } | null {
    const flags = this.#snapshot?.rowFlags[row] ?? -1;
    return flags < 0 ? null : { wrapsToNext: (flags & 1) !== 0, continuesPrevious: (flags & 2) !== 0 };
  }

  getCursor(): CursorState {
    return this.#snapshot ? { ...this.#snapshot.cursor } : { row: 0, col: 0, visible: false };
  }

  cursorKeysApp(): boolean {
    return this.#snapshot?.modes.cursorKeysApp ?? false;
  }

  bracketedPaste(): boolean {
    return this.#snapshot?.modes.bracketedPaste ?? false;
  }

  usingAltScreen(): boolean {
    return this.#snapshot?.modes.usingAltScreen ?? false;
  }

  mouseTracking(): number {
    return this.#snapshot?.modes.mouseTracking ?? 0;
  }

  mouseSgr(): boolean {
    return this.#snapshot?.modes.mouseSgr ?? false;
  }

  mouseEncoding(): string | null {
    return this.#snapshot?.modes.mouseEncoding ?? null;
  }

  focusEvents(): boolean {
    return this.#snapshot?.modes.focusEvents ?? false;
  }

  synchronizedOutput(): boolean {
    return this.#snapshot?.modes.synchronizedOutput ?? false;
  }

  synchronizedOutputGeneration(): number {
    return this.#snapshot?.modes.synchronizedOutputGeneration ?? 0;
  }

  modifyOtherKeys(): number {
    return this.#snapshot?.modes.modifyOtherKeys ?? 0;
  }

  kittyKeyboardFlags(): number {
    return this.#snapshot?.modes.kittyKeyboardFlags ?? 0;
  }

  getColorOverrides(): ColorOverrides {
    return { ...this.#snapshot?.colorOverrides };
  }

  getScrollbackCount(): number {
    return this.#snapshot?.scrollbackCount ?? 0;
  }

  getScrollbackDiscardedCount(): number {
    return this.#snapshot?.scrollbackDiscardedCount ?? 0;
  }

  getScrollbackCell(): Cell {
    return BLANK_CELL;
  }

  getScrollbackLineLen(): number {
    return 0;
  }

  getScrollbackRowMetadata(): null {
    return null;
  }

  getResponse(): string | null {
    return this.#responses.shift() ?? null;
  }

  getBellCount(): number {
    const bells = this.#bells;
    this.#bells = 0;
    return bells;
  }

  getTitle(): string | null {
    return this.#titles.shift() ?? null;
  }

  getClipboardWrite(): string | null {
    return this.#clipboard.shift() ?? null;
  }

  getShellIntegrationState(): unknown {
    return this.#shell.shift() ?? null;
  }

  getWorkingDirectory(): string | null {
    return this.#directories.shift() ?? null;
  }

  trackPosition(): null {
    return null;
  }

  findPrompt(): null {
    return null;
  }

  getGraphicsState(): null {
    return null;
  }

  getGraphicsImage(): null {
    return null;
  }

  getResourceState(): Record<string, never> {
    return {};
  }

  getUnhandledSequences(): never[] {
    return [];
  }
}

export function loadWorkerCore(wasmUrl: string, options: CoreOptions = {}): Promise<GhosttyCore> {
  return Promise.resolve(new WorkerCore(wasmUrl, options) as unknown as GhosttyCore);
}
