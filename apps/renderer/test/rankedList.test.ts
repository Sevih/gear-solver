// « Ranked team »: the players offered (sevih, 23/12), ten at a time.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GameData, RankedEntry, RankedTeam } from "@gear-solver/core";
import { rankedRows } from "../src/lib/teams/rankedList.js";
import { unfinishedTeam, unusualScore, unusualScores, unusualTeams } from "../src/lib/teams/rankedUnusual.js";
import type { RankedHero } from "../src/lib/teams/rankedTeam.js";
import { BACKUP_KEYS, STORAGE_KEYS } from "../src/lib/storage/keys.js";
import { RankedPanel, type RankedPanelProps } from "../src/screens/teams/RankedPanel.js";

afterEach(() => vi.unstubAllGlobals());

const entries: RankedEntry[] = Array.from({ length: 14 }, (_, i) => ({ player: `p${i + 1}`, rank: i + 1, damage: 1000 - i, favorite: 2000001 }));
const team = (player: string, damage = 5): RankedTeam => ({ player, league: "9", at: Date.parse("2026-12-22T17:33:00Z"), damage, heroes: ["a"], inventory: { characters: [{ uid: "a", charId: 1 }], gear: [] }, geasLevels: {}, archive: 0 }) as unknown as RankedTeam;
const ids = (rows: Array<{ player: string }>) => rows.map((r) => r.player).join();

/** Level = exp here; 9 stars show as 6. */
const GAME = { characters: { 1: { ingredients: { transcendByStar: { 9: { showUIStar: 6 }, 8: { showUIStar: 5 } } } } }, expCharacter: Array.from({ length: 121 }, (_, i) => i) } as unknown as GameData;
const SLOTS = ["weapon", "helmet", "armor", "gloves", "boots", "accessory"];
const hero = (stars = 9, exp = 110, enhanceLevel = 10, slots = SLOTS): RankedHero => ({ part: "team1", slot: 0, heroUid: null, theirs: { uid: "a", charId: 1, stars, exp }, gear: slots.map((slot) => ({ slot, enhanceLevel })) }) as unknown as RankedHero;
const eight = (weak: RankedHero, n: number) => Array.from({ length: 8 }, (_, i) => (i < n ? weak : hero()));

describe("the lines worth a second look", () => {
  it("a score far over the next ones, not a strong first", () => {
    const of = (...damage: number[]) => damage.map((d, i): RankedEntry => ({ player: `p${i}`, rank: i + 1, damage: d, favorite: 0 }));
    expect(unusualScore(of(306, 59, 56, 52, 47, 43, 42, 41, 35, 34, 33), 0)).toBe("score 7 times the next ones");
    expect(unusualScore(of(59, 56, 52, 47, 43, 42, 41, 35, 34, 33, 32), 0)).toBeNull();
    expect(unusualScore(of(306, 59), 0)).toBeNull();
    // Two of them at the top: both.
    expect([0, 1].map((i) => unusualScore(of(310, 306, 59, 56, 52, 47, 43, 42, 41, 35, 34, 33), i) != null)).toEqual([true, true]);
  });
  it("half of the heroes unfinished, whatever they lack; fewer say nothing", () => {
    expect(unfinishedTeam(eight(hero(8), 4), GAME)).toBe("4 heroes under 6★");
    expect(unfinishedTeam(eight(hero(8), 3), GAME)).toBeNull();
    expect(unfinishedTeam([hero(8), hero(9, 60), hero(9, 110, 2), hero(9, 110, 2), ...eight(hero(), 0).slice(4)], GAME)).toBe("1 hero under 6★, 1 hero under level 100, 2 heroes with gear barely enhanced");
    // Pieces missing from the save: not a sign.
    expect(unfinishedTeam(eight(hero(9, 110, 10, []), 8), GAME)).toBeNull();
    expect(unfinishedTeam([hero(8), hero(8), hero(), hero()], GAME)).toBeNull();
    expect(unfinishedTeam([], GAME)).toBeNull();
  });
  it("no hero in common with the others, once three others are known", () => {
    const of = (player: string, charId: number) => ({ ...team(player), inventory: { characters: [{ uid: "a", charId, stars: 9, exp: 110 }], gear: [] } }) as unknown as RankedTeam;
    const teams = [of("a", 1), of("b", 1), of("c", 1), of("odd", 2)];
    expect([...unusualTeams(teams, ["team1"], GAME)]).toEqual([["odd", "no hero in common with the 3 other teams opened"]]);
    expect(unusualTeams(teams.slice(1), ["team1"], GAME).size).toBe(0);
  });
  it("out of the ten, still listed when a place there would show them", () => {
    const r = rankedRows(entries, [], new Set(), new Map([["p1", "why"], ["p14", "why"]]));
    expect([ids(r.top), ids(r.unusual)]).toEqual(["p2,p3,p4,p5,p6,p7,p8,p9,p10,p11", "p1"]);
  });
});

