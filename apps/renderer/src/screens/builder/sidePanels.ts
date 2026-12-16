/**
 * The Optimizer's right column (sevih, 16/12 14:45): each panel folds onto its
 * title, and the whole column hides to give its width to the results. Both
 * kept across launches in one map (`gs.builder.side`): a panel's id → folded,
 * and `SIDE_COLUMN` → the column hidden.
 *
 * Pure module but the context: the Builder provides `SidePanelsContext`, a
 * `Panel` with a `foldId` reads it (outside it, a panel doesn't fold).
 */
import { createContext } from "react";

export const SIDE_PANELS_KEY = "gs.builder.side";

/** The map's entry for the whole column. */
export const SIDE_COLUMN = "column";

/** The panels of the column, top to bottom: their `foldId` and title. */
export const SIDE_PANELS = [
  { id: "stats", title: "Current → Projected" },
  { id: "effects", title: "Effects" },
  { id: "subTick", title: "Sub tick value" },
  { id: "dmg", title: "Damage / +1%" },
  { id: "library", title: "Library" },
  { id: "saved", title: "Saved builds" },
  { id: "filterSets", title: "Filter sets" },
] as const;

export type SideFolds = Readonly<Record<string, boolean>>;

/** `folds` with `id` flipped; a `false` entry is dropped, so the stored map
 *  lists only what is folded or hidden. */
export function toggleFold(folds: SideFolds, id: string): SideFolds {
  const next = { ...folds };
  if (folds[id]) delete next[id];
  else next[id] = true;
  return next;
}

/** True when every panel on screen is folded (`shown`: the panels mounted —
 *  Effects, Sub tick and Damage hide without a build or a hero, R-154). */
export function allFolded(folds: SideFolds, shown: ReadonlySet<string>): boolean {
  return shown.size > 0 && [...shown].every((id) => folds[id]);
}

/** Every panel folded (or none, with `fold` false); the column's state kept. */
export function foldAll(folds: SideFolds, fold: boolean): SideFolds {
  const next: Record<string, boolean> = folds[SIDE_COLUMN] ? { [SIDE_COLUMN]: true } : {};
  if (fold) for (const p of SIDE_PANELS) next[p.id] = true;
  return next;
}

export const SidePanelsContext = createContext<{
  folds: SideFolds;
  toggle: (id: string) => void;
  /** A panel on screen registers its id; the returned function unregisters it. */
  register?: (id: string) => () => void;
} | null>(null);
