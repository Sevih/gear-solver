import { describe, expect, it, vi } from "vitest";
import { pinNoteOf, rescored, rowOf } from "../src/screens/builder/usePinnedBuild.js";
import type { SolveBuild } from "../src/lib/solver/types.js";

const build = (pieceUids: string[], gemsFor?: SolveBuild["gemsFor"]): SolveBuild =>
  ({ pieceUids, ...(gemsFor ? { gemsFor } : {}) }) as unknown as SolveBuild;

describe("the pinned build among a new solve's rows", () => {
  const pinned = build(["1", "2", "3"], "dmg");

  it("is the row with its pieces whose gems follow the same column", () => {
    const same = build(["1", "2", "3"], "dmg");
    expect(rowOf([build(["1", "2", "3"]), same], pinned)).toBe(same);
  });
  it("is the row with its pieces when no gems follow that column", () => {
    const other = build(["1", "2", "3"]);
    expect(rowOf([build(["1", "2", "9"], "dmg"), other], pinned)).toBe(other);
  });
  it("is none of them when a piece differs", () => {
    expect(rowOf([build(["1", "2", "9"], "dmg")], pinned)).toBeUndefined();
  });
});

describe("the pinned build scored with a new solve (R-534)", () => {
  const pinned = build(["1", "2", "3"]);
  const rows = { solving: false, current: true, listed: false };

  it("takes the new numbers", async () => {
    const now = build(["1", "2", "3"]);
    const r = await rescored(pinned, Promise.resolve({ build: now, outside: true }));
    expect(r.build).toBe(now);
    expect(pinNoteOf({ ...rows, ...r })).toBe("outside");
  });
  it("says it when the scoring throws or gives nothing, its old numbers kept", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const rating of [Promise.reject(new Error("no")), Promise.resolve(null)]) {
      const r = await rescored(pinned, rating);
      expect(r.build).toBe(pinned);
      expect(pinNoteOf({ ...rows, ...r })).toBe("unscored");
      // Still said while the next solve runs.
      expect(pinNoteOf({ ...rows, ...r, solving: true, current: false })).toBe("unscored");
    }
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });
});
