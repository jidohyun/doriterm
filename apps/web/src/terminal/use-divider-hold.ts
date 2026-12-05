import type { TerminalStream } from "@doriface/client";
import type { WTerm } from "@wterm/react";
import { type RefObject, useEffect } from "react";
import { isPaneResizing, onPaneResizing } from "../layout/pane-resizing.ts";
import { fitGrid, type HostSize } from "./host-size.ts";

/**
 * A divider drag (#3459): the grid keeps the rows it last drew while the pane's box moves under it, clipped by a
 * narrower box and on the terminal's background in a wider one, never reflowed half way, and the host hears none of
 * the steps (HostSize.hold). Let go, the grid fits the final box once and that size reaches the host once.
 */
export function useDividerHold(
  wt: WTerm | null,
  host: { readonly size: HostSize; readonly stream: RefObject<TerminalStream | null> },
): void {
  useEffect(() => {
    if (wt === null) return undefined;
    // Whether this hold turned the fit off: a view drawing at another viewer's grid has it off already, and keeps it so.
    let paused = false;
    const end = (): void => {
      if (!paused) return;
      paused = false;
      wt.autoResize = true;
      fitGrid(wt);
      host.size.release(host.stream.current);
    };
    const follow = (): void => {
      if (!isPaneResizing()) return end();
      if (paused || !wt.autoResize) return;
      paused = true;
      wt.autoResize = false;
      host.size.hold();
    };
    follow();
    const stop = onPaneResizing(follow);
    return () => {
      stop();
      end();
    };
  }, [wt, host.size, host.stream]);
}
