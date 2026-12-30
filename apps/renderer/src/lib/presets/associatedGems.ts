/**
 * The EE gems of a preset's associated heroes when « Re-optimize presets »
 * applies an outfit: what the preset asks first (`presetNeeds.ts`), the hero's
 * score after (`bestEeGemsFor`). Kept with the preset (`presetGems.ts`).
 */
import type { GearPiece } from "@gear-solver/core";
import type { SolverFilters } from "../solver/builderFilters.js";
import { bestEeGemsFor } from "./eeGems.js";
import { eeOf, evaluatePresetFor, type PresetEvalContext } from "./evaluate.js";
import { gemsLeftTo, type HeldGems } from "./presetGemHolds.js";
import { missedNeeds, needsOfHero, presetNeeds, type MissedNeed } from "./presetNeeds.js";

/** The gems an applied preset keeps on an associated hero's EE. */
export interface AssociatedGems {
  heroUid: string;
  /** Their EE. */
  uid: string;
  gems: number[];
  /** Sockets that change from what the EE holds for the preset today. */
  swaps: number;
  /** What the preset asks that they still don't reach. */
  missed: MissedNeed[];
}

/** The EE gems of preset `num`'s associated heroes once `outfit` is applied, in
 *  their order: the reference serves itself first, then each the next. A hero
 *  whose gems stay as socketed, none kept, has no entry. */
export function associatedEeGems({ num, referenceUid, associatedUids, outfit, own, above, holds, filters, ctx }: {
  num: number;
  referenceUid: string;
  associatedUids: readonly string[];
  /** The outfit's pieces, EE aside. */
  outfit: readonly GearPiece[];
  /** What the preset holds on its Talisman and its reference's EE with it. */
  own: readonly HeldGems[];
  /** What it leaves to the other presets (`heldGemsAgainst`). */
  above: readonly HeldGems[];
  /** What every preset holds today. */
  holds: readonly HeldGems[];
  filters?: Pick<SolverFilters, "statFilters"> | null;
  ctx: PresetEvalContext;
}): AssociatedGems[] {
  const gemsOn = (uid: string | undefined) => own.find((h) => h.uid === uid)?.gems;
  const talisman = gemsOn(outfit.find((g) => g.slot === "ooparts")?.uid);
  const ee = gemsOn(eeOf(referenceUid, ctx)?.uid);
  const needs = presetNeeds(referenceUid, outfit, ctx, { ...(talisman ? { talisman } : {}), ...(ee ? { ee } : {}) }, filters);
  const today = holds.filter((h) => h.preset === num && h.associated);
  const done: HeldGems[] = [];
  const out: AssociatedGems[] = [];
  for (const heroUid of new Set(associatedUids)) {
    const piece = heroUid === referenceUid ? null : eeOf(heroUid, ctx);
    const hero = ctx.heroes.get(heroUid);
    // An EE a preset above holds keeps its gems.
    if (!piece || !hero || [...above, ...own, ...done].some((h) => h.uid === piece.uid)) continue;
    const held = today.find((h) => h.uid === piece.uid);
    const before = held?.gems ?? piece.gemSlots ?? [];
    const taken = [...above, ...own, ...done];
    const left = gemsLeftTo(num, { ee: piece }, holds, taken, ctx.inventory)?.ee ?? [...(piece.gemSlots ?? [])];
    const later = today.filter((h) => h.uid !== piece.uid && !done.some((d) => d.uid === h.uid));
    const best = bestEeGemsFor(heroUid, outfit, ctx, num, {
      referenceUid, needs, socketed: left, held: { above, own: [...own, ...done, ...later] }, ...(talisman ? { talisman } : {}),
    });
    const gems = best?.ee ?? left;
    done.push({ preset: num, uid: piece.uid, gems, associated: true });
    if (!best && !held?.plan) continue;
    out.push({
      heroUid, uid: piece.uid, gems,
      swaps: gems.filter((id, i) => id !== 0 && id !== (before[i] ?? 0)).length,
      missed: missedNeeds(needsOfHero(needs, hero), evaluatePresetFor(heroUid, outfit, ctx, { ...(talisman ? { talisman } : {}), ee: gems })),
    });
  }
  return out;
}
