// The game's teams and saved lineups in the Teams tab (sevih, 20/12): the
// boss's name, where the saved pieces are now, the import as teams.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GameData, GearPiece, Lineup, TeamBossesTable } from "@gear-solver/core";
import { GameTeams } from "../src/screens/teams/GameTeams.js";
import { gameTeamName, lineupBossOf, lineupPieceCounts, teamOfGameTeam, teamsOfLineup, type TeamImport } from "../src/lib/teams/gameTeams.js";
import { buildStaleness, createTeam, TEAM_NAME_MAX, type Team } from "../src/lib/teams/teams.js";
import { filterDefaults } from "../src/lib/solver/builderFilters.js";
import { isReadableTeam } from "../src/lib/storage/teams.js";

const TABLE: TeamBossesTable = {
  modes: [
    { id: "dimensional-singularity", name: "Dimensional Singularity", icon: "i", bosses: [
      { id: "60000012", name: "Skuld", element: "light", image: "a", windows: [] }, { id: "60000015", name: "Skuld", element: "dark", image: "b", windows: [] },
      { id: "60000005", name: "Frozen Dragon of Phantasm Harshna", element: "water", image: "c", windows: [] },
    ] },
    { id: "world-boss", name: "World Boss", icon: "i", bosses: [{ id: "4086007", name: "Primordial Sentinel", image: "e", windows: [] }] },
    { id: "pursuit-operation", name: "Pursuit Operation", icon: "", bosses: [{ id: "wyvre", name: "Mutated Wyvre", element: "light", image: "p", windows: [] }] },
    { id: "guild-raid", name: "Guild Raid", icon: "i", bosses: [{ id: "S4", name: "The Frost Legion", image: "d", windows: [] }] },
  ],
  lineups: {
    singularity: { 9: { boss: "60000012" }, 2: { boss: "60000005" } },
    worldBoss: { 55100003: { boss: "4086007", league: "Very Hard League" } },
    pursuit: { 9: { boss: "wyvre", difficulty: "Very Hard", name: "Mutated Wyvre (Very Hard)", element: "light", image: "p" }, 8: { name: "Mutated Wyvre (Hard)", element: "light", image: "p" } },
    guildRaid: { 1309: { boss: "S4", name: "Frost Warden", grade: 4 } },
  },
};
const game = { characters: {}, equipment: {}, sets: {}, teamBosses: TABLE } as unknown as GameData;
const piece = (uid: string, slot: GearPiece["slot"], equippedBy: string | null = null) => ({
  uid, itemId: 1, slot, rarity: "unique", star: 6, name: uid, breakthrough: 0, reforgeCount: 0, enhanceLevel: 10, singularityLevel: 0, ascended: false, locked: false, equippedBy, main: [], subs: [],
}) as unknown as GearPiece;
const lineup: Lineup = {
  id: "singularity:9:0", content: "singularity", bossKey: 9, damage: 92159250, savedAt: null,
  teams: [{ chain: [0, 2, 3, 1], heroes: [
    { uid: "ak", charId: 1, gear: [piece("w1", "weapon"), piece("t1", "ooparts"), piece("sold", "helmet")] },
    { uid: "ma", charId: 1, gear: [piece("w2", "weapon"), piece("c1", "chaosReactor" as GearPiece["slot"])] },
    null,
    { uid: "left", charId: 1, gear: [] },
  ] }],
};
const now = new Map([piece("w1", "weapon", "ak"), piece("t1", "ooparts", "ma"), piece("w2", "weapon"), piece("c1", "chaosReactor" as GearPiece["slot"], "ma")].map((p) => [p.uid, p]));
const io = (teams: Team[] = []): TeamImport => ({ roster: new Set(["ak", "ma", "ro"]), teams, filters: () => filterDefaults("disable", false), newId: () => "id", now: 5 });

describe("a lineup's boss", () => {
  it("named by the table, under its place; its number without an entry", () => {
    expect(lineupBossOf(lineup, game)).toEqual({ name: "Skuld (light)", element: "light", image: "a", place: { mode: "dimensional-singularity", boss: "60000012" } });
    expect(lineupBossOf({ content: "pursuit", bossKey: 9 }, game)).toEqual({ name: "Mutated Wyvre · Very Hard", element: "light", image: "p", place: { mode: "pursuit-operation", boss: "wyvre" } });
    expect(lineupBossOf({ content: "pursuit", bossKey: 8 }, game)).toEqual({ name: "Mutated Wyvre (Hard)", element: "light", image: "p", place: null });
    expect(lineupBossOf({ content: "guildRaid", bossKey: 1309 }, game)).toMatchObject({ name: "The Frost Legion · Frost Warden · grade 4", place: { mode: "guild-raid", boss: "S4" } });
    expect(lineupBossOf({ content: "worldBoss", bossKey: 55100003 }, game)).toMatchObject({ name: "Primordial Sentinel · Very Hard League", place: { mode: "world-boss", boss: "4086007" } });
    for (const g of [game, null, { teamBosses: { modes: [] } }]) expect(lineupBossOf({ content: "worldBoss", bossKey: 55100004 }, g)).toMatchObject({ name: "Boss 55100004", place: null });
  });
});

