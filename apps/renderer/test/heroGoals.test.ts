// What a hero's maximum leaves out in Heroes › Progress (sevih, 18/12): an EE,
// Personal Gift trees or nodes. Everything counts by default.
import { describe, expect, it } from "vitest";
import {
  HERO_GOALS_CODEC, NO_GOALS, axisTarget, giftExcluded, isAxisExcluded, isHeroGoal, normalizeHeroGoals, setAxisExcluded, setAxisTarget, setGiftExcluded,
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

  it("a target below the maximum; setting one counts the axis again, leaving it out drops it", () => {
    const t = setAxisTarget(setAxisExcluded(NO_GOALS, 7, "level", true), 7, "level", 100);
    expect(t).toEqual({ "7": { targets: { level: 100 } } });
    expect(axisTarget(t, "7", "level")).toBe(100);
    expect(setAxisExcluded(t, 7, "level", true)).toEqual({ "7": { axes: ["level"] } });
    expect(setAxisTarget(t, 7, "level", null)).toEqual({});
    expect(normalizeHeroGoals({ "7": { axes: ["ee"], targets: { ee: 5, level: 100, bad: 1.5, neg: -2 } } }))
      .toEqual({ "7": { axes: ["ee"], targets: { level: 100 } } });
  });

  it("goes with the backup", () => {
    expect(STORAGE_KEYS.find((k) => k.key === "gs.heroes.goals")).toMatchObject({ backup: true, merge: { shape: "map" } });
  });
});
