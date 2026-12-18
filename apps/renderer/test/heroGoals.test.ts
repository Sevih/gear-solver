// What a hero's maximum leaves out in Heroes › Progress (sevih, 18/12): an EE,
// Personal Gift trees or nodes. Everything counts by default.
import { describe, expect, it } from "vitest";
import {
  HERO_GOALS_CODEC, NO_GOALS, giftExcluded, isAxisExcluded, isHeroGoal, normalizeHeroGoals, setAxisExcluded, setGiftExcluded,
} from "../src/lib/storage/heroGoals.js";
import { STORAGE_KEYS } from "../src/lib/storage/keys.js";

describe("heroGoals", () => {
  it("nothing is left out by default", () => {
    expect(isAxisExcluded(NO_GOALS, 2000043, "ee")).toBe(false);
    expect([...giftExcluded(NO_GOALS, 2000043)]).toEqual([]);
  });

  it("an axis goes out and back in; an emptied entry goes away", () => {
    const off = setAxisExcluded(NO_GOALS, 2000043, "eeFusion", true);
    expect(off).toEqual({ "2000043": { axes: ["eeFusion"] } });
    expect(isAxisExcluded(off, "2000043", "eeFusion")).toBe(true);
    expect(isAxisExcluded(off, 2000043, "ee")).toBe(false);
    expect(setAxisExcluded(setAxisExcluded(off, 2000043, "eeFusion", true), 2000043, "eeFusion", true)).toEqual(off);
    expect(setAxisExcluded(off, 2000043, "eeFusion", false)).toEqual({});
  });

  it("Personal Gift trees and nodes are kept apart from the axes", () => {
    const g = setGiftExcluded(setGiftExcluded(setAxisExcluded(NO_GOALS, 7, "ee", true), 7, "defense", true), 7, "1004", true);
    expect(g).toEqual({ "7": { axes: ["ee"], gift: ["defense", "1004"] } });
    expect([...giftExcluded(g, 7)]).toEqual(["defense", "1004"]);
    expect(setGiftExcluded(g, 7, "defense", false)).toEqual({ "7": { axes: ["ee"], gift: ["1004"] } });
  });

  it("reads a stored or imported value, dropping what isn't one", () => {
    expect(normalizeHeroGoals({ "1": { axes: ["ee", "ee", 3] }, "2": { gift: "x" }, "3": {}, "4": { gift: ["1001"] } }))
      .toEqual({ "1": { axes: ["ee"] }, "4": { gift: ["1001"] } });
    expect(normalizeHeroGoals([])).toBeUndefined();
    expect(isHeroGoal({ axes: ["ee"] })).toBe(true);
    expect(isHeroGoal({ axes: "ee" })).toBe(false);
    expect(HERO_GOALS_CODEC.deserialize('{"1":{"axes":["ee"]}}')).toEqual({ "1": { axes: ["ee"] } });
    expect(() => HERO_GOALS_CODEC.deserialize("[]")).toThrow();
  });

  it("goes with the backup", () => {
    expect(STORAGE_KEYS.find((k) => k.key === "gs.heroes.goals")).toMatchObject({ backup: true, merge: { shape: "map" } });
  });
});
