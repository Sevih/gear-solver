// Followed heroes (Settings › Presets & heroes): a switch per base rarity, choices of
// their own for the heroes set apart.
import { describe, expect, it } from "vitest";
import {
  ALL_TRACKED, TRACKED_HEROES_CODEC, isTracked, normalizeTrackedHeroes, setHeroTracked, setStarTracked,
} from "../src/lib/storage/trackedHeroes.js";

const one = { charId: 2000011, star: 1 };
const two = { charId: 2000001, star: 2 };
const three = { charId: 2000124, star: 3 };
const roster = [one, two, three];
const followed = (t: typeof ALL_TRACKED) => roster.filter((h) => isTracked(t, h)).map((h) => h.star);

describe("trackedHeroes", () => {
  it("follows every hero by default, one unknown to the game data included", () => {
    expect(followed(ALL_TRACKED)).toEqual([1, 2, 3]);
    expect(isTracked(setStarTracked(ALL_TRACKED, 1, false, roster), { charId: 9, star: null })).toBe(true);
  });

  it("a rarity's switch covers its heroes, the ones recruited later too", () => {
    const t = setStarTracked(ALL_TRACKED, 1, false, roster);
    expect(followed(t)).toEqual([2, 3]);
    expect(isTracked(t, { charId: 2000017, star: 1 })).toBe(false);
    expect(followed(setStarTracked(t, 1, true, roster))).toEqual([1, 2, 3]);
  });

  it("a hero can be set apart, and goes back to the switch when they agree", () => {
    const noOne = setStarTracked(ALL_TRACKED, 1, false, roster);
    const t = setHeroTracked(noOne, one, true);
    expect(followed(t)).toEqual([1, 2, 3]);
    expect(setHeroTracked(t, one, false)).toEqual(noOne);
    expect(setHeroTracked(ALL_TRACKED, two, true)).toEqual(ALL_TRACKED);
  });

  it("flipping a rarity drops its heroes' own choices, not the others'", () => {
    const t = setHeroTracked(setHeroTracked(ALL_TRACKED, one, false), three, false);
    const flipped = setStarTracked(t, 1, true, roster);
    expect(flipped.heroes).toEqual({ "2000124": false });
    expect(followed(flipped)).toEqual([1, 2]);
  });

  it("reads back what it stores, and refuses another shape", () => {
    const t = setHeroTracked(setStarTracked(ALL_TRACKED, 2, false, roster), three, false);
    expect(TRACKED_HEROES_CODEC.deserialize(JSON.stringify(t))).toEqual(t);
    for (const bad of [null, [], "all", {}, { hiddenStars: [1] }, { hiddenStars: 1, heroes: {} }]) expect(normalizeTrackedHeroes(bad)).toBeUndefined();
    expect(normalizeTrackedHeroes({ hiddenStars: [1, 7, "2"], heroes: { a: true, b: 1 } })).toEqual({ hiddenStars: [1], heroes: { a: true } });
    expect(() => TRACKED_HEROES_CODEC.deserialize("[]")).toThrow();
  });
});