describe("the players offered", () => {
  it("ten, the next ones in place of the hidden; a team opened further down stays offered", () => {
    const r = rankedRows(entries, [team("p2"), team("p13"), team("gone", 7)], new Set(["p1", "p5"]));
    expect(ids(r.top)).toBe("p2,p3,p4,p6,p7,p8,p9,p10,p11,p12");
    expect([ids(r.opened), ids(r.hidden)]).toEqual(["p13,gone", "p1,p5"]);
    expect([r.top[0]!.team?.damage, r.top[0]!.damage, r.top[1]!.team]).toEqual([5, 999, null]);
    expect(r.opened[1]).toMatchObject({ rank: null, damage: 7 });
  });
  it("no ranking read: the teams opened alone", () => {
    expect(rankedRows([], [team("x")], new Set())).toMatchObject({ top: [], opened: [{ player: "x" }], hidden: [] });
  });
  it("on screen: the mark in the hardest league only, and undone both ways", () => {
    const far = entries.map((e) => (e.rank === 1 ? { ...e, damage: 9000 } : e));
    expect([...unusualScores(far).keys()]).toEqual(["p1"]);
    const html = (hardest: boolean, normal: string[] = []) => {
      vi.stubGlobal("localStorage", { getItem: (k: string) => (k === "gs.teams.rankedNormal" ? JSON.stringify(normal) : null), setItem: () => {} });
      const props: RankedPanelProps = { ranking: { at: 0, server: [], global: far }, teams: [], roster: [], parts: ["team1"], nameOf: () => "Hero", game: GAME, hardest, reading: null, busy: false, warningOf: () => null, onUse: () => {}, onClose: () => {} };
      const h = renderToStaticMarkup(createElement(RankedPanel, props));
      return [h.includes("Worth a second look"), h.includes("Show normally"), h.includes("Mark again")];
    };
    expect([html(true), html(false), html(true, ["p1"]), html(false, ["p1"])]).toEqual([[true, true, false], [false, false, false], [false, false, true], [false, false, false]]);
  });
  it("whom the user hid stays on this install: known to the app, never in a backup", () => {
    expect(STORAGE_KEYS.some((k) => k.key === "gs.teams.rankedHidden")).toBe(true);
    expect(BACKUP_KEYS.some((k) => k.key === "gs.teams.rankedHidden")).toBe(false);
  });
  it("on screen: score on every line, usable once opened, the date of the team", () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    const props: RankedPanelProps = { ranking: { at: 0, server: [], global: entries }, teams: [team("p2")], roster: [], parts: ["team1", "team2"], nameOf: () => "Hero", game: GAME, hardest: true, reading: null, busy: false, warningOf: () => null, onUse: () => {}, onClose: () => {} };
    const html = renderToStaticMarkup(createElement(RankedPanel, props));
    // Hidden, then gone from the ranking: still counted, so still undone.
    vi.stubGlobal("localStorage", { getItem: (k: string) => (k === "gs.teams.rankedHidden" ? '["p1","gone"]' : null), setItem: () => {} });
    expect(renderToStaticMarkup(createElement(RankedPanel, props))).toContain("2 hidden");
    expect(html.match(/<li/g)).toHaveLength(10);
    expect(html.match(/open this player in the game/g)).toHaveLength(9);
    expect(html.match(/Use this team/g)).toHaveLength(1);
    expect([html.includes("1,000"), html.includes("opened Dec 22"), html.includes(" at 5<")]).toEqual([true, true, true]);
  });
});
