/**
 * Teams persistence — the Teams tab's list (`lib/teams/teams.ts`), in
 * localStorage under one list (`gs.teams`), newest first. Each member's filters
 * are stored like the per-hero ones (`heroFilters.ts`: the `excludedHeroes` Set
 * as a list) but live in the team only: `gs.solver.heroFilters` is never read
 * nor written from here.
 *
 * Read tolerantly: a malformed team is skipped, the rest loads; inside a team,
 * a malformed member is skipped (and a hero listed twice, or past the fourth,
 * dropped), a malformed build reads as none.
 */
import { saveLocal } from "./saveLocal.js";
import { cloneFilters, deserializeFilters, serializeFilters, type SerializedFilters } from "./heroFilters.js";
import { LOOSENED, PLAN_PARTS, TEAM_MAX_MEMBERS, validTeamName, type PlanPart, type Team, type TeamBuild, type RankedModel, type TeamMember } from "../teams/teams.js";
import { CHC_BUFF, withBuffsRead } from "../solver/givenBuffs.js";
import { isPickRule } from "../solver/pickRule.js";

export const TEAMS_KEY = "gs.teams";
/** The teams not saved yet, in the session (`useTeamDrafts`). */
export const TEAM_DRAFTS_KEY = "gs.teams.drafts";
const KEY = TEAMS_KEY;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isNumberList = (v: unknown): v is number[] => Array.isArray(v) && v.every((n) => typeof n === "number");

/** The mark of a ranked player's hero: absent or malformed, none. */
function readRanked(v: unknown): Omit<RankedModel, "stars"> | null {
  return isRecord(v) && [v.spd, v.critRate, v.eff].every((n) => typeof n === "number") ? { spd: v.spd as number, critRate: v.critRate as number, eff: v.eff as number } : null;
}

function readBuild(b: unknown): TeamBuild | null {
  if (!isRecord(b)) return null;
  if (!Array.isArray(b.pieceUids) || !b.pieceUids.every((u) => typeof u === "string")) return null;
  if (b.mode !== "score" && b.mode !== "cp") return null;
  if (b.cp !== null && typeof b.cp !== "number") return null;
  if (typeof b.at !== "number") return null;
  const gems = b.gemAllocation;
  const gemAllocation = isRecord(gems) && isNumberList(gems.talisman) && isNumberList(gems.ee)
    ? { talisman: [...gems.talisman], ee: [...gems.ee] }
    : undefined;
  // The Chaos reactor / module came later: absent or malformed, none.
  const chaosUids = Array.isArray(b.chaosUids) && b.chaosUids.every((u) => typeof u === "string") ? [...b.chaosUids] : undefined;
  // The empty slots came later too: absent or malformed, none. An imported
  // outfit empties nothing, though the first ones kept (24/12) said so.
  const emptySlots = b.worn !== true && Array.isArray(b.emptySlots) && b.emptySlots.length > 0 && b.emptySlots.every((u) => typeof u === "string") ? [...b.emptySlots] : undefined;
  const reached = readRanked(b.ranked);
  const gaveUp: unknown[] = isRecord(b.ranked) && Array.isArray(b.ranked.loosened) ? b.ranked.loosened : [];
  return { pieceUids: [...b.pieceUids], ...(chaosUids ? { chaosUids } : {}), ...(emptySlots ? { emptySlots } : {}), ...(b.noGems === true ? { noGems: true as const } : {}), ...(gemAllocation ? { gemAllocation } : {}), mode: b.mode, cp: b.cp, at: b.at, ...(b.fromLineup === true ? { fromLineup: true as const } : {}), ...(b.worn === true ? { worn: true as const } : {}), ...(reached ? { ranked: { ...reached, loosened: LOOSENED.filter((x) => gaveUp.includes(x)) } } : {}) };
}

/** A member as stored. The CHC once typed for them (`teamCritRate`) reads as
 *  their CHC buff, at the value typed; `supporter`: it counted for nothing. */
