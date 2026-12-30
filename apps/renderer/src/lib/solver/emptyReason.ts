/**
 * Why a solve came back without a build — what the Optimizer's empty results
 * table says (`screens/builder/ResultsTable.tsx`), and what a team member's
 * line says after "Build team" (`lib/teams/teamSolver.ts`).
 *
 * Pure.
 */
import { SLOT_BY } from "../../design/tokens.js";
import type { PoolSizes, SetPlan, SolveEmptyCause } from "./types.js";

const ARMOR = ["helmet", "armor", "gloves", "boots"] as const;

/** The armor slots left empty (`options.emptySlots`) leave too few slots for
 *  every set plan required (R-134): « Helmet left empty: 3 armor slots left,
 *  the sets required need 4 pieces ». Null when a plan still fits, or no
 *  armor slot is left empty. */
export function emptySlotsSetsReason(emptySlots: readonly string[] | undefined, setPlans: readonly SetPlan[]): string | null {
  const empty = ARMOR.filter((s) => emptySlots?.includes(s));
  const plans = setPlans.filter((p) => p.length > 0);
  if (empty.length === 0 || plans.length === 0) return null;
  const left = ARMOR.length - empty.length;
  const need = plans.map((p) => p.reduce((n, c) => n + c.count, 0));
  if (need.some((n) => n <= left)) return null;
  const names = empty.map((s) => SLOT_BY[s]?.label ?? s).join(", ");
  return `${names} left empty: ${left} armor slot${left === 1 ? "" : "s"} left, the sets required need ${Math.min(...need)} pieces`;
}

/** The slots whose pool the filters emptied — "Weapon: 0 pieces after filters
 *  (3 dropped: main stat excluded)" — joined by " · "; null when none is. The
 *  EE slot is skipped: a hero without one reports `exclusive: 0` and solves
 *  without it. */
export function deadSlotsReason(ps: PoolSizes | null | undefined): string | null {
  if (!ps) return null;
  const dead = Object.keys(ps).filter((s) => s !== "exclusive" && (ps[s]?.hit ?? 0) === 0);
  if (dead.length === 0) return null;
  return dead.map((s) => {
    const excluded = ps[s]?.mainExcluded ?? 0;
    const passive = ps[s]?.passiveExcluded ?? 0;
    const otherMain = ps[s]?.otherMain ?? 0;
    const causes = [
      ...(otherMain > 0 ? [`${otherMain} fit${otherMain === 1 ? "s" : ""} but for the main stat picked`] : []),
      ...(excluded > 0 ? [`${excluded} dropped: main stat excluded`] : []),
      ...(passive > 0 ? [`${passive} dropped: +15 passive filter`] : []),
    ];
    const cause = causes.length > 0 ? ` (${causes.join(", ")})` : "";
    return `${SLOT_BY[s]?.label ?? s}: 0 pieces after filters${cause}`;
  }).join(" · ");
}

/** One line for a completed solve without a build: an emptied slot first,
 *  then sets out of reach of the slots left empty (`emptySlotsSetsReason`),
 *  then the broken-sets rule, else the stat / rating bands, with the maximums
 *  the team passives count in (`passivesOverMax`). */
export function emptySolveReason(ps: PoolSizes | null | undefined, cause: SolveEmptyCause | null, setsReason: string | null = null, passivesReason: string | null = null): string {
  const dead = deadSlotsReason(ps);
  if (dead) return `A slot has no pieces left after filtering — ${dead}`;
  if (setsReason) return `The sets required can't fit — ${setsReason}`;
  if (cause === "brokenSets") return "No armor combination completes its sets with “Allow broken sets” off";
  return `No build passes the filters${passivesReason ? ` — the team passives count in these maximums: ${passivesReason}` : ""}`;
}
