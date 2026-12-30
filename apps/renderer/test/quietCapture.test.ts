// A capture that changes neither the gear nor the heroes (a gold gain) keeps
// the inventory's reference (App's `keepIfSame`), so nothing built on it runs
// again. On the parser's own output: what it returns must compare as JSON.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Inventory } from "@gear-solver/core";
import { keepIfSame } from "../src/lib/snapshotFollower.js";
import { INV } from "./abfInventory.js";

const holdsJsonOnly = (v: unknown): boolean =>
  v === null || ["string", "number", "boolean", "undefined"].includes(typeof v)
  || (Array.isArray(v) ? v.every(holdsJsonOnly) : Object.getPrototypeOf(v) === Object.prototype && Object.values(v as object).every(holdsJsonOnly));

describe("a capture without a change", () => {
  it("keeps the reference; one piece moved replaces it", () => {
    expect(holdsJsonOnly(INV)).toBe(true);
    const again = structuredClone(INV) as Inventory;
    expect(keepIfSame<Inventory | null>(INV, again)).toBe(INV);
    again.gear[0]!.equippedBy = "someone";
    expect(keepIfSame<Inventory | null>(INV, again)).toBe(again);
  });

  it("App sets the inventory and the geas levels through it", () => {
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain("setInv((prev) => keepIfSame(prev, withLooseGems(r.inventory, ");
    expect(app).toContain("setUserGeas((prev) => keepIfSame(prev, r.userGeasLevels))");
  });
});