function readMember(m: unknown, supporter: boolean): TeamMember | null {
  if (!isRecord(m) || typeof m.heroUid !== "string") return null;
  const f = m.filters;
  if (!isRecord(f) || !isRecord(f.options)) return null;
  const filters = deserializeFilters(f as unknown as SerializedFilters);
  const typed = !supporter && !filters.buffs?.[CHC_BUFF] && typeof m.teamCritRate === "number" ? { [CHC_BUFF]: m.teamCritRate } : null;
  const goals = readRanked(m.ranked);
  return {
    heroUid: m.heroUid, filters: cloneFilters(typed ? withBuffsRead({ ...filters, buffs: { ...filters.buffs, ...typed } }) : filters), build: readBuild(m.build),
    ...(isPickRule(m.rule) ? { rule: m.rule } : {}),
    ...(typeof m.slot === "number" && Number.isInteger(m.slot) && m.slot >= 0 && m.slot < TEAM_MAX_MEMBERS ? { slot: m.slot } : {}),
    ...(typeof m.order === "number" && Number.isInteger(m.order) && m.order >= 0 ? { order: m.order } : {}),
    ...(goals ? { ranked: { ...goals, stars: Number((m.ranked as Record<string, unknown>).stars) || 0 } } : {}),
  };
}

/** The stored team as it loads, or null when the loader skips it. */
function readTeam(e: unknown): Team | null {
  if (!isRecord(e)) return null;
  if (typeof e.id !== "string" || typeof e.name !== "string" || validTeamName(e.name) !== e.name) return null;
  if (typeof e.createdAt !== "number" || !Array.isArray(e.members)) return null;
  const members: TeamMember[] = [];
  for (const raw of e.members) {
    const m = readMember(raw, e.plan === "supporters");
    if (!m || members.length >= TEAM_MAX_MEMBERS || members.some((x) => x.heroUid === m.heroUid)) continue;
    members.push(m);
  }
  // The place came later (modes, 16/12): absent or malformed, Unsorted.
  const p = e.place;
  const place = isRecord(p) && typeof p.mode === "string" && (p.boss === undefined || typeof p.boss === "string")
    ? { mode: p.mode, ...(typeof p.boss === "string" ? { boss: p.boss } : {}) }
    : undefined;
  const missing = (Array.isArray(e.missing) ? e.missing : []).filter((x): x is { slot: number; charId: number } => isRecord(x) && typeof x.slot === "number" && typeof x.charId === "number")
    .map(({ slot, charId }) => ({ slot, charId }));
  // So did the mark of a Rift team played: absent or malformed, none.
  const q = e.played;
  const played = isRecord(q) && typeof q.at === "number" && typeof q.boss === "string" && Array.isArray(q.heroes) && q.heroes.every((u) => typeof u === "string")
    ? { at: q.at, boss: q.boss, heroes: [...q.heroes] as string[], ...(q.won === true ? { won: true as const } : {}) }
    : undefined;
  return { id: e.id, name: e.name, members, createdAt: e.createdAt, ...(place ? { place } : {}), ...(PLAN_PARTS.some((x) => x === e.plan) ? { plan: e.plan as PlanPart } : {}), ...(played ? { played } : {}), ...(missing.length > 0 ? { missing } : {}) };
}

/** Whether `loadTeams` would load this stored team — `applyBackup` merges and
 *  counts only those. */
export function isReadableTeam(entry: unknown): boolean {
  return readTeam(entry) !== null;
}

/** The boss whose World Boss plan a stored team is part of, null for any other
 *  team: an import takes a plan whole or not at all (GS-5). */
export function planBossOf(entry: unknown): string | null {
  const t = readTeam(entry);
  return t?.plan ? t.place?.boss ?? null : null;
}

/** A stored list of teams (`gs.teams`, `gs.teams.drafts`); throws on a text
 *  that isn't JSON. */
export function parseTeams(raw: string): Team[] {
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) return [];
  const ids = new Set<string>();
  return parsed.flatMap((e) => {
    const t = readTeam(e);
    if (!t || ids.has(t.id)) return [];
    ids.add(t.id);
    return [t];
  });
}

export const serializeTeams = (teams: readonly Team[]): string =>
  JSON.stringify(teams.map((t) => ({ ...t, members: t.members.map((m) => ({ ...m, filters: serializeFilters(m.filters) })) })));

export function loadTeams(): Team[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? parseTeams(raw) : [];
  } catch {
    // Poisoned storage — start fresh rather than crash the tab on mount.
    return [];
  }
}

export function persistTeams(teams: readonly Team[]): void {
  saveLocal(KEY, serializeTeams(teams));
}
