// What the evidence recorder runs in the page (page.evaluate sends each function as source, so each is self-contained).
// Web Animations and CSS transitions alike are Animation objects, so pausing and seeking them works the same on
// Chromium and WebKit, with no CDP.
import type { Frozen } from "./evidence-plan.ts";

export interface FrozenMotion extends Frozen {
  /** What moved: the animated properties (or the transition's or keyframes' name), on which element. */
  readonly what: string;
  readonly target: string;
  readonly easing: string;
  readonly duration: number;
}

declare global {
  interface Window {
    evidenceMotions?: Animation[];
  }
}

/**
 * Right after the trigger: pauses every animation as it appears, frame by frame, until no new one has appeared for four
 * frames after the first finite one (or 120 frames pass with none, a motion that is not an animation: the caller falls
 * back to the wall clock). Returns each with its start and end, for seekPlan.
 */
export async function freezeMotion(): Promise<FrozenMotion[]> {
  const frozen = new Map<Animation, FrozenMotion>();
  const QUIET_FRAMES = 4;
  const GIVE_UP_FRAMES = 120;
  let quiet = 0;
  let finite = false;
  for (let frame = 0; frame < GIVE_UP_FRAMES && quiet < QUIET_FRAMES; frame += 1) {
    let added = 0;
    for (const motion of document.getAnimations()) {
      if (frozen.has(motion) || motion.playState === "finished" || motion.playState === "idle") continue;
      // A motion still pending has no startTime yet: it starts now, less what it has run.
      const start =
        motion.startTime === null
          ? Number(document.timeline.currentTime ?? 0) - Number(motion.currentTime ?? 0)
          : Number(motion.startTime);
      motion.pause();
      const effect = motion.effect instanceof KeyframeEffect ? motion.effect : null;
      const timing = effect?.getComputedTiming();
      const endTime = Number(timing?.endTime ?? Number.POSITIVE_INFINITY);
      const element = effect?.target ?? null;
      frozen.set(motion, {
        start,
        endTime,
        what:
          motion instanceof CSSTransition
            ? motion.transitionProperty
            : motion instanceof CSSAnimation
              ? `@${motion.animationName}`
              : Object.keys(effect?.getKeyframes()[0] ?? {})
                  .filter((p) => !["offset", "easing", "composite", "computedOffset"].includes(p))
                  .join(","),
        target:
          element === null
            ? "?"
            : `${element.tagName.toLowerCase()}.${String(element.getAttribute("class") ?? "").slice(0, 60)}`,
        easing: String(effect?.getTiming().easing ?? ""),
        duration: Number(timing?.duration ?? 0),
      });
      if (Number.isFinite(endTime)) finite = true;
      added += 1;
    }
    if (finite) quiet = added === 0 ? quiet + 1 : 0;
    // oxlint-disable-next-line no-await-in-loop -- one pass per frame: a motion can start a frame after the trigger
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  window.evidenceMotions = [...frozen.keys()];
  return [...frozen.values()];
}

/** Sets every frozen animation to its time (seekPlan's `at`) and waits until a frame has drawn it. */
export async function seekMotion(times: readonly number[]): Promise<void> {
  (window.evidenceMotions ?? []).forEach((motion, i) => {
    motion.currentTime = times[i] ?? 0;
  });
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}
