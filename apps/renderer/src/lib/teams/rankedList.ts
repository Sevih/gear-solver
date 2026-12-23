/**
 * Teams › World Boss › « Ranked team »: the players offered (sevih, 23/12).
 * The ten first of the ranking, the ones the user hid left out and the next
 * ones in their place; under them, the teams opened further down. Nobody is
 * named: a player is the code the capture plugin gives them.
 */
import type { RankedEntry, RankedTeam } from "@gear-solver/core";

export const RANKED_SHOWN = 10;

export interface RankedRow {
  player: string;
  /** Null when the ranking shown doesn't hold them. */
  rank: number | null;
  damage: number;
  favorite: number;
  /** Their team, once opened in the game. */
  team: RankedTeam | null;
}

export interface RankedRows {
  top: RankedRow[];
  /** Opened in the game, not in `top`. */
  opened: RankedRow[];
  hidden: RankedRow[];
}

/** `teams`: those of this league and season, one per player. */
export function rankedRows(entries: readonly RankedEntry[], teams: readonly RankedTeam[], hidden: ReadonlySet<string>): RankedRows {
  const teamOf = new Map(teams.map((t) => [t.player, t]));
  const rows: RankedRow[] = entries.map((e) => ({ ...e, team: teamOf.get(e.player) ?? null }));
  const listed = new Set(entries.map((e) => e.player));
  for (const t of teams) if (!listed.has(t.player)) rows.push({ player: t.player, rank: null, damage: t.damage, favorite: 0, team: t });
  const shown = rows.filter((r) => !hidden.has(r.player));
  const top = shown.filter((r) => r.rank != null).slice(0, RANKED_SHOWN);
  return { top, opened: shown.filter((r) => r.team && !top.includes(r)), hidden: rows.filter((r) => hidden.has(r.player)) };
}
