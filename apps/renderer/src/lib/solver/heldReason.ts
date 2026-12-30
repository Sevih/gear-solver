/**
 * When the presets ranked above leave a solve without a build: which of the
 * pieces asked for they hold (R-601). Said only when they are the cause — the
 * slot, or the sets required, would have had their pieces without them.
 *
 * Pure.
 */
import type { GearPiece } from "@gear-solver/core";
import { gameRulesOf } from "@gear-solver/core";
import { SLOT_BY } from "../../design/tokens.js";
import { setPlanLabel } from "../presets/optimize.js";
import { openPoolOf, poolAdmission, type AdmissionRequest } from "./poolAdmission.js";
import type { SetPlan } from "./types.js";

const ARMOR = ["helmet", "armor", "gloves", "boots"] as const;
const SLOTS = ["weapon", ...ARMOR, "accessory", "ooparts"] as const;
const labelOf = (slot: string): string => SLOT_BY[slot === "ooparts" ? "talisman" : slot]?.label ?? slot;

/** Whether the armor slots can hold every set of `plan` (`has`: a piece of the
 *  set in the slot). */
function fits(plan: SetPlan, has: (setId: string, slot: string) => boolean): boolean {
  const need = plan.flatMap((c) => Array.from({ length: c.count }, () => c.setId));
  const place = (i: number, left: readonly string[]): boolean => i === need.length
    || left.some((s) => has(need[i]!, s) && place(i + 1, left.filter((x) => x !== s)));
  return place(0, ARMOR);
}

/** « A held by X, B held by Y », three at most. */
function listed(parts: readonly string[]): string {
  const all = [...new Set(parts)];
  return all.length > 3 ? `${all.slice(0, 3).join(", ")} and ${all.length - 3} more` : all.join(", ");
}

/** What the presets hold of the pieces `req` asks for, null when the solve had
 *  no better chance without them. `req`: without the pieces held; `heldBy`:
 *  their uids → the preset's name. */
export function heldReason(req: AdmissionRequest, heroClass: string | null, heldBy: ReadonlyMap<string, string>): string | null {
  if (heldBy.size === 0) return null;
  const { allow } = poolAdmission(req, heroClass, gameRulesOf(req.game));
  const by = (g: GearPiece) => `held by ${heldBy.get(g.uid)!}`;
  const pools = SLOTS.map((slot) => {
    const { pool, locked } = openPoolOf(req, allow, req.inventory.gear, slot);
    return { slot, locked, free: locked ? pool : pool.filter((g) => !heldBy.has(g.uid)), held: locked ? [] : pool.filter((g) => heldBy.has(g.uid)) };
  });
  const emptied = pools.filter((p) => !p.locked && p.free.length === 0);
  if (emptied.length > 0) {
    // A slot with nothing for it anywhere is a cause of its own.
    return emptied.every((p) => p.held.length > 0)
      ? emptied.map((p) => `${labelOf(p.slot)}: ${listed(p.held.map((g) => `${g.name} ${by(g)}`))}`).join(" · ") : null;
  }
  const plans = req.filters.setPlans.filter((p) => p.length > 0);
  const inSlot = (slot: string) => pools.find((p) => p.slot === slot)!;
  const free = (setId: string, slot: string) => inSlot(slot).free.some((g) => g.armorSetId === setId);
  if (plans.length === 0 || plans.some((p) => fits(p, free))) return null;
  const heldIn = (setId: string, slot: string) => inSlot(slot).held.filter((g) => g.armorSetId === setId);
  const plan = plans.find((p) => fits(p, (setId, slot) => free(setId, slot) || heldIn(setId, slot).length > 0));
  if (!plan) return null;
  const missing = ARMOR.flatMap((slot) => plan.flatMap((c) => (free(c.setId, slot) ? [] : heldIn(c.setId, slot).map((g) => `${labelOf(slot)} ${by(g)}`))));
  return `${setPlanLabel(plan, req.game.sets)}: ${listed(missing)}`;
}
