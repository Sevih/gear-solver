/**
 * Teams › World Boss › « Ranked team »: the players offered (sevih, 23/12).
 * The ten first of the ranking, the ones the user hid left out and the next
 * ones in their place; under them, the teams opened further down, then the
 * lines marked unusual (`rankedUnusual.ts`), out of the ten too. Nobody is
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
  /** Why the line is marked; null when it isn't. */
  unusual: string | null;
}

export interface RankedRows {
  top: RankedRow[];
  /** Opened in the game, not in `top`. */
  opened: RankedRow[];
  /** Marked: the ones a place in the ten would show, and the teams opened. */
  unusual: RankedRow[];
  hidden: RankedRow[];
}

/** `teams`: those of this league and season, one per player. */
export function rankedRows(entries: readonly RankedEntry[], teams: readonly RankedTeam[], hidden: ReadonlySet<string>, marks: ReadonlyMap<string, string> = new Map()): RankedRows {
  const teamOf = new Map(teams.map((t) => [t.player, t]));
  const rows: RankedRow[] = entries.map((e) => ({ ...e, team: teamOf.get(e.player) ?? null, unusual: marks.get(e.player) ?? null }));
  const listed = new Set(entries.map((e) => e.player));
  for (const t of teams) if (!listed.has(t.player)) rows.push({ player: t.player, rank: null, damage: t.damage, favorite: 0, team: t, unusual: marks.get(t.player) ?? null });
  const shown = rows.filter((r) => !hidden.has(r.player));
  const top = shown.filter((r) => r.rank != null && !r.unusual).slice(0, RANKED_SHOWN);
  const last = top.length < RANKED_SHOWN ? Infinity : top.at(-1)!.rank!;
  return {
    top,
    opened: shown.filter((r) => r.team && !r.unusual && !top.includes(r)),
    unusual: shown.filter((r) => r.unusual && (r.team || (r.rank != null && r.rank < last))),
    hidden: rows.filter((r) => hidden.has(r.player)),
  };
}
