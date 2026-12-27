/**
 * The lineups the player saved in the game after a fight (Dimensional
 * Singularity, Pursuit Operation, World Boss, Guild Raid), read only, each
 * with the pieces its heroes wore when it was saved. The preparation screen's
 * teams: `Inventory.gameTeams` (`parseGameTeams`).
 *
 * Positions, as the game numbers them: 0 right, 1 top, 2 bottom, 3 left.
 */
import type { RawCharacter, RawItem, RawUserCharacter, RawUserItem } from "./raw.js";
import type { GearPiece, Inventory } from "./types.js";
import type { GameData, UserGeasLevels } from "./gamedata.js";
import { gameUidOf, isGear, parseGearPiece, parseInventory, TEAM_POSITIONS, withPersonalGift, type RawPersonalGift } from "./parse.js";

export type LineupContent = "singularity" | "pursuit" | "worldBoss" | "guildRaid";

/** A hero of a saved lineup. */
export interface LineupHero {
  uid: string;
  charId: number;
  /** The pieces the save holds, as they were then (the game may hold fewer
   *  than the hero wore). */
  gear: GearPiece[];
}

export interface Lineup {
  /** Unique among the lineups: content, boss number and save. */
  id: string;
  content: LineupContent;
  /** The boss number the game files it under (`TeamBossesTable.lineups`):
   *  SingularBossGroupID, IrregularChase ID, World Boss DungeonID or
   *  GuildRaidGradeID. */
  bossKey: number;
  damage: number;
  /** When it was saved (ISO UTC); null where the game doesn't say. */
  savedAt: string | null;
  /** One team per four positions (the World Boss has two), null where a
   *  position is empty. */
  teams: Array<{
    heroes: Array<LineupHero | null>;
    /** Chain order: the position that plays 1st, 2nd…; null when not saved. */
    chain: number[] | null;
  }>;
}

/** The World Boss team set in the game, as its answer gives it. */
export interface WorldBossDeck {
  season: number;
  league: string;
  /** Twelve positions: team 1, team 2, supporters; null where empty. */
  heroes: Array<string | null>;
}

/** The World Boss team of a ranked player, opened in the game (plugin
 *  0.10.0+): their heroes with what sets their stats. Nobody is named. */
export interface RankedTeam {
  /** Whose: a code made by the plugin, the same as in the ranking. */
  player: string;
  league: string;
  /** When it was opened (ms). */
  at: number;
  damage: number;
  /** Twelve positions, as `WorldBossDeck.heroes`: uids of `inventory`. */
  heroes: Array<string | null>;
  /** The player's side of it: these heroes and the gear they wear. */
  inventory: Inventory;
  geasLevels: UserGeasLevels;
  /** Archive rewards unlocked (`resolveCodexLevel`). */
  archive: number;
}

/** A line of the World Boss ranking. Nobody is named: `player` is a code. */
export interface RankedEntry {
  player: string;
  rank: number;
  damage: number;
  /** charId of the hero on their profile, 0 when unknown. */
  favorite: number;
}

/** One league's ranking, as last read in the game (plugin 0.10.0+). */
export interface WorldBossRanking {
  at: number;
  server: RankedEntry[];
  global: RankedEntry[];
}

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): number => Number(v ?? 0) || 0;
/** Where each content's response keeps its lineups, and their boss number. */
const SOURCES: Record<LineupContent, { list: string; key: string }> = {
  singularity: { list: "SingularitySaveDeckInfo", key: "BossGroupID" },
  pursuit: { list: "IrregularChaseSaveDeckList", key: "ChaseID" },
  worldBoss: { list: "WorldBossSaveDeckList", key: "DungeonID" },
  guildRaid: { list: "GuildRaidSaveDeck", key: "GuildRaidGradeID" },
};

/** Chain order of team `t`: « 0,1,3,2 », or `{ rank: position }` with ten
 *  ranks per team (10 = first of the second team). */
function chainOf(raw: unknown, t: number): number[] | null {
  let out: number[] = [];
  if (typeof raw === "string") out = t === 0 && raw !== "" ? raw.split(",").map(Number) : [];
  else if (Array.isArray(raw)) out = t === 0 ? raw.map(Number) : [];
  else if (isRecord(raw)) {
    out = Object.entries(raw)
      .map(([k, v]) => [Number(k), Number(v)] as const)
      .filter(([k]) => Math.floor(k / 10) === t)
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v);
  }
  const ok = out.length === TEAM_POSITIONS && new Set(out).size === TEAM_POSITIONS && out.every((p) => Number.isInteger(p) && p >= 0 && p < TEAM_POSITIONS);
  return ok ? out : null;
}

function heroOf(entry: unknown, game?: GameData): LineupHero | null {
  if (!isRecord(entry) || !isRecord(entry.CharData)) return null;
  const c = entry.CharData as unknown as RawCharacter;
  const uid = gameUidOf(c.CharUID);
  if (!uid || !num(c.CharID)) return null;
  const items = (Array.isArray(entry.ItemList) ? entry.ItemList : []).filter((i): i is RawItem => isRecord(i) && gameUidOf(i.ItemUID) != null);
  return { uid, charId: num(c.CharID), gear: items.filter((i) => isGear(i, game)).map((i) => parseGearPiece(i, game)) };
}

