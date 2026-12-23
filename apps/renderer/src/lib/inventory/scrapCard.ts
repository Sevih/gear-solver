/**
 * Model of the Inventory's Scrap value card: which pieces it prices (the
 * player's selection, else the filtered view; `scrapScope`, the only source of
 * the card's pieces), the material rows it shows,
 * and the pure updates of the selection. The selection is a `Set` of piece
 * ids owned by the screen and kept for the session (`gs.inv.selection`);
 * every update returns a new `Set` (or the same one when nothing changed) so
 * React sees the change.
 */
import type { ItemsTable } from "@gear-solver/core";
import type { ScrapValue } from "./scrapValue.js";

export interface ScrapScope<T> {
  pieces: T[];
  /** "2 selected" or "37 shown". */
  label: string;
  /** Selected pieces among `pieces`: 0 when the view is priced. */
  selected: number;
  /** Those of them the slot buttons hide (Scrap). */
  hidden: number;
  /** Selected pieces left out of `pieces`: not offered any more, or on another
   *  tab (Scrap). */
  notOffered: number;
}

/** The selection when it isn't empty, else the filtered view. On Pieces, every
 *  selected piece, shown or not (`byId`: the full inventory). On Scrap, `byId`
 *  holds what the rules offer on the open tab (`offeredOn`): a piece ticked
 *  then equipped, locked or put in a preset isn't priced any more, nor is one
 *  of another tab. A selection with none left prices nothing: it never falls
 *  back to the view. */
export function scrapScope<T extends { id: string }>(
  selection: ReadonlySet<string>,
  filtered: readonly T[],
  byId: ReadonlyMap<string, T>,
): ScrapScope<T> {
  if (selection.size === 0) return { pieces: [...filtered], label: `${filtered.length} shown`, selected: 0, hidden: 0, notOffered: 0 };
  const pieces: T[] = [];
  for (const id of selection) {
    const p = byId.get(id);
    if (p) pieces.push(p);
  }
  const shown = new Set(filtered.map((p) => p.id));
  return {
    pieces, label: `${pieces.length} selected`, selected: pieces.length,
    hidden: pieces.reduce((n, p) => n + Number(!shown.has(p.id)), 0), notOffered: selection.size - pieces.length,
  };
}

export interface MaterialRow {
  id: string;
  name: string;
  /** Icon asset name (`/img/items/<icon>.webp`), null when unknown. */
  icon: string | null;
  min: number;
  max: number;
}

/** Dissolve materials with their name and icon from `items`; an id the
 *  table doesn't know keeps the name `scrapValue` gave it (`item <id>`). */
export function materialRows(v: ScrapValue, items: ItemsTable | null | undefined): MaterialRow[] {
  return v.dissolve.items.map((m) => {
    const def = items?.[m.id];
    return { id: m.id, name: def?.name || m.name, icon: def?.icon || null, min: m.min, max: m.max };
  });
}

export function toggleSelection(selection: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selection);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
}

/** Adds every id; the same `Set` back when all were already in. */
export function addAll(selection: Set<string>, ids: Iterable<string>): Set<string> {
  let next: Set<string> | null = null;
  for (const id of ids) {
    if (selection.has(id) || next?.has(id)) continue;
    next ??= new Set(selection);
    next.add(id);
  }
  return next ?? selection;
}

/** Drops the ids no longer in the inventory; the same `Set` back when none. */
export function pruneSelection(selection: Set<string>, alive: { has(id: string): boolean }): Set<string> {
  let next: Set<string> | null = null;
  for (const id of selection) {
    if (alive.has(id)) continue;
    next ??= new Set(selection);
    next.delete(id);
  }
  return next ?? selection;
}

/** The piece shown in the detail panel, null once it left the inventory. */
export function pruneShown(id: string | null, alive: { has(id: string): boolean }): string | null {
  return id != null && !alive.has(id) ? null : id;
}
