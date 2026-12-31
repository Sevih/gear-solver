/** The folded line of a preset: is it worn, are its gems in place. */
import { describe, expect, it } from "vitest";
import type { GearPiece } from "@gear-solver/core";
import type { PresetRow } from "../src/lib/presets/presetRows.js";
import { gemsState, wornState } from "../src/screens/presets/PresetSummaryLine.js";

const row = (on: Array<string | null>, missingCount = 0) => ({
  pieces: on.map((equippedBy, i) => ({ uid: `p${i}`, piece: { uid: `p${i}`, equippedBy }, sharedWith: [], missing: false })), chaosPieces: [], missingCount,
}) as unknown as PresetRow;
const piece = (...gemSlots: number[]) => ({ gemSlots }) as unknown as GearPiece;

describe("wornState", () => {
  it("says it only when every piece is on the hero", () => {
    expect(wornState(row(["a", "a"]), "a").text).toBe("Equipped");
    expect(wornState(row(["a", "b"]), "a").text).toBe("1 of 2 pieces on");
    expect(wornState(row(["b", null]), "a").text).toBe("Not equipped");
    expect(wornState(row(["a", "a"], 1), "a").text).not.toBe("Equipped");
    const worn = { ...row(["b", "b"]), wearerUids: ["b"] };
    expect(wornState(worn, "a", () => "Luna").text).toBe("Worn by Luna");
    expect(wornState(row(["a"]), null).text).toBe("Pick a hero");
  });
});

describe("gemsState", () => {
  it("counts copies, whatever the socket; nothing kept says nothing", () => {
    expect(gemsState(null, piece(1), null)).toBeNull();
    expect(gemsState({ talisman: [1, 1, 2] }, piece(2, 1, 1), null)).toBe("set");
    expect(gemsState({ talisman: [1, 1] }, piece(1, 2), null)).toBe("toSet");
    expect(gemsState({ talisman: [1], ee: [3] }, piece(1), piece(0))).toBe("toSet");
  });
});
