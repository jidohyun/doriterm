import { afterEach, expect, test } from "bun:test";
import { declareRelayCohort, declaredRelayCohort } from "@doriface/relay-client";
import { COHORT_KEY, startRelayCohort } from "./relay-cohort.ts";

class MemoryStorage {
  readonly #items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.#items.get(key) ?? null;
  }
  removeItem(key: string): void {
    this.#items.delete(key);
  }
  setItem(key: string, value: string): void {
    this.#items.set(key, value);
  }
}

afterEach(() => declareRelayCohort(undefined));

test("a device that never opted in declares no cohort: product use", () => {
  expect(startRelayCohort(new MemoryStorage(), "", undefined)).toBeUndefined();
  expect(declaredRelayCohort()).toBeUndefined();
});

test("a build for tests declares test whatever the device kept", () => {
  const storage = new MemoryStorage();
  storage.setItem(COHORT_KEY, "internal");
  expect(startRelayCohort(storage, "", "test")).toBe("test");
  expect(declaredRelayCohort()).toBe("test");
});

test("?relay-cohort=internal opts this device in for good, and ?relay-cohort=none opts it out", () => {
  const storage = new MemoryStorage();
  expect(startRelayCohort(storage, "?relay-cohort=internal", "")).toBe("internal");
  expect(startRelayCohort(storage, "", "")).toBe("internal");
  expect(startRelayCohort(storage, "?relay-cohort=everyone", "")).toBe("internal");
  expect(startRelayCohort(storage, "?relay-cohort=none", "")).toBeUndefined();
  expect(storage.getItem(COHORT_KEY)).toBeNull();
});
