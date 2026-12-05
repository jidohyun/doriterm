import { type Bezier, bezierAt } from "./spring.ts";

/**
 * How a cubic-bezier move spaces its frames on a display of `hz`: where the moving thing stands frame by frame, so a
 * pop on the first frame or a crawl at the end shows as numbers. Frame n is drawn at n / hz seconds after the move
 * starts; the move is sampled at round(duration / frame) frames, as budget B16 of #3459 measures it.
 */
export interface Spacing {
  readonly frames: number;
  /** Pixels moved in each frame, first frame first. */
  readonly steps: readonly number[];
  /** The first frame's step over the second's: above 1 the move starts faster than it goes on, a pop. */
  readonly launch: number;
  readonly largestStep: number;
  /** Frames at the end that each move less than DEAD_STEP: the move has as good as stopped but still runs. */
  readonly deadFrames: number;
  readonly deadTail: number;
}

/** Under half a pixel a frame, a move no longer reads as moving. */
export const DEAD_STEP = 0.5;

export function motionSpacing(bezier: Bezier, durationMs: number, travelPx: number, hz = 60): Spacing {
  const frameMs = 1000 / hz;
  const frames = Math.max(1, Math.round(durationMs / frameMs));
  const at = (frame: number): number => travelPx * bezierAt(bezier, Math.min(1, (frame * frameMs) / durationMs));
  const steps = Array.from({ length: frames }, (_, i) => at(i + 1) - at(i));
  let deadFrames = 0;
  while (deadFrames < frames && Math.abs(steps[frames - 1 - deadFrames] ?? 0) < DEAD_STEP) deadFrames += 1;
  const [first = 0, second = 0] = steps;
  return {
    frames,
    steps,
    launch: second === 0 ? Number.POSITIVE_INFINITY : first / second,
    largestStep: Math.max(...steps.map(Math.abs)),
    deadFrames,
    deadTail: deadFrames / frames,
  };
}

/**
 * Budget B16 (#3459), measured at 60 Hz: a move of TRAVEL px or more starts without a pop (launch at most LAUNCH) and
 * does not crawl (dead tail at most DEAD_TAIL); a smaller move never jumps more than SMALL_STEP px in one frame.
 */
export const B16 = { TRAVEL: 24, LAUNCH: 1.3, DEAD_TAIL: 1 / 3, SMALL_STEP: 4 } as const;

/** What a move breaks of B16, as readable lines; empty when it passes. */
export function b16Failures(bezier: Bezier, durationMs: number, travelPx: number): string[] {
  const s = motionSpacing(bezier, durationMs, travelPx, 60);
  const failures: string[] = [];
  if (travelPx >= B16.TRAVEL) {
    if (s.launch > B16.LAUNCH) failures.push(`launch ${s.launch.toFixed(2)} > ${B16.LAUNCH}`);
    if (s.deadTail > B16.DEAD_TAIL) failures.push(`dead tail ${s.deadFrames}/${s.frames} > 1/3`);
  } else if (s.largestStep > B16.SMALL_STEP) {
    failures.push(`largest step ${s.largestStep.toFixed(1)} px > ${B16.SMALL_STEP} px`);
  }
  return failures;
}

/** The control points of a `cubic-bezier(x1, y1, x2, y2)` CSS timing function. */
export function parseBezier(easing: string): Bezier {
  const points = /^cubic-bezier\(([^)]+)\)$/.exec(easing.trim())?.[1]?.split(",").map(Number);
  if (points?.length !== 4 || points.some(Number.isNaN)) throw new Error(`not a cubic-bezier: ${easing}`);
  const [x1 = 0, y1 = 0, x2 = 1, y2 = 1] = points;
  return [x1, y1, x2, y2];
}
