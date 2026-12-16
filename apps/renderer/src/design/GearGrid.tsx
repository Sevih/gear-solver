/**
 * A hero's ten pieces laid out like the game's equipment screen, 5 × 2
 * (`HERO_GRID`, sevih 16/12 14:30): Weapon, EE, Reactor, Helmet, Armor /
 * Accessory, Talisman, Module, Gloves, Boots. The caller draws each cell.
 */
import { Fragment, type ReactNode } from "react";
import { cx } from "./cx.js";
import { HERO_GRID, HERO_GRID_COLUMNS, type SlotId } from "./tokens.js";

export function GearGrid({ cell, gap = "gap-1.5", className, label }: {
  /** The content of a slot's cell. */
  cell: (slot: SlotId) => ReactNode;
  /** Tailwind gap class. */
  gap?: string;
  className?: string;
  /** Accessible name of the grid, when it needs one. */
  label?: string;
}) {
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
