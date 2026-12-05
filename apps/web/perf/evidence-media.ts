// ffmpeg command lines for the evidence kit's media (README.md, "Evidence kit"): the frame strip and the side-by-side
// videos. Pure builders, so the filter graphs are unit-tested; evidence.ts runs them.

const BACKGROUND = "0x111111";
const LABEL_BAR = 44;
const ROW_LABEL = 180;
const TITLE_BAR = 56;
/** Each video holds its first frame this long before the trigger and its last this long after the end. */
export const LEAD_S = 0.4;
export const HOLD_S = 0.8;

/** Text for drawtext, quoted as a filter-graph value: a quote, a colon, a percent or a backslash would end or expand it. */
export function drawtextText(text: string): string {
  return `'${text.replace(/[\\':%]/g, (c) => `\\${c}`)}'`;
}

const label = (font: string, text: string, x: string, y: string, size = 24): string =>
  `drawtext=fontfile=${drawtextText(font)}:text=${drawtextText(text)}:x=${x}:y=${y}:fontsize=${size}:fontcolor=white`;

export interface StripRow {
  readonly label: string;
  /** Frame PNGs, all the same size, each with the time it shows ("83 ms"). */
  readonly frames: readonly { readonly file: string; readonly caption: string }[];
}

/** Each row's frames side by side, each under its time; base row above candidate row, a title above both. */
export function stripArgs(rows: readonly StripRow[], title: string, font: string, out: string) {
  const inputs = rows.flatMap((row) => row.frames.flatMap((frame) => ["-i", frame.file]));
  const graph: string[] = [];
  rows.forEach((row, r) => {
    const first = rows.slice(0, r).reduce((sum, earlier) => sum + earlier.frames.length, 0);
    const tiles = row.frames.map((frame, i) => {
      const k = first + i;
      graph.push(
        `[${k}:v]pad=iw+8:ih+${LABEL_BAR}:4:${LABEL_BAR}:color=${BACKGROUND},${label(font, frame.caption, "(w-tw)/2", `(${LABEL_BAR}-th)/2`)}[t${k}]`,
      );
      return `[t${k}]`;
    });
    const joined = tiles.length === 1 ? `${tiles[0]}null` : `${tiles.join("")}hstack=inputs=${tiles.length}`;
    graph.push(
      `${joined},pad=iw+${ROW_LABEL}:ih:${ROW_LABEL}:0:color=${BACKGROUND},${label(font, row.label, `(${ROW_LABEL}-tw)/2`, "(h-th)/2", 28)}[row${r}]`,
    );
  });
  graph.push(
    `${rows.map((_, r) => `[row${r}]`).join("")}vstack=inputs=${rows.length},pad=iw:ih+${TITLE_BAR}:0:${TITLE_BAR}:color=${BACKGROUND},${label(font, title, "16", `(${TITLE_BAR}-th)/2`, 26)}[strip]`,
  );
  return ["-y", "-loglevel", "error", ...inputs, "-filter_complex", graph.join(";"), "-map", "[strip]", out];
}

/** The two frames' absolute difference as one gray byte per pixel (diffShare's input). */
export const differenceArgs = (a: string, b: string): string[] => [
  "-loglevel",
  "error",
  "-i",
  a,
  "-i",
  b,
  "-filter_complex",
  "[0][1]blend=all_mode=difference,format=gray",
  "-f",
  "rawvideo",
  "-",
];

/** The share of pixels that differ by more than `threshold` of 255: what an A/A run's noise is measured in. */
export function diffShare(gray: Uint8Array, threshold = 8): number {
  let over = 0;
  for (const value of gray) if (value > threshold) over += 1;
  return gray.length === 0 ? 0 : over / gray.length;
}

/** A video input: a numbered frame sequence sampled at `hz`, or a recording trimmed to start at the trigger. */
export type VideoInput =
  | { readonly kind: "frames"; readonly pattern: string; readonly hz: number }
  | { readonly kind: "recording"; readonly file: string; readonly startS: number; readonly durationS: number };

export interface Half {
  readonly label: string;
  readonly input: VideoInput;
}

const inputArgs = (input: VideoInput): string[] =>
  input.kind === "frames"
    ? ["-framerate", String(input.hz), "-i", input.pattern]
    : ["-ss", input.startS.toFixed(3), "-t", input.durationS.toFixed(3), "-i", input.file];

/**
 * Two halves side by side at 60 fps, base left: each normalized to 60 fps and even dimensions, its first frame held
 * LEAD_S before the trigger and its last HOLD_S after, labelled, with the milliseconds since the trigger counting in the
 * corner. `slow` stretches a frame sequence sampled at 60 x slow Hz into a slowed replay; the counter shows real time.
 */
export function sideBySideArgs(halves: readonly [Half, Half], font: string, out: string, slow = 1) {
  const graph = halves.map((half, i) => {
    const counter = `%{eif\\:max(0\\,(t-${LEAD_S})*1000/${slow})\\:d} ms`;
    return [
      `[${i}:v]fps=60`,
      "scale=trunc(iw/2)*2:trunc(ih/2)*2",
      `tpad=start_mode=clone:start_duration=${LEAD_S}:stop_mode=clone:stop_duration=${HOLD_S}`,
      `drawbox=x=0:y=0:w=iw:h=40:color=black@0.6:t=fill`,
      label(font, slow === 1 ? half.label : `${half.label}  (${slow}x slower)`, "12", "8", 22),
      `drawtext=fontfile=${drawtextText(font)}:text='${counter}':x=w-tw-12:y=8:fontsize=22:fontcolor=white[h${i}]`,
    ].join(",");
  });
  graph.push("[h0][h1]hstack=inputs=2,format=yuv420p[v]");
  return [
    "-y",
    "-loglevel",
    "error",
    ...inputArgs(halves[0].input),
    ...inputArgs(halves[1].input),
    "-filter_complex",
    graph.join(";"),
    "-map",
    "[v]",
    "-c:v",
    "libx264",
    "-crf",
    "18",
    "-movflags",
    "+faststart",
    out,
  ];
}
