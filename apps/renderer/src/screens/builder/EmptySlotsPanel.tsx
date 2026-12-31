/**
 * "Empty slots" popover — the slots the hero must leave empty in every build
 * (`options.emptySlots`, sevih 16/12): for a hero meant to fall early in a
 * fight, whose gear is better spent on the survivors. The sets count on the
 * remaining pieces; Equip and the Worklist take off what the hero wears there.
 * « Gems » (`options.noGems`, sevih 23/12): the build counts no gem at all.
 */
import type { Dispatch } from "react";
import { SlotIcon } from "../../design/EquipmentIcon.js";
import { GearGrid } from "../../design/GearGrid.js";
import { SLOT_BY, toEngineSlot } from "../../design/tokens.js";
import { cx } from "../../design/cx.js";
import type { SolverAction } from "../../lib/solver/builderFilters.js";
import { Panel } from "./Panel.js";

export function EmptySlotsPanel({ emptySlots, noGems = false, dispatch }: {
  emptySlots: readonly string[] | undefined;
  noGems?: boolean;
  dispatch: Dispatch<SolverAction>;
}) {
  const on = new Set(emptySlots ?? []);
  return (
    <Panel
      title="Empty slots"
      width="w-[400px]"
      hint="Slots this hero leaves empty in every build — say a hero meant to fall early, whose gear does more on the others. Sets count on the remaining pieces. Apply to snapshot and the Worklist take off what the hero wears there. Laid out like the game's equipment screen."
      hintWidth={300}
      action={on.size > 0 || noGems ? (
        <button type="button" onClick={() => dispatch({ type: "clearEmptySlots" })} className="text-[12px] text-white/65 hover:text-white/80 hover:underline">
          Clear
        </button>
      ) : undefined}
    >
      <GearGrid
        gap="gap-1"
        label="Slots left empty"
        cell={(d) => {
          const id = toEngineSlot(d);
          const checked = on.has(id);
          const label = d === "exclusive" ? "EE" : SLOT_BY[d]!.label;
          return (
            <label
              title={checked ? `${label}: left empty — click to fill it again` : `${label}: click to leave it empty`}
              className={cx(
                "flex w-[72px] cursor-pointer flex-col items-center gap-0.5 rounded-md border px-0.5 py-1 text-[12px] focus-within:ring-1 focus-within:ring-cyan-300/70",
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
      <label
        className={cx(
          "mt-1.5 flex cursor-pointer items-start gap-2 rounded-md border px-2 py-1.5 text-[12px] focus-within:ring-1 focus-within:ring-cyan-300/70",
          noGems ? "border-rose-400/55 bg-rose-500/12 text-rose-100" : "border-white/10 bg-white/3 text-white/80 hover:bg-white/8",
        )}
      >
        <input type="checkbox" checked={noGems} onChange={() => dispatch({ type: "toggleGems" })} aria-label="Gems" className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-rose-400" />
        <span className="flex flex-col">
          <span className={cx("font-medium", noGems && "line-through")}>Gems</span>
          <span className="text-[12px] text-white/65">
            {noGems ? "No gem is counted: stats, Score and CP are the gear's alone. Talisman and EE stay." : "Tick to solve without any gem. Talisman and EE stay."}
          </span>
        </span>
      </label>
    </Panel>
  );
}
