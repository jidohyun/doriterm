# Web perf tools (#3459)

## Evidence kit

Before/after media for one motion, for a PR that changes how something moves (ticket M3 of #3459): a frame strip and
side-by-side videos of the same scenario on a base build and a candidate build, in one command, from `apps/web`:

```sh
bun perf/evidence.ts --scenario case:phone-settings-push \
  --base ../../dist-base --candidate ../../dist-candidate \
  --profile phone --at 0,16,33,50,83,116,166,240,400 --slow 4 --out /path/to/evidence/<ticket>
```

- `--base`, `--candidate`: a URL the app is served at, or a built web app's directory (`bunx --bun vite build --outDir
  <dir>` in `apps/web`), which the recorder serves itself. Both connect to the e2e suite's host and core (one worker),
  as every e2e spec does.
- `--scenario`: `case:<name>` for any motion of `e2e/capture-motion-cases.ts`, or a module path whose default export is
  `{ name, setup(page), act(page) }`. A perf-harness scenario (`{ name, surfaces, setup(page, h), run(page, h, ctx) }`)
  works too, and `path#name` picks one from a module that exports a list. Its harness offers `surface`, `engine` and
  `atRest`; a scenario that seeds agents or flings needs the perf runner.
- `--profile`: `phone` (393x852 @3, Chromium, 4x CPU throttle), `iphone` (393x852 @3, WebKit, 1x) or `desktop`
  (1440x900, Chromium). `--browser webkit|chromium` runs a profile on the other engine (WebKit is never throttled: it
  has no CDP).
- `--at`: the strip's times in ms after the trigger. `--slow`: how much slower the slowed video plays (default 4).

It writes to `--out`:

| File                        | What                                                                                                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `strip.png`                 | Base row above candidate row, one frame per `--at` time, each labelled with its ms                                                                                             |
| `side-by-side.mp4`          | Base left, candidate right, real speed, 60 fps, a ms-since-trigger counter in each corner                                                                                      |
| `side-by-side-<N>x.mp4`     | The same, N times slower: frames sampled at 60 x N Hz and played at 60 fps                                                                                                     |
| `side-by-side-realtime.mp4` | The motion as Playwright recorded it playing (CPU throttle included), both halves trimmed to the trigger and normalized to 60 fps                                              |
| `evidence.json`             | The plan, each side's paused animations (what, where, duration, easing), and `stripDiff`: per strip frame, the share of pixels that differ by more than 8/255 between the rows |
| `base/`, `candidate/`       | The raw frames, the recordings and each side's `capture.json`                                                                                                                  |

### How it captures

Each side runs twice, in fresh contexts:

1. **Seeked (strip, real-speed and slowed videos).** Right after the trigger the recorder pauses every animation as it
   appears (`document.getAnimations()`, which holds Web Animations, CSS transitions and CSS animations alike), frame by
   frame until none has appeared for four frames. It then seeks each one by `currentTime` to the time a frame shows,
   keeping their relative starts (`startTime`), and takes a screenshot. The frames do not depend on the wall clock, the
   CPU or the screenshot's own cost, and the method is the same on Chromium and WebKit (no CDP). Endless animations
   (spinners) are held still.
2. **Real time (`side-by-side-realtime.mp4`).** A Playwright recording (`recordVideo`) of the motion as it plays, at the
   profile's CPU throttle. Its start is placed from the wall clock (the trigger's time less the page's creation), so it is
   good to a frame or two of the 25 fps recording: use it for jank and timers, not for the strip.

**Falls back** to the wall clock when the trigger starts no finite animation within 120 frames (a motion driven by
`requestAnimationFrame`, a scroll, a layout that just snaps): the strip is then shot from the real-time run at each time
as it is reached, its labels read `~N ms` with the time actually reached, the strip's title says WALL CLOCK, and there
are no seeked videos. Seeking also cannot hold what a real-time timer does while the frames are taken (a `setTimeout`
that removes an element); animations a motion starts later than four quiet frames after the last one are not paused.

### Reading the numbers

Run an A/A first (the same build on both sides) on the same box: `stripDiff` is then the noise. WebKit seeks to
byte-identical frames (0.000%). Chromium re-rasterizes moving layers, so an A/A of a 618 ms push differs by up to about
0.7% of pixels near the moved text; a candidate's difference counts only above its A/A's.
