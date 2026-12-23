/**
 * The copies of a talisman or a Chaos module, compared by the game's ids, never
 * by their text, which the game may get wrong:
 * - a module: same effect (`UO_MODULE_*`), same class;
 * - a talisman: same effect (`setId`, which differs from a star tier to the
 *   next: a 5★ never counts among the 6★), same main stat.
 * The place of a piece among its copies is counted once on the whole inventory,
 * so no filter, search or tab changes which copies are extra; a new snapshot
 * counts again.
 */
import type { UiPiece } from "../../design/adapter.js";

/** Copies kept, unless set otherwise in the Filter window. */
export const MODULE_COPIES_KEPT = 5;
export const TALISMAN_COPIES_KEPT = 4;
export const MAX_COPIES_KEPT = 20;

/** In use (a preset, a team… included), or invested in: kept first and never extra. */
export function inUse(p: UiPiece): boolean {
  return p.status === "equipped" || p.locked || !!p.uses?.length || p.enhance > 0 || !!p.gemSlots?.some((s) => s.gem);
}

/** Null when an id is unknown: such a piece has no place, so is never extra. */
function copyKey(p: UiPiece): string | null {
  if (p.slot === "module") {
    return p.chaos?.effect && p.chaos.effectGrade !== undefined ? `m|${p.chaos.effect}|${p.classLimit ?? ""}` : null;
  }
  if (p.slot === "talisman") {
    return p.setId && p.main.length > 0 ? `t|${p.setId}|${p.main.map((m) => m.stat).sort().join("+")}` : null;
  }
  return null;
}

/** Uids are long decimal strings: by length, then by text. */
export function byUid(a: UiPiece, b: UiPiece): number {
  return a.id.length - b.id.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** `pieces` with `copy` on each free one: its place among its copies, 1 = first
 *  kept. Those taken come first (no `copy` themselves), then the Legendary ones
 *  (a module's effect can be rerolled, up to a better rank than an Epic's), then
 *  a module's best rank, then the uid. */
export function withCopies(pieces: UiPiece[]): UiPiece[] {
  const groups = new Map<string, UiPiece[]>();
  for (const p of pieces) {
    const key = copyKey(p);
    if (key === null) continue;
    const group = groups.get(key);
    if (group) group.push(p);
    else groups.set(key, [p]);
  }
  const copyOf = new Map<UiPiece, number>();
  for (const group of groups.values()) {
    group
      .sort((a, b) => Number(inUse(b)) - Number(inUse(a)) || Number(b.rarity === "legendary") - Number(a.rarity === "legendary")
        || (a.chaos?.effectGrade ?? 0) - (b.chaos?.effectGrade ?? 0) || byUid(a, b))
      .forEach((p, i) => { if (!inUse(p)) copyOf.set(p, i + 1); });
  }
  return pieces.map((p) => {
    const copy = copyOf.get(p);
    return copy === undefined ? p : { ...p, copy };
  });
}
