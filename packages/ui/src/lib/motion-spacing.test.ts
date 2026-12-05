import { expect, test } from "bun:test";
import { DURATION, EASE, MOTION } from "./motion.ts";
import { b16Failures, motionSpacing, parseBezier } from "./motion-spacing.ts";

// The design doc's table for today's --ease-enter, printed to two places (launch) and one (largest step; its 13.3 is a
// 13.25 rounded up, hence the extra thousandth below).
const TABLE = [
  { ms: 240, px: 300, launch60: 3.1, launch120: 2.1, largestStep: 159.1, dead: "1/14" },
  { ms: 240, px: 8, launch60: 3.1, launch120: 2.1, largestStep: 4.2, dead: "11/14" },
  { ms: 220, px: 24, launch60: 3.26, launch120: 2.2, largestStep: 13.3, dead: "7/13" },
  { ms: 240, px: 600, launch60: 3.1, launch120: 2.1, largestStep: 318.1, dead: "0/14" },
] as const;

test("reproduces the B16 table of #3459 for today's entering curve", () => {
  for (const row of TABLE) {
    const at60 = motionSpacing([0.05, 0.7, 0.1, 1], row.ms, row.px, 60);
    const at120 = motionSpacing([0.05, 0.7, 0.1, 1], row.ms, row.px, 120);
    expect(Math.abs(at60.launch - row.launch60)).toBeLessThanOrEqual(0.005);
    expect(Math.abs(at120.launch - row.launch120)).toBeLessThanOrEqual(0.005);
    expect(Math.abs(at60.largestStep - row.largestStep)).toBeLessThanOrEqual(0.051);
    expect(`${at60.deadFrames}/${at60.frames}`).toBe(row.dead);
  }
});

test("a linear move steps evenly and has no dead tail", () => {
  const s = motionSpacing([0, 0, 1, 1], 100, 60, 60);
  expect(s.frames).toBe(6);
  expect(s.launch).toBeCloseTo(1, 6);
  expect(s.largestStep).toBeCloseTo(10, 6);
  expect(s.deadFrames).toBe(0);
});

test("B16 judges a long move by launch and dead tail, a short one by its largest step", () => {
  expect(b16Failures([0.05, 0.7, 0.1, 1], 240, 300)).toEqual(["launch 3.10 > 1.3"]);
  expect(b16Failures([0.05, 0.7, 0.1, 1], 240, 8)).toEqual(["largest step 4.2 px > 4 px"]);
  expect(b16Failures([0.29, 0.483, 0.029, 1], 618, 24)).toEqual(["dead tail 23/37 > 1/3"]);
  expect(b16Failures([0, 0, 1, 1], 240, 8)).toEqual([]);
});

test("parseBezier reads a CSS cubic-bezier and refuses anything else", () => {
  expect(parseBezier(" cubic-bezier(0.2, 0, 0, 1) ")).toEqual([0.2, 0, 0, 1]);
  expect(() => parseBezier("ease-out")).toThrow("not a cubic-bezier");
  expect(() => parseBezier("cubic-bezier(0.2, 0, 1)")).toThrow("not a cubic-bezier");
});

/**
 * Every motion that moves something, at the shortest and longest travel it plays in the app. Left out: MOTION.settle
 * changes only opacity, and MOTION.nudge is a 4 px out-and-back, which cannot step more than 4 px in a frame.
 */
const TRAVELS = [
  { name: "push (a phone screen's width)", timing: MOTION.push, px: [320, 430] },
  { name: "back", timing: MOTION.back, px: [320, 430] },
  { name: "sheetOut", timing: MOTION.sheetOut, px: [320, 430] },
  { name: "ride (the soft keyboard's height)", timing: MOTION.ride, px: [200, 400] },
  { name: "split (a pane moving on touch)", timing: MOTION.split, px: [100, 820] },
] as const;

const failures = (easing: string, ms: number, px: readonly number[]) =>
  px.flatMap((travel) => b16Failures(parseBezier(easing), ms, travel).map((f) => `${travel} px: ${f}`));

test("every travel token passes B16", () => {
  for (const { name, timing, px } of TRAVELS)
    expect({ name, failures: failures(timing.easing, timing.duration, px) }).toEqual({ name, failures: [] });
});

// U1 (#3459) replaces --ease-enter with a curve that does not pop; it flips this to `test`.
test.failing("the entering curve passes B16: a card's 8 px rise and a tab's arrival over the split duration", () => {
  expect([...failures(EASE.enter, DURATION.card, [8]), ...failures(EASE.enter, DURATION.split, [24, 600])]).toEqual([]);
});
