// A refused write is told once per run of failures, and never throws.
import { afterEach, expect, it, vi } from "vitest";
import { persistWorklist } from "../src/lib/storage/worklist.js";
import { onSaveFailed, saveLocal } from "../src/lib/storage/saveLocal.js";

afterEach(() => { vi.unstubAllGlobals(); });

it("tells the first refusal, stays quiet on the next ones, tells again after a good write", () => {
  let full = true;
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", { setItem: (k: string, v: string) => { if (full) throw new Error("QuotaExceededError"); store.set(k, v); } });
  const told = vi.fn();
  const off = onSaveFailed(told);
  persistWorklist([]);
  saveLocal("k", "v");
  expect(told).toHaveBeenCalledTimes(1);
  full = false;
  saveLocal("k", "v");
  expect(store.get("k")).toBe("v");
  full = true;
  saveLocal("k", "w");
  expect(told).toHaveBeenCalledTimes(2);
  off();
});
