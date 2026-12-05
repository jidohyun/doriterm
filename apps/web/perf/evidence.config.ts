import { RUN_DIR } from "../e2e/run-dir.ts";
import { defineConfig } from "@playwright/test";
import { join } from "node:path";
import { E2E_HOST_PORT } from "../e2e/config.ts";
import type { CapturePlan } from "./evidence-plan.ts";

/**
 * The evidence recorder's capture (README.md, "Evidence kit"): the e2e suite's real host and core in one worker, both
 * builds served by evidence.ts, which passes the plan in EVIDENCE_PLAN. The base is recorded first, then the candidate.
 */
const plan = JSON.parse(process.env["EVIDENCE_PLAN"] ?? "null") as CapturePlan | null;
if (plan === null) throw new Error("EVIDENCE_PLAN is not set: run the recorder with `bun perf/evidence.ts`");

// As playwright.config.ts: WebKit on Linux reads navigator.onLine from the kernel's routes, not NetworkManager (#3163).
const WEBKIT_ENV = { ...process.env, GIO_USE_NETWORK_MONITOR: "netlink" };

if (process.env["TEST_WORKER_INDEX"] === undefined) process.once("SIGTERM", () => process.kill(process.pid, "SIGINT"));

export default defineConfig({
  testDir: ".",
  testMatch: "evidence.capture.ts",
  outputDir: join(plan.out, "playwright"),
  workers: 1,
  fullyParallel: false,
  timeout: 300_000,
  globalSetup: "../e2e/terminal-leaks.ts",
  globalTeardown: "../e2e/leftover-hosts.ts",
  metadata: { runDir: RUN_DIR, hostPort: E2E_HOST_PORT },
  reporter: "list",
  use: {
    browserName: plan.profile.browser,
    trace: "off",
    serviceWorkers: "block",
    ...(plan.profile.browser === "webkit" ? { launchOptions: { env: WEBKIT_ENV } } : {}),
  },
});
