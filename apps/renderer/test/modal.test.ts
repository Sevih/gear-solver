// Keyboard focus of the modal windows (`design/Modal.tsx`): Tab loops inside,
// and every full-screen window goes through the shared component.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tabTarget } from "../src/design/Modal.js";

describe("tabTarget", () => {
  it("loops at both ends, leaves the browser alone in between", () => {
    expect([0, 1, 2].map((at) => tabTarget(3, at, false))).toEqual([null, null, 0]);
    expect([0, 1, 2].map((at) => tabTarget(3, at, true))).toEqual([2, null, null]);
  });
  it("from outside the stops, enters by the first or the last; nothing to enter, nowhere", () => {
    expect([tabTarget(3, -1, false), tabTarget(3, -1, true), tabTarget(0, -1, false)]).toEqual([0, 2, null]);
  });
});

it("no window draws its own backdrop", () => {
  const src = fileURLToPath(new URL("../src", import.meta.url));
  const own = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".tsx") && f !== join("design", "Modal.tsx") && /fixed inset-0 z-50/.test(readFileSync(join(src, f), "utf8")));
  expect(own).toEqual([]);
});
