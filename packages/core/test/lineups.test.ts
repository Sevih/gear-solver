// The preparation screen's teams and the lineups saved in the game, on the
// shapes captured on 20/12 (Singularity, Pursuit Operation) and the client's
// classes for the two without a capture (World Boss, Guild Raid).
import { describe, expect, it } from "vitest";
import { hasLineupList, parseGameTeams, parseInventory, parseLineups, parseRankedTeams, parseWorldBossRankings, parseWorldBossDeck } from "../src/index.js";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const item = (ItemUID: string, CharUID: string) => ({ ItemUID, CharUID, ItemID: 775, Exp: 0, BreakLimitLevel: 0, Quantity: 1, SmeltingCount: 0, IsLock: 0, OptionList: [24, 0, 0], SubOptionList: [] });
const entry = (CharUID: string, CharID: number, items: string[] = []) => ({ CharData: { CharUID, CharID }, ItemList: items.map((u) => item(u, CharUID)) });
const EMPTY = { CharData: { CharUID: "0", CharID: 0 }, ItemList: null };

describe("parseWorldBossRankings", () => {
  it("by league, by rank; a broken line or file gives none", () => {
    const row = (Player: unknown, Ranking: number) => ({ Player, Ranking, TotalDamage: 10 * Ranking, FavoriteCharID: 2000001 });
    const at = "2026-12-22T17:33:00.0000000Z";
    const r = parseWorldBossRankings({ Leagues: { 9: { At: at, RankingList: null, GlobalRankingList: [row("b", 2), row("a", 1), row(3, 3), null] }, 8: null } });
    expect(r).toEqual({ 9: { at: Date.parse(at), server: [], global: [{ player: "a", rank: 1, damage: 10, favorite: 2000001 }, { player: "b", rank: 2, damage: 20, favorite: 2000001 }] } });
    expect([null, {}, { Leagues: [] }].map(parseWorldBossRankings)).toEqual([{}, {}, {}]);
  });
});

describe("parseRankedTeams", () => {
  it("the twelve places, the heroes' gear, the account's geas and archive, each hero's own gift", () => {
    const raw = { At: "2026-12-22T17:33:00Z", League: "9", Player: "a", RankingUserDeckData: {
      CharAndItemList: [entry("11", 2000001, ["901", "902"]), EMPTY, entry("13", 2000003, ["903"])],
      GiftList: [{ CharID: 0, GiftID: 1, Level: 10 }, { CharID: 2000003, GiftID: 7, Level: 2 }],
      ArchiveCompleteCount: 480, Damage: 59, TotalStarCount: 525,
    } };
    for (const e of raw.RankingUserDeckData.CharAndItemList) for (const i of e.ItemList ?? []) (i.SubOptionList as unknown[]).push({ OptionID: 1, Level: 1 });
    const r = parseRankedTeams({ Decks: [raw] })[0]!;
    expect([r.player, r.league, r.at]).toEqual(["a", "9", Date.parse("2026-12-22T17:33:00Z")]);
    expect(r.heroes).toEqual(["11", null, "13", ...Array(9).fill(null)]);
    expect([r.damage, r.archive, r.geasLevels]).toEqual([59, 480, { 1: 10 }]);
    expect(r.inventory.gear.map((g) => [g.uid, g.equippedBy])).toEqual([["901", "11"], ["902", "11"], ["903", "13"]]);
    expect(r.inventory.characters.map((c) => [c.uid, c.personalGift])).toEqual([["11", undefined], ["13", { 7: 2 }]]);
  });
  it("no team, an empty one, a broken answer: none", () => {
    const decks = [null, {}, { Player: "a", RankingUserDeckData: null }, { Player: "a", RankingUserDeckData: { CharAndItemList: [EMPTY, null] } }, { RankingUserDeckData: { CharAndItemList: [entry("11", 2000001)] } }];
    expect([parseRankedTeams({ Decks: decks }), parseRankedTeams(null), parseRankedTeams({})]).toEqual([[], [], []]);
  });
});

describe("parseGameTeams", () => {
  it("name in UTF-8, CP, empty positions as null, in the list's order", () => {
    const list = [
      { Num: 7, BattlePower: 498296, DeckName: b64("Arène"), CharList: ["1", "2", "3", "4"] },
      { Num: 5, BattlePower: 539565, DeckName: "", CharList: ["6012124257", "6005934488", "0", ""] },
    ];
    expect(parseGameTeams(list)).toEqual([
      { num: 5, name: "", cp: 539565, heroes: ["6012124257", "6005934488", null, null] },
      { num: 7, name: "Arène", cp: 498296, heroes: ["1", "2", "3", "4"] },
    ]);
    expect(parseGameTeams(undefined)).toEqual([]);
    expect(parseInventory({ ItemList: [] } as never, { CharList: [], DeckList: list }).gameTeams).toHaveLength(2);
    expect(parseInventory({ ItemList: [] } as never, { CharList: [] })).not.toHaveProperty("gameTeams");
  });
});

