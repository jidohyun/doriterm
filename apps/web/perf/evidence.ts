#!/usr/bin/env bun
/**
 * Before/after evidence for one motion (README.md, "Evidence kit"; ticket M3 of #3459):
 *
 *   bun perf/evidence.ts --scenario case:phone-settings-push --base <URL|dist> --candidate <URL|dist>
 *                        [--profile phone|iphone|desktop] [--browser chromium|webkit] [--at 0,16,33,...] [--slow 4]
 *                        [--out DIR]
 *
 * A side given as a directory is a built web app (vite build --outDir) and is served here. Writes to the out dir:
 * strip.png (base row above candidate row, a frame per --at time), side-by-side.mp4 (real speed), side-by-side-<N>x.mp4
 * (N times slower), side-by-side-realtime.mp4 (as recorded, CPU throttle included) and evidence.json.
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { SideCapture } from "./evidence.capture.ts";
import { differenceArgs, diffShare, sideBySideArgs, stripArgs, type VideoInput } from "./evidence-media.ts";
import { type CapturePlan, planOf } from "./evidence-plan.ts";

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    scenario: { type: "string" },
    base: { type: "string" },
    candidate: { type: "string" },
    profile: { type: "string" },
    browser: { type: "string" },
    at: { type: "string" },
    slow: { type: "string" },
    out: { type: "string" },
  },
});
const plan = planOf(values);
const out = resolve(plan.out);
mkdirSync(out, { recursive: true });
const WEB = join(import.meta.dir, "..");

/** Serves a built web app on a free loopback port: its files, and index.html for any route the app owns. */
function serve(dist: string): { url: string; stop: () => void } {
  if (!statSync(join(dist, "index.html"), { throwIfNoEntry: false })?.isFile())
    throw new Error(`${dist} is neither a URL nor a built web app (no index.html)`);
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const path = decodeURIComponent(new URL(request.url).pathname);
      const file = Bun.file(join(dist, path));
      if (!path.includes("..") && path !== "/" && (await file.exists())) return new Response(file);
      return new Response(Bun.file(join(dist, "index.html")));
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, stop: () => void server.stop(true) };
}

async function run(
  command: string[],
  cwd = WEB,
  env: Record<string, string | undefined> = process.env,
): Promise<string> {
  const child = Bun.spawn(command, { cwd, env, stdout: "pipe", stderr: "inherit" });
  const [text, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  if (code !== 0) throw new Error(`${command[0]} exited ${code}: ${command.join(" ").slice(0, 400)}`);
  return text;
}

const served = plan.sides.map((side) => (/^https?:\/\//.test(side.build) ? null : serve(resolve(side.build))));
try {
  const capture: CapturePlan = {
    ...plan,
    out,
    sides: plan.sides.map((side, i) => ({ label: side.label, url: served[i]?.url ?? side.build })),
  };
  const playwright = Bun.spawn(["bunx", "playwright", "test", "-c", "perf/evidence.config.ts"], {
    cwd: WEB,
    env: { ...process.env, EVIDENCE_PLAN: JSON.stringify(capture), EVIDENCE_CWD: process.cwd() },
    stdio: ["inherit", "inherit", "inherit"],
  });
  if ((await playwright.exited) !== 0) throw new Error("the capture failed; see the Playwright output above");
} finally {
  for (const server of served) server?.stop();
}

const [base, candidate] = plan.sides.map(
  (side) => JSON.parse(readFileSync(join(out, side.label, "capture.json"), "utf8")) as SideCapture,
);
if (base === undefined || candidate === undefined) throw new Error("a side left no capture.json");
const font = (await run(["fc-match", "-f", "%{file}", "sans-serif"])).trim();
const title = `${plan.scenario.replace(/^case:/, "")}  ${plan.profileName} ${plan.profile.viewport.width}x${plan.profile.viewport.height}  ${plan.profile.browser}  ${base.mode === "seek" && candidate.mode === "seek" ? "seeked (Web Animations)" : "WALL CLOCK (no animation to seek)"}`;
const rows = [base, candidate].map((side) => ({
  label: side.label,
  frames: side.strip.map((frame) => ({
    file: frame.file,
    caption: `${side.mode === "seek" ? "" : "~"}${frame.ms} ms`,
  })),
}));
const outputs: Record<string, string> = { strip: join(out, "strip.png") };
await run(["ffmpeg", ...stripArgs(rows, title, font, outputs["strip"] ?? "")]);

const sequence = (side: SideCapture, hz: number): VideoInput | null => {
  const found = side.sequences.find((s) => s.hz === hz);
  return found === undefined ? null : { kind: "frames", pattern: found.pattern, hz };
};
for (const [name, hz, slow] of [
  ["side-by-side.mp4", 60, 1],
  [`side-by-side-${plan.slow}x.mp4`, 60 * plan.slow, plan.slow],
] as const) {
  const left = sequence(base, hz);
  const right = sequence(candidate, hz);
  if (left === null || right === null) continue;
  outputs[name] = join(out, name);
  // oxlint-disable-next-line no-await-in-loop -- one ffmpeg at a time
  await run([
    "ffmpeg",
    ...sideBySideArgs(
      [
        { label: base.label, input: left },
        { label: candidate.label, input: right },
      ],
      font,
      outputs[name] ?? "",
      slow,
    ),
  ]);
}
const recorded = (side: SideCapture): VideoInput => ({ kind: "recording", ...side.recording });
outputs["side-by-side-realtime.mp4"] = join(out, "side-by-side-realtime.mp4");
await run([
  "ffmpeg",
  ...sideBySideArgs(
    [
      { label: `${base.label} (as recorded)`, input: recorded(base) },
      { label: `${candidate.label} (as recorded)`, input: recorded(candidate) },
    ],
    font,
    outputs["side-by-side-realtime.mp4"] ?? "",
  ),
]);

// How much each strip frame differs between the rows, in pixels off by more than 8/255: an A/A run's numbers are the
// noise a real change has to stand above (WebKit seeks to identical frames; Chromium re-rasterizes moved layers).
const stripDiff: Record<string, string> = {};
for (const [i, frame] of base.strip.entries()) {
  const other = candidate.strip[i];
  if (other === undefined) continue;
  // oxlint-disable-next-line no-await-in-loop -- one ffmpeg at a time
  const gray = await new Response(Bun.spawn(["ffmpeg", ...differenceArgs(frame.file, other.file)]).stdout).bytes();
  stripDiff[`${frame.ms} ms`] = `${(diffShare(gray) * 100).toFixed(3)}%`;
}
const summary = {
  plan: { ...plan, out },
  modes: { base: base.mode, candidate: candidate.mode },
  stripDiff,
  endMs: { base: base.endMs, candidate: candidate.endMs },
  motions: { base: base.motions, candidate: candidate.motions },
  outputs,
};
writeFileSync(join(out, "evidence.json"), JSON.stringify(summary, null, 1));
console.log(JSON.stringify({ outputs, modes: summary.modes, stripDiff, endMs: summary.endMs }, null, 1));
