/**
 * What a preset asks of its associated heroes (sevih, 30/12): the stat minimums
 * of its filters, and the CHC its reference hero reaches with the outfit.
 *
 * Only the stat minimums: a rating's (EHP, DMG…) is the reference's own figure.
 * No CHC asked of a hero who never crits, nor from a reference who doesn't.
 */
import type { GearPiece } from "@gear-solver/core";
import type { SolverFilters } from "../solver/builderFilters.js";
import { evaluatePresetFor, type GemAllocationPick, type HeroBase, type PresetEval, type PresetEvalContext } from "./evaluate.js";

/** A stat the preset asks for (`FinalStats` key). */
export interface StatNeed { key: string; min: number }
/** One a hero doesn't reach, with what they have. */
export interface MissedNeed extends StatNeed { value: number }

export const CHC = "critRate";
const statOf = (e: PresetEval, key: string): number | null => (e.finalStats as unknown as Record<string, number | undefined>)[key] ?? null;

/** What the preset asks of its associated heroes. `gems`: those the reference
 *  is read with; `filters`: the preset's. */
export function presetNeeds(
  referenceUid: string | null | undefined, outfit: readonly GearPiece[], ctx: PresetEvalContext, gems?: GemAllocationPick | null, filters?: Pick<SolverFilters, "statFilters"> | null,
): StatNeed[] {
  const mins = new Map(Object.entries(filters?.statFilters ?? {}).flatMap(([key, b]) => (b?.min != null ? [[key, b.min] as const] : [])));
  const reference = referenceUid ? ctx.heroes.get(referenceUid) : undefined;
  const chc = reference && !reference.noCrit ? evaluatePresetFor(reference.uid, outfit, ctx, gems)?.finalStats.critRate ?? 0 : 0;
  const asked = Math.min(100, Math.max(chc, mins.get(CHC) ?? 0));
  if (asked > 0) mins.set(CHC, asked);
  return [...mins].map(([key, min]) => ({ key, min }));
}

/** The needs `hero` is asked: all but the CHC of one who never crits. */
export const needsOfHero = (needs: readonly StatNeed[], hero: Pick<HeroBase, "noCrit">): StatNeed[] => needs.filter((n) => !(hero.noCrit && n.key === CHC));

/** The needs the outfit `e` doesn't reach. */
export function missedNeeds(needs: readonly StatNeed[], e: PresetEval | null): MissedNeed[] {
  return !e ? [] : needs.flatMap((n) => { const value = statOf(e, n.key); return value != null && value < n.min - 1e-6 ? [{ ...n, value }] : []; });
}

/** How `e` answers the needs: the CHC still short (neared even out of reach),
 *  then how many of the others are reached — one it can't reach is worth no gem. */
export function answered(needs: readonly StatNeed[], e: PresetEval | null): { chcShort: number; met: number } {
  const missed = missedNeeds(needs, e);
  const chc = missed.find((n) => n.key === CHC);
  return { chcShort: chc ? chc.min - chc.value : 0, met: needs.length - missed.length - (chc || !needs.some((n) => n.key === CHC) ? 0 : 1) };
}