describe("parseWorldBossDeck", () => {
  it("the twelve places of the team set for the fight, empty ones kept", () => {
    const raw = { WorldBossInfo: { WorldBossID: 27, LeagueID: 99 }, Deck: { CharList: ["11", "0", "13"] } };
    expect(parseWorldBossDeck(raw)).toEqual({ season: 27, league: "99", heroes: ["11", null, "13", ...Array(9).fill(null)] });
    expect([null, {}, { Deck: {} }, { Deck: { CharList: ["0"] } }].map(parseWorldBossDeck)).toEqual([null, null, null, null]);
  });
});

describe("parseLineups", () => {
  it("Singularity: boss, damage, chain order as { rank: position }, the pieces saved", () => {
    const [l] = parseLineups("singularity", { SingularitySaveDeckInfo: [
      { BossGroupID: 3, Damage: 39330186, ChainList: { 0: 0, 1: 2, 2: 3, 3: 1 }, CharAndItemList: [entry("10", 2000001, ["901"]), entry("11", 2000002), EMPTY, entry("12", 2000003, ["902"])] },
    ] });
    expect(l).toMatchObject({ id: "singularity:3:0", content: "singularity", bossKey: 3, damage: 39330186, savedAt: null });
    expect(l!.teams).toHaveLength(1);
    expect(l!.teams[0]!.chain).toEqual([0, 2, 3, 1]);
    expect(l!.teams[0]!.heroes.map((h) => h && [h.uid, h.charId])).toEqual([["10", 2000001], ["11", 2000002], null, ["12", 2000003]]);
  });

  it("Pursuit Operation: chain order as text, the date; a broken order reads as none", () => {
    const row = (ChainList: unknown) => ({ ChaseID: 9, Damage: 1175555, ChainList, UpdateTime: "2026-12-18T15:30:58.000Z", CharAndItemList: [entry("10", 1), entry("11", 2), entry("12", 3), entry("13", 4)] });
    const of = (c: unknown) => parseLineups("pursuit", { IrregularChaseSaveDeckList: [row(c)] })[0]!;
    expect(of("0,2,3,1")).toMatchObject({ bossKey: 9, savedAt: "2026-12-18T15:30:58.000Z", teams: [{ chain: [0, 2, 3, 1] }] });
    for (const bad of ["", "0,1", "0,0,1,2", "0,1,2,7", null, undefined]) expect(of(bad).teams[0]!.chain).toBeNull();
  });

  it("World Boss: two teams, ten ranks each in the chain order", () => {
    const [l] = parseLineups("worldBoss", { WorldBossSaveDeckList: [{
      DungeonID: 55100004, Damage: 1, ChainList: { 0: 1, 1: 0, 2: 2, 3: 3, 10: 3, 11: 2, 12: 1, 13: 0 },
      CharAndItemList: ["1", "2", "3", "4", "5", "6", "7"].map((u) => entry(u, 1)),
    }] });
    expect(l!.teams.map((t) => [t.heroes.map((h) => h?.uid ?? null), t.chain])).toEqual([
      [["1", "2", "3", "4"], [1, 0, 2, 3]], [["5", "6", "7", null], [3, 2, 1, 0]],
    ]);
  });

  it("Guild Raid: two records of the same boss stay apart", () => {
    const rec = (GuildRaidSaveDeckUID: number) => ({ GuildRaidGradeID: 1309, GuildRaidSaveDeckUID, Damage: 5, CharAndItemList: [entry("1", 1)] });
    expect(parseLineups("guildRaid", { GuildRaidSaveDeck: [rec(71), rec(72)] }).map((l) => l.id)).toEqual(["guildRaid:1309:71", "guildRaid:1309:72"]);
  });

  it("a missing or odd list is told apart from an empty one", () => {
    for (const v of [[], null, {}]) expect(hasLineupList("worldBoss", { WorldBossSaveDeckList: v })).toBe(true);
    for (const raw of [null, undefined, [], {}, { WorldBossSaveDeckList: "x" }, { WorldBossSaveDeckList: { 0: {} } }, { GuildRaidSaveDeck: [] }]) expect(hasLineupList("worldBoss", raw)).toBe(false);
  });

  it("no list, an empty lineup: none", () => {
    expect(parseLineups("worldBoss", { RankingRewardInfo: [] })).toEqual([]);
    expect(parseLineups("pursuit", null)).toEqual([]);
    expect(parseLineups("singularity", { SingularitySaveDeckInfo: [{ BossGroupID: 1, CharAndItemList: [EMPTY, null] }] })).toEqual([]);
  });
});
