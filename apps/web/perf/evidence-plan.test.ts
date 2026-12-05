import { expect, test } from "bun:test";
import { frameGrid, parseTimestamps, planOf, PROFILES, seekPlan } from "./evidence-plan.ts";

const sides = { scenario: "case:phone-back", base: "http://a", candidate: "dist" };

test("a plan defaults to the phone profile on Chromium, the standard times and a 4x slowed video", () => {
  const plan = planOf(sides);
  expect(plan.profile).toEqual(PROFILES.phone);
  expect(plan.at).toEqual([0, 16, 33, 50, 83, 116, 166, 240, 400]);
  expect(plan.slow).toBe(4);
  expect(plan.sides).toEqual([
    { label: "base", build: "http://a" },
    { label: "candidate", build: "dist" },
  ]);
});

test("the iPhone profile runs WebKit at 1x, and a phone forced onto WebKit drops the Chromium-only throttle", () => {
  expect(planOf({ ...sides, profile: "iphone" }).profile).toMatchObject({ browser: "webkit", cpuThrottle: 1 });
  expect(planOf({ ...sides, profile: "phone", browser: "webkit" }).profile).toMatchObject({
    browser: "webkit",
    cpuThrottle: 1,
    viewport: { width: 393, height: 852 },
  });
  expect(planOf({ ...sides, profile: "desktop" }).profile.viewport).toEqual({ width: 1440, height: 900 });
});

test("a plan refuses what it cannot record", () => {
  expect(() => planOf({ base: "a", candidate: "b" })).toThrow("--scenario is required");
  expect(() => planOf({ scenario: "x", base: "a" })).toThrow("--base and --candidate are required");
  expect(() => planOf({ ...sides, profile: "watch" })).toThrow("--profile is one of phone, iphone, desktop");
  expect(() => planOf({ ...sides, browser: "firefox" })).toThrow("--browser is chromium or webkit");
  expect(() => planOf({ ...sides, slow: "0.5" })).toThrow("--slow takes a whole factor");
});

test("timestamps are whole milliseconds, sorted, each once", () => {
  expect(parseTimestamps("240, 0,16,16")).toEqual([0, 16, 240]);
  expect(() => parseTimestamps("0,-16")).toThrow("--at takes comma-separated whole milliseconds");
  expect(() => parseTimestamps("0,1.5")).toThrow("--at takes");
});

test("seekPlan puts animations paused at different moments back on one timeline from the trigger", () => {
  // A starts at the trigger, B a frame later; a spinner started long before both.
  const plan = seekPlan([
    { start: 1000, endTime: 240 },
    { start: 1016, endTime: 300 },
    { start: 21, endTime: Number.POSITIVE_INFINITY },
  ]);
  expect(plan.offsets).toEqual([0, 16, 0]);
  expect(plan.endMs).toBe(316);
  // A spinner (endless) holds still at 0, so the two sides show it alike.
  expect(plan.at(100)).toEqual([100, 84, 0]);
  expect(plan.at(0)).toEqual([0, -16, 0]);
});

test("seekPlan with no finite animation has nothing to seek", () => {
  const plan = seekPlan([{ start: 2, endTime: Number.POSITIVE_INFINITY }]);
  expect(plan.endMs).toBe(0);
  expect(plan.at(50)).toEqual([0]);
});

test("frameGrid samples from the trigger to the end, the end itself included", () => {
  expect(frameGrid(50, 60)).toEqual([0, 16.667, 33.333, 50]);
  expect(frameGrid(40, 60)).toEqual([0, 16.667, 33.333, 40]);
  expect(frameGrid(0, 60)).toEqual([0]);
  expect(frameGrid(618, 240)).toHaveLength(150);
});
