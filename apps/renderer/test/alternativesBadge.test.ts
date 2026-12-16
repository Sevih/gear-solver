/**
 * "+N equivalent" lines (`screens/builder/AlternativesBadge.tsx`): who holds
 * each equivalent piece — worn, reserved by the Worklist (R-136), or free.
 */
import { describe, expect, it } from "vitest";
import type { Character, GearPiece } from "@gear-solver/core";
import { alternativeLines } from "../src/screens/builder/AlternativesBadge.js";

const piece = (uid: string, equippedBy: string | null) => ({ uid, equippedBy }) as unknown as GearPiece;
const hero = (uid: string, name: string) => ({ uid, charId: 1, fusionCharId: 0, name }) as unknown as Character;

describe("alternativeLines", () => {
  const pieces = new Map([piece("w", "ak"), piece("r", null), piece("f", null), piece("x", "gone")].map((p) => [p.uid, p]));
  const chars = new Map([hero("ak", "Akarie"), hero("ma", "Maxie")].map((c) => [c.uid, c]));

  it("worn, reserved by a Worklist entry, free", () => {
    expect(alternativeLines(["w", "r", "f", "x"], pieces, chars, null, { r: "ma" })).toEqual([
      "Worn by Akarie", "Reserved by Maxie (Worklist)", "Free", "Worn by a hero not in the roster",
    ]);
  });

  it("without the claims (a team solve), a reserved piece reads free", () => {
    expect(alternativeLines(["r"], pieces, chars, null)).toEqual(["Free"]);
  });
});