/** The World Boss team of the `/worldBoss/info` answer; null when it has none. */
export function parseWorldBossDeck(raw: unknown): WorldBossDeck | null {
  if (!isRecord(raw) || !isRecord(raw.Deck) || !Array.isArray(raw.Deck.CharList)) return null;
  const info = isRecord(raw.WorldBossInfo) ? raw.WorldBossInfo : {};
  const list = raw.Deck.CharList as unknown[];
  const heroes = Array.from({ length: 3 * TEAM_POSITIONS }, (_, i) => gameUidOf(list[i]));
  return heroes.some(Boolean) ? { season: num(info.WorldBossID), league: String(info.LeagueID ?? ""), heroes } : null;
}

/** The rankings kept by the plugin, by league. */
export function parseWorldBossRankings(raw: unknown): Record<string, WorldBossRanking> {
  const leagues = isRecord(raw) && isRecord(raw.Leagues) ? raw.Leagues : {};
  const rows = (list: unknown): RankedEntry[] => (Array.isArray(list) ? list : [])
    .filter((r): r is Json => isRecord(r) && typeof r.Player === "string" && num(r.Ranking) > 0)
    .map((r) => ({ player: String(r.Player), rank: num(r.Ranking), damage: num(r.TotalDamage), favorite: num(r.FavoriteCharID) }))
    .sort((a, b) => a.rank - b.rank);
  return Object.fromEntries(Object.entries(leagues).flatMap(([league, l]) =>
    isRecord(l) ? [[league, { at: Date.parse(String(l.At)) || 0, server: rows(l.RankingList), global: rows(l.GlobalRankingList) }]] : []));
}

/** The ranked players' teams kept by the plugin, newest first. */
export function parseRankedTeams(raw: unknown, game?: GameData): RankedTeam[] {
  return (isRecord(raw) && Array.isArray(raw.Decks) ? raw.Decks : []).flatMap((d: unknown) => {
    const team = isRecord(d) && typeof d.Player === "string" ? parseRankedTeam(d, game) : null;
    return team ? [team] : [];
  });
}

function parseRankedTeam(raw: Json, game?: GameData): RankedTeam | null {
  const data = isRecord(raw.RankingUserDeckData) ? raw.RankingUserDeckData : null;
  const entries = (Array.isArray(data?.CharAndItemList) ? data.CharAndItemList : []).slice(0, 3 * TEAM_POSITIONS)
    .map((e: unknown) => (isRecord(e) && isRecord(e.CharData) && gameUidOf(e.CharData.CharUID) && num(e.CharData.CharID) ? e : null));
  if (!data || !entries.some(Boolean)) return null;
  const own = entries.filter((e) => e != null);
  const items = own.flatMap((e) => (Array.isArray(e.ItemList) ? e.ItemList : []).filter((i): i is RawItem => isRecord(i) && gameUidOf(i.ItemUID) != null));
  const gifts = (Array.isArray(data.GiftList) ? data.GiftList : []).filter(isRecord);
  return {
    player: String(raw.Player), league: String(raw.League ?? ""), at: Date.parse(String(raw.At)) || 0,
    damage: num(data.Damage),
    heroes: Array.from({ length: 3 * TEAM_POSITIONS }, (_, i) => gameUidOf((entries[i]?.CharData as Json | undefined)?.CharUID)),
    inventory: withPersonalGift(
      parseInventory({ ItemList: items } as RawUserItem, { CharList: own.map((e) => e.CharData) } as unknown as RawUserCharacter, game),
      gifts.filter((g) => num(g.CharID) > 0) as unknown as RawPersonalGift[],
    ),
    geasLevels: Object.fromEntries(gifts.filter((g) => !num(g.CharID)).map((g) => [String(g.GiftID), num(g.Level)])),
    archive: num(data.ArchiveCompleteCount),
  };
}

/** Whether a content's response holds its list of lineups, be it empty: without
 *  it, no lineup read doesn't mean none saved. */
export function hasLineupList(content: LineupContent, raw: unknown): boolean {
  const { list } = SOURCES[content];
  if (!isRecord(raw) || !(list in raw)) return false;
  const v = raw[list];
  return v === null || Array.isArray(v) || (isRecord(v) && Object.keys(v).length === 0);
}

/** The lineups of one content's response, in the game's order; [] when it
 *  holds none. Never throws on a missing part. */
export function parseLineups(content: LineupContent, raw: unknown, game?: GameData): Lineup[] {
  const { list, key } = SOURCES[content];
  const rows = isRecord(raw) && Array.isArray(raw[list]) ? (raw[list] as unknown[]).filter(isRecord) : [];
  return rows.flatMap((r, n) => {
    const entries = Array.isArray(r.CharAndItemList) ? r.CharAndItemList : [];
    const heroes = entries.map((e) => heroOf(e, game));
    if (!heroes.some(Boolean)) return [];
    const teams: Lineup["teams"] = [];
    for (let t = 0; t * TEAM_POSITIONS < heroes.length; t++) {
      const at = heroes.slice(t * TEAM_POSITIONS, (t + 1) * TEAM_POSITIONS);
      while (at.length < TEAM_POSITIONS) at.push(null);
      if (at.some(Boolean)) teams.push({ heroes: at, chain: chainOf(r.ChainList ?? r.ChainLis, t) });
    }
    return [{
      id: `${content}:${num(r[key])}:${gameUidOf(r.GuildRaidSaveDeckUID) ?? n}`,
      content, bossKey: num(r[key]), damage: num(r.Damage),
      savedAt: typeof r.UpdateTime === "string" ? r.UpdateTime : null,
      teams,
    }];
  });
}
