import type { GhosttyCore } from "@wterm/ghostty";
import type { CoreOptions } from "./engine-pool.ts";

export type ColorOverrides = ReturnType<GhosttyCore["getColorOverrides"]>;

export interface ThemeColors {
  readonly foreground: number;
  readonly background: number;
  readonly cursor: number;
  readonly palette: readonly number[];
}

export type ToWorker =
  | {
      readonly t: "init";
      readonly id: number;
      readonly wasmUrl: string;
      readonly options: CoreOptions;
      readonly cols: number;
      readonly rows: number;
    }
  | { readonly t: "write"; readonly id: number; readonly bytes: Uint8Array }
  | { readonly t: "resize"; readonly id: number; readonly cols: number; readonly rows: number }
  | { readonly t: "theme"; readonly id: number; readonly colors: ThemeColors; readonly quiet: boolean }
  | { readonly t: "scrollback"; readonly id: number; readonly lines: number }
  | { readonly t: "dispose"; readonly id: number };

export interface CursorState {
  readonly row: number;
  readonly col: number;
  readonly visible: boolean;
  readonly shape?: "block" | "underline" | "bar";
  readonly blinking?: boolean;
}

/** One cell's fields the packed viewport cannot hold: a grapheme's text and a hyperlink. */
export interface CellExtras {
  readonly chars?: string | undefined;
  readonly linkUri?: string | undefined;
  readonly linkId?: string | undefined;
  readonly linkKey?: string | undefined;
}

/** A terminal's state after the worker wrote what it was sent: what the main thread draws and answers from. */
export interface Snapshot {
  readonly t: "snapshot";
  readonly id: number;
  readonly cols: number;
  readonly rows: number;
  readonly cellBytes: number;
  readonly cells: Uint8Array;
  /** 1 for each row written since the last snapshot. */
  readonly dirty: Uint8Array;
  /** Each row's wrap flags (bit 0 wraps to the next, bit 1 continues the previous), -1 where there are none. */
  readonly rowFlags: Int8Array;
  readonly extras: ReadonlyArray<readonly [number, CellExtras]>;
  readonly cursor: CursorState;
  readonly modes: {
    readonly cursorKeysApp: boolean;
    readonly bracketedPaste: boolean;
    readonly usingAltScreen: boolean;
    readonly mouseTracking: number;
    readonly mouseSgr: boolean;
    readonly mouseEncoding: string | null;
    readonly focusEvents: boolean;
    readonly synchronizedOutput: boolean;
    readonly synchronizedOutputGeneration: number;
    readonly modifyOtherKeys: number;
    readonly kittyKeyboardFlags: number;
  };
  readonly scrollbackCount: number;
  readonly scrollbackDiscardedCount: number;
  readonly colorOverrides: ColorOverrides;
  /** Side outputs the core hands out once: replies to the program, bells, titles, clipboard writes and shell state. */
  readonly responses: readonly string[];
  readonly bells: number;
  readonly title: string | null;
  readonly clipboard: string | null;
  readonly shell: unknown;
  readonly workingDirectory: string | null;
}

export type FromWorker = Snapshot | { readonly t: "error"; readonly id: number; readonly message: string };
