// « Ranked team »: the players offered (sevih, 23/12), ten at a time.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { RankedEntry, RankedTeam } from "@gear-solver/core";
import { rankedRows } from "../src/lib/teams/rankedList.js";
import { BACKUP_KEYS, STORAGE_KEYS } from "../src/lib/storage/keys.js";
import { RankedPanel, type RankedPanelProps } from "../src/screens/teams/RankedPanel.js";

afterEach(() => vi.unstubAllGlobals());

const entries: RankedEntry[] = Array.from({ length: 14 }, (_, i) => ({ player: `p${i + 1}`, rank: i + 1, damage: 1000 - i, favorite: 2000001 }));
const team = (player: string, damage = 5): RankedTeam => ({ player, league: "9", at: Date.parse("2026-12-22T17:33:00Z"), damage, heroes: ["a"], inventory: { characters: [{ uid: "a", charId: 1 }], gear: [] }, geasLevels: {}, archive: 0 }) as unknown as RankedTeam;
const ids = (rows: Array<{ player: string }>) => rows.map((r) => r.player).join();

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
  it("whom the user hid stays on this install: known to the app, never in a backup", () => {
    expect(STORAGE_KEYS.some((k) => k.key === "gs.teams.rankedHidden")).toBe(true);
    expect(BACKUP_KEYS.some((k) => k.key === "gs.teams.rankedHidden")).toBe(false);
  });
  it("on screen: score on every line, usable once opened, the date of the team", () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    const props: RankedPanelProps = { ranking: { at: 0, server: [], global: entries }, teams: [team("p2")], roster: [], parts: ["team1", "team2"], nameOf: () => "Hero", reading: null, busy: false, warningOf: () => null, onUse: () => {}, onClose: () => {} };
    const html = renderToStaticMarkup(createElement(RankedPanel, props));
    expect(html.match(/<li/g)).toHaveLength(10);
    expect(html.match(/open this player in the game/g)).toHaveLength(9);
    expect(html.match(/Use this team/g)).toHaveLength(1);
    expect([html.includes("1,000"), html.includes("opened Dec 22"), html.includes(" at 5<")]).toEqual([true, true, true]);
  });
});
