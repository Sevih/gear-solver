/**
 * Heroes that can't crit (`CharacterDef.noCrit`: a passive that zeroes their
 * crit for good — Rhona, K.Tamamo, G.Nella). Their damage already counts no
 * crit (`computeCheapRatings`); here their SCORE ignores crit too: the crit
 * chance and crit damage weights of a priority (the user's or the reco's) are
 * dropped, so the solve neither ranks builds by them nor aims crit gems at the
 * 100 % cap (`wantCritCap` reads the same priority). Their stat filters stay:
 * a CHC or CHD bound set by hand still applies.
 */
import { effectiveCharacter, type GameData, type Inventory } from "@gear-solver/core";
import { hasPriority, type Priority } from "../heroPriority/weights.js";

/** The priority keys a hero that can't crit gets nothing from. */
export const CRIT_PRIORITY_KEYS = ["critRate", "critDmg"] as const;

/** Whether hero `heroUid` can't crit; false without a hero or its data. */
export function heroCannotCrit(
  game: Pick<GameData, "characters"> | null | undefined,
  heroes: Inventory["characters"] | null | undefined,
  heroUid: string | null | undefined,
): boolean {
  const hero = heroUid ? heroes?.find((c) => c.uid === heroUid) : undefined;
  if (!hero || !game?.characters) return false;
  return effectiveCharacter(hero, game.characters).def?.noCrit === true;
}

/** `priority` as the score reads it: without its crit weights when the hero
 *  can't crit (the same object when there is nothing to drop). */
export function scorePriority<T extends Record<string, number>>(priority: T, noCrit: boolean): T {
  if (!noCrit || !CRIT_PRIORITY_KEYS.some((k) => priority[k])) return priority;
  const out = { ...priority };
  for (const k of CRIT_PRIORITY_KEYS) delete out[k];
  return out;
}

/** Whether `priority` weighs anything once the score reads it: a hero that
 *  can't crit with only CHC or CHD weighted has none, and SOLVE takes the
 *  reco's weights or goes by CP as for an empty priority (R-142). */
export function hasScorePriority(priority: Priority | null | undefined, noCrit: boolean): boolean {
  return priority != null && hasPriority(scorePriority(priority, noCrit));
}

/** The reco's weights as the score reads them, null when nothing is left. */
export function scoreRecoPriority(weights: Priority | null, noCrit: boolean): Priority | null {
  return weights && hasScorePriority(weights, noCrit) ? weights : null;
}

/** `filters` with `scorePriority` applied to their priority. */
export function withScorePriority<F extends { priority: Record<string, number> }>(filters: F, noCrit: boolean): F {
  const priority = scorePriority(filters.priority, noCrit);
  return priority === filters.priority ? filters : { ...filters, priority };
}
