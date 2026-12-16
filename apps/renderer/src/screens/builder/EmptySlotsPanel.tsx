/**
 * "Empty slots" popover — the slots the hero must leave empty in every build
 * (`options.emptySlots`, sevih 16/12): for a hero meant to fall early in a
 * fight, whose gear is better spent on the survivors. The sets count on the
 * remaining pieces; Equip and the Worklist take off what the hero wears there.
 */
import type { Dispatch } from "react";
import { SlotIcon } from "../../design/EquipmentIcon.js";
import { GearGrid } from "../../design/GearGrid.js";
import { HERO_GRID, SLOT_BY, toEngineSlot } from "../../design/tokens.js";
import { cx } from "../../design/cx.js";
import type { SolverAction } from "../../lib/solver/builderFilters.js";
import { Panel } from "./Panel.js";

/** The ten slots, laid out like the game's equipment screen (`HERO_GRID`). */
export const EMPTY_SLOT_CHOICES = HERO_GRID.map((d) => ({ id: toEngineSlot(d), label: SLOT_BY[d]!.label, design: d }));

export function EmptySlotsPanel({ emptySlots, dispatch }: {
  emptySlots: readonly string[] | undefined;
  dispatch: Dispatch<SolverAction>;
}) {
  const on = new Set(emptySlots ?? []);
  return (
    <Panel
      title="Empty slots"
      width="w-80"
      hint="Slots this hero leaves empty in every build — say a hero meant to fall early, whose gear does more on the others. Sets count on the remaining pieces. Apply to snapshot and the Worklist take off what the hero wears there. Laid out like the game's equipment screen."
      hintWidth={300}
      action={on.size > 0 ? (
        <button type="button" onClick={() => dispatch({ type: "clearEmptySlots" })} className="text-[10px] text-white/55 hover:text-white/80 hover:underline">
          clear
        </button>
      ) : undefined}
    >
      <GearGrid
        gap="gap-1"
        label="Slots left empty"
        cell={(d) => {
          const id = toEngineSlot(d);
          const checked = on.has(id);
          const label = SLOT_BY[d]!.label;
          return (
            <label
              title={checked ? `${label}: left empty — click to fill it again` : `${label}: click to leave it empty`}
              className={cx(
                "flex w-14 cursor-pointer flex-col items-center gap-0.5 rounded-md border px-0.5 py-1 text-[10px] focus-within:ring-1 focus-within:ring-cyan-300/70",
                checked ? "border-rose-400/55 bg-rose-500/12 text-rose-100" : "border-white/10 bg-white/3 text-white/80 hover:bg-white/8",
              )}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => dispatch({ type: "toggleEmptySlot", slot: id })}
                aria-label={label}
                className="sr-only"
              />
              <SlotIcon slot={d} size={20} />
              <span className={cx("max-w-full truncate", checked && "line-through")}>{label}</span>
            </label>
          );
        }}
      />
    </Panel>
  );
}
