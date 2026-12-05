import { expect, test } from "bun:test";
import { diffShare, drawtextText, LEAD_S, sideBySideArgs, stripArgs } from "./evidence-media.ts";

const graphOf = (args: readonly string[]): string => args[args.indexOf("-filter_complex") + 1] ?? "";

test("drawtext text is quoted, with what would end or expand it escaped", () => {
  expect(drawtextText("83 ms")).toBe("'83 ms'");
  expect(drawtextText("a:b 50% it's \\")).toBe("'a\\:b 50\\% it\\'s \\\\'");
});

test("the strip reads its frames in row order and stacks base above candidate", () => {
  const rows = [
    {
      label: "base",
      frames: [
        { file: "b0.png", caption: "0 ms" },
        { file: "b1.png", caption: "16 ms" },
      ],
    },
    {
      label: "candidate",
      frames: [
        { file: "c0.png", caption: "0 ms" },
        { file: "c1.png", caption: "16 ms" },
      ],
    },
  ];
  const args = stripArgs(rows, "title", "/f.ttf", "strip.png");
  expect(args.filter((_, i) => args[i - 1] === "-i")).toEqual(["b0.png", "b1.png", "c0.png", "c1.png"]);
  const graph = graphOf(args);
  expect(graph).toContain("[2:v]pad=");
  expect(graph).toContain("text='16 ms'");
  expect(graph).toContain("[t0][t1]hstack=inputs=2");
  expect(graph).toContain("[t2][t3]hstack=inputs=2");
  expect(graph).toContain("[row0][row1]vstack=inputs=2");
  expect(args.at(-1)).toBe("strip.png");
});

test("diffShare counts the pixels that differ by more than the threshold", () => {
  expect(diffShare(new Uint8Array([0, 8, 9, 255]))).toBe(0.5);
  expect(diffShare(new Uint8Array([0, 8, 9, 255]), 100)).toBe(0.25);
  expect(diffShare(new Uint8Array())).toBe(0);
});

test("a one-frame row passes through instead of stacking one input", () => {
  const graph = graphOf(stripArgs([{ label: "base", frames: [{ file: "b.png", caption: "0 ms" }] }], "t", "/f", "o"));
  expect(graph).toContain("[t0]null,");
  expect(graph).not.toContain("hstack");
});

test("the side-by-side video normalizes both halves to 60 fps and even sizes, base left", () => {
  const args = sideBySideArgs(
    [
      { label: "base", input: { kind: "frames", pattern: "b/%04d.png", hz: 240 } },
      { label: "candidate", input: { kind: "recording", file: "c.webm", startS: 1.2345, durationS: 0.6 } },
    ],
    "/f.ttf",
    "out.mp4",
    4,
  );
  expect(args.slice(3, 11)).toEqual(["-framerate", "240", "-i", "b/%04d.png", "-ss", "1.234", "-t", "0.600"]);
  const graph = graphOf(args);
  for (const half of ["[0:v]fps=60,scale=trunc(iw/2)*2:trunc(ih/2)*2", "[1:v]fps=60,scale=trunc(iw/2)*2:trunc(ih/2)*2"])
    expect(graph).toContain(half);
  expect(graph).toContain(`start_duration=${LEAD_S}`);
  expect(graph).toContain("text='base  (4x slower)'");
  // The corner counter shows real milliseconds since the trigger, however slowly the video plays.
  expect(graph).toContain(`max(0\\,(t-${LEAD_S})*1000/4)`);
  expect(graph).toContain("[h0][h1]hstack=inputs=2,format=yuv420p[v]");
  expect(args.at(-1)).toBe("out.mp4");
});
