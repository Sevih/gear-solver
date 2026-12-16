/**
 * A hero's ten pieces laid out like the game's equipment screen. `wide`
 * (default): 5 × 2 (`HERO_GRID`, sevih 16/12 14:30) — Weapon, EE, Reactor,
 * Helmet, Armor / Accessory, Talisman, Module, Gloves, Boots. `narrow`: the
 * game's narrow layout (`HERO_GRID_NARROW`, sevih 16/12 14:41) — Weapon,
 * Helmet, Armor / Accessory, Gloves, Boots / EE, Reactor / Talisman, Module,
 * the last two rows centered (a six-column grid, each cell two wide). The
 * caller draws each cell.
 */
import { Fragment, type ReactNode } from "react";
import { cx } from "./cx.js";
import { HERO_GRID, HERO_GRID_COLUMNS, HERO_GRID_NARROW, type SlotId } from "./tokens.js";

/** Narrow layout: the first cell of each two-cell row starts at column 2. */
const NARROW_ROW_START = new Set<SlotId>(["exclusive", "talisman"]);

export function GearGrid({ cell, gap = "gap-1.5", className, label, layout = "wide" }: {
  /** The content of a slot's cell. */
  cell: (slot: SlotId) => ReactNode;
  /** Tailwind gap class. */
  gap?: string;
  className?: string;
  /** Accessible name of the grid, when it needs one. */
  label?: string;
  layout?: "wide" | "narrow";
}) {
  if (layout === "narrow") {
    return (
      <div role={label ? "group" : undefined} aria-label={label} data-gear-grid="narrow" className={cx("grid w-max grid-cols-6", gap, className)}>
        {HERO_GRID_NARROW.map((slot) => (
          <div key={slot} className={cx("col-span-2 justify-self-center", NARROW_ROW_START.has(slot) && "col-start-2")}>{cell(slot)}</div>
        ))}
      </div>
    );
  }
  return (
    <div
      role={label ? "group" : undefined}
      aria-label={label}
      data-gear-grid=""
      className={cx("grid w-max", gap, className)}
      style={{ gridTemplateColumns: `repeat(${HERO_GRID_COLUMNS}, minmax(0, 1fr))` }}
    >
      {HERO_GRID.map((slot) => <Fragment key={slot}>{cell(slot)}</Fragment>)}
    </div>
  );
}
