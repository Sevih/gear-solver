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

const CHC = "critRate";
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

/** How far `e` is from the needs: the sum of what is short, each in proportion. */
export const shortOf = (needs: readonly StatNeed[], e: PresetEval | null): number =>
  missedNeeds(needs, e).reduce((sum, n) => sum + (n.min - n.value) / (Math.abs(n.min) || 1), 0);
