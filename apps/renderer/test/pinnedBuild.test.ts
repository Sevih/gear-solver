import { describe, expect, it } from "vitest";
import { rowOf } from "../src/screens/builder/usePinnedBuild.js";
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
