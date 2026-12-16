/**
 * "Empty slots" popover — the slots the hero must leave empty in every build
 * (`options.emptySlots`, sevih 16/12): for a hero meant to fall early in a
 * fight, whose gear is better spent on the survivors. The sets count on the
 * remaining pieces; Equip and the Worklist take off what the hero wears there.
 */
import type { Dispatch } from "react";
import { SlotIcon } from "../../design/EquipmentIcon.js";
import { SLOTS, toEngineSlot } from "../../design/tokens.js";
import { cx } from "../../design/cx.js";
import type { SolverAction } from "../../lib/solver/builderFilters.js";
import { Panel } from "./Panel.js";

/** The ten slots, in the game's equipment screen order. */
export const EMPTY_SLOT_CHOICES = SLOTS.map((s) => ({ id: toEngineSlot(s.id), label: s.label, design: s.id }));

export function EmptySlotsPanel({ emptySlots, dispatch }: {
  emptySlots: readonly string[] | undefined;
  dispatch: Dispatch<SolverAction>;
}) {
  const on = new Set(emptySlots ?? []);
  return (
    <Panel
      title="Empty slots"
      width="w-52"
      hint="Slots this hero leaves empty in every build — say a hero meant to fall early, whose gear does more on the others. Sets count on the remaining pieces. Equip build and the Worklist take off what the hero wears there."
      hintWidth={300}
      action={on.size > 0 ? (
        <button type="button" onClick={() => dispatch({ type: "clearEmptySlots" })} className="text-[10px] text-white/55 hover:text-white/80 hover:underline">
          clear
        </button>
      ) : undefined}
    >
      <div className="flex flex-col gap-0.5">
        {EMPTY_SLOT_CHOICES.map((s) => (
          <label key={s.id} className={cx("flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-[11.5px] hover:bg-white/5", on.has(s.id) ? "text-rose-200" : "text-white/80")}>
            <input
              type="checkbox"
              checked={on.has(s.id)}
              onChange={() => dispatch({ type: "toggleEmptySlot", slot: s.id })}
              className="h-3.5 w-3.5 accent-rose-400"
            />
            <SlotIcon slot={s.design} size={16} />
            {s.label}
          </label>
        ))}
      </div>
    </Panel>
  );
}