describe("where the saved pieces are", () => {
  it("on the hero, on another, free, gone", () => {
    expect(lineupPieceCounts(lineup, now)).toEqual({ hero: 2, other: 1, free: 1, gone: 1 });
  });
});

describe("import", () => {
  it("a lineup: its heroes of the roster in position order, the saved pieces as builds, under its boss", () => {
    const [team, ...rest] = teamsOfLineup(lineup, lineupBossOf(lineup, game), io());
    expect(rest).toEqual([]);
    expect(team).toMatchObject({ name: "Skuld (light) lineup", place: { mode: "dimensional-singularity", boss: "60000012" } });
    expect(team!.members.map((m) => m.heroUid)).toEqual(["ak", "ma"]);
    expect(team!.members[0]!.build).toEqual({ pieceUids: ["w1", "sold", "", "", "", "", "", "t1"], mode: "score", cp: null, at: 5, fromLineup: true });
    expect(team!.members[1]!.build).toMatchObject({ chaosUids: ["c1"] });
    expect(buildStaleness(team!, "ak", now)).toMatchObject({ stale: true, missing: ["sold"] });
    expect(isReadableTeam(JSON.parse(JSON.stringify(team)))).toBe(true);
  });

  it("names within the limit, numbered when taken; two teams of a World Boss", () => {
    const two = { ...lineup, teams: [lineup.teams[0]!, lineup.teams[0]!] };
    expect(teamsOfLineup(two, lineupBossOf(lineup, game), io()).map((t) => t.name)).toEqual(["Skuld (light) lineup", "Skuld (light) lineup 2"]);
    const long = teamsOfLineup({ ...two, bossKey: 2 }, lineupBossOf({ ...lineup, bossKey: 2 }, game), io()).map((t) => t.name);
    expect(long).toEqual(["Frozen Dragon of Phantasm Harshna", "Frozen Dragon of Phantasm Harshna 2"]);
    expect(long.every((n) => n.length <= TEAM_NAME_MAX)).toBe(true);
  });

  it("a game team: heroes only, its name; nothing without a hero of the roster", () => {
    const flex = { num: 0, name: "Flex", cp: 1, heroes: ["ro", null, "ak", "gone"] };
    expect(teamOfGameTeam(flex, io([createTeam("Flex", "x", 1)!]))).toMatchObject({ name: "Flex 2", members: [{ heroUid: "ro", build: null }, { heroUid: "ak", build: null }] });
    expect(teamOfGameTeam({ ...flex, heroes: ["gone", null, null, null] }, io())).toBeNull();
    expect(gameTeamName({ num: 2, name: " " })).toBe("In-game team 3");
  });
});

describe("the hub's block", () => {
  const heroes = new Map(["ak", "ma", "ro"].map((u) => [u, { name: u.toUpperCase(), displayCharId: 1, cls: null, element: null }]));
  const html = (lineups: Lineup[]) => renderToStaticMarkup(createElement(GameTeams, {
    gameTeams: [{ num: 0, name: "Flex", cp: 487836, heroes: ["ak", "ma", null, "ro"] }, { num: 1, name: "None", cp: 0, heroes: [null, null, null, null] }],
    lineups, game, heroes, pieceByUid: now, onImportTeam: () => {}, onImportLineup: () => {},
  }));

  it("teams with their CP and positions; a lineup's boss, damage, chain order and pieces gone or elsewhere", () => {
    const out = html([lineup]);
    expect(out).toContain("Flex");
    expect(out).toContain("487,836 CP");
    expect(out).not.toContain(">None<");
    expect(out).toContain("AK (right)");
    expect(out).toContain("Skuld (light)");
    expect(out).toContain("92,159,250");
    expect(out).toContain("AK (right), chain order 1");
    expect(out).toContain("MA (top), chain order 4");
    expect(out).toContain("1 piece no longer in your inventory");
    expect(out).toContain("1 piece on another hero");
    expect(out).toContain("20 slots not in the save"); // 5 + 7 + 8 of the three heroes
  });

  it("a content without lineups says which screen to open", () => {
    expect(html([])).toContain("Open the World Boss screen in the game");
  });
});
