// The waves each hero won in the Chaos Rift in progress: two at most.
import { describe, expect, it } from "vitest";
import type { Character, RiftWins } from "@gear-solver/core";
import { heroUsesOf, spentIn, usesText } from "../src/lib/teams/riftUses.js";
import type { Team } from "../src/lib/teams/teams.js";

const run = (o: Partial<RiftWins> = {}): RiftWins => ({ before: 0, won: [], unknown: 0, ...o });
const chars = (o: Record<string, number>) => Object.entries(o).map(([uid, riftUses]) => ({ uid, riftUses })) as unknown as Character[];
const team = (...uids: string[]) => ({ members: uids.map((heroUid) => ({ heroUid })) }) as unknown as Team;

describe("heroUsesOf", () => {
  it("nothing outside a run", () => expect(heroUsesOf(null, [], 2)).toBeNull());
  it("a run seen from its start: the waves won, not the counts of an older capture", () => {
    const u = heroUsesOf(run({ won: [["a", "b", "c", "d"], ["a", "e", "f", "g"]] }), chars({ z: 2, a: 1 }), 2)!;
    expect(["a", "b", "z"].map((x) => usesText(u, x))).toEqual(["2/2", "1/2", "0/2"]);
    expect(spentIn(team("a", "b"), u)).toEqual(["a"]);
  });
  it("a run begun before the file: the capture's counts, plus the waves won since", () => {
    const u = heroUsesOf(run({ before: 1, won: [["a", "x", "y", "z"]] }), chars({ a: 1, b: 1, c: 1, d: 1 }), 2)!;
    expect(["a", "b", "x", "q"].map((x) => usesText(u, x))).toEqual(["2/2", "1/2", "1/2", "0/2"]);
  });
  it("counts that don't add up, or a wave nobody saw: minimums", () => {
    const unread = heroUsesOf(run({ before: 1, won: [["a", "x", "y", "z"]] }), [], 2)!;
    expect(["a", "q"].map((x) => usesText(unread, x))).toEqual(["1+/2", "?/2"]);
    // Read again since: their count has the wave already, never twice.
    const again = heroUsesOf(run({ before: 1, won: [["a", "x", "y", "z"]] }), chars({ a: 1, b: 1, c: 1, d: 1, x: 1 }), 2)!;
    expect([again.complete, again.of("x")]).toEqual([false, 1]);
    const unseen = heroUsesOf(run({ unknown: 1, won: [["a", "b", "c", "d"], ["a", "e", "f", "g"]] }), [], 2)!;
    expect(["a", "b", "q"].map((x) => usesText(unseen, x))).toEqual(["2/2", "1+/2", "?/2"]);
  });
});
