/**
 * Builder icon chips — the armor-set chips of the Sets panel, their tooltip
 * and state badge.
 */
import { cx } from "../../design/cx.js";
import { GameText } from "../../design/GameText.js";
import { RichTooltip } from "../../design/RichTooltip.js";
import { ARMOR_SLOTS } from "../../lib/solver/setPlans.js";
import type { ArmorSetEntry } from "./catalogs.js";

/* ─────────────────────────────────────────────────────────────────────────
 * Set chip atoms of the Sets panel. Click cycles the chip through its
 * valid states; the panel owns the state map:
 *  - set chips (require mode): off → req-2pc → req-4pc → off in the active plan
 *  - set chips (exclude mode): off → excluded → off (global ban list)
 *                    (each step the inventory/set can't form is skipped —
 *                    cf. `nextPlanCount` + the Sets panel hint)
 * ───────────────────────────────────────────────────────────────────────── */
export type SetChipState = "off" | "req-4pc" | "req-2pc" | "excluded";

/** State-driven chip styling — cyan for required, rose for excluded, dim
 *  for off. */
function chipClasses(picked: boolean, excluded: boolean): string {
  if (picked) return "border-cyan-400/40 bg-cyan-500/10 hover:bg-cyan-500/20";
  if (excluded) return "border-rose-400/40 bg-rose-500/15 hover:bg-rose-500/25 opacity-90";
  return "border-white/10 bg-white/2 opacity-55 hover:opacity-100 hover:bg-white/6";
}

/** Armor-set chip — icon + piece-count badge (2 / 4 when required, ✕ when
 *  excluded). The cycle skips `req-2pc` for sets without a real 2pc effect,
 *  and any step that doesn't fit in the plan's remaining armor slots
 *  (`slotsFree`, own count excluded — mirrors the reducer's guard). */
export function SetIconChip({ set, state, mode, slotsFree = ARMOR_SLOTS, onClick }: { set: ArmorSetEntry; state: SetChipState; mode: "require" | "exclude"; slotsFree?: number; onClick: () => void }) {
  const picked = state === "req-2pc" || state === "req-4pc";
  const excluded = state === "excluded";
  const can2pc = set.has2pc && set.canForm2pc && slotsFree >= 2;
  const can4pc = set.has4pc && set.canForm4pc && slotsFree >= 4;
  const stateLabel =
    mode === "exclude"
      ? (state === "excluded" ? "excluded (click to clear)" : "click to exclude")
    : state === "off"
      ? (can2pc ? "click to require 2pc"
        : can4pc ? "click to require 4pc"
        : `no room left in this plan (${ARMOR_SLOTS} armor slots max) — clear a set first`)
    : state === "req-2pc" ? (can4pc ? "required 2pc (click to switch to 4pc)" : "required 2pc (click to clear)")
    : "required 4pc (click to clear)";
  return (
    <RichTooltip content={<SetTooltipBody set={set} stateLabel={stateLabel} />}>
      <button
        type="button"
        onClick={onClick}
        className={cx("relative grid h-7 w-7 place-items-center rounded-md border transition-colors", chipClasses(picked, excluded))}
      >
        <img src={`/img/ui/effect/${set.icon}.webp`} alt={set.name} className="pointer-events-none h-5 w-5 object-contain" />
        <SetBadge state={state} />
      </button>
    </RichTooltip>
  );
}

/** Three-section tooltip body (header / effects / state). Effect lines
 *  flow through `GameText` so the in-game `<color=#hex>…</color>` tags
 *  render with their original highlight colors (e.g. cyan values, red
 *  debuffs). Skips rows the set doesn't carry at T4. */
function SetTooltipBody({ set, stateLabel }: { set: ArmorSetEntry; stateLabel: string }) {
  return (
    <div className="space-y-1">
      <div className="text-[11.5px] font-semibold">
        {set.name} <span className="font-normal text-white/60">({set.owned} owned)</span>
      </div>
      <div className="border-t border-white/10" />
      {set.has2pc && (
        <div className="text-[11px] leading-snug">
          <span className="mr-1 font-mono text-white/60">2pc</span>
          <GameText text={set.desc2pc ?? "(no description)"} />
        </div>
      )}
      {set.has4pc && (
        <div className="text-[11px] leading-snug">
          <span className="mr-1 font-mono text-white/60">4pc</span>
          <GameText text={set.desc4pc ?? "(no description)"} />
        </div>
      )}
      <div className="border-t border-white/10" />
      <div className="text-[10.5px] italic text-white/70">{stateLabel}</div>
    </div>
  );
}

function SetBadge({ state }: { state: SetChipState }) {
  if (state === "off") return null;
  const label = state === "req-4pc" ? "4" : state === "req-2pc" ? "2" : "✕";
  const tone = state === "excluded" ? "text-rose-300" : "text-cyan-200";
  return (
    <span className={cx("absolute -bottom-0.5 -right-0.5 grid h-3.5 w-3.5 place-items-center rounded-full bg-zinc-900 font-mono text-[9px] font-bold", tone)}>
      {label}
    </span>
  );
}
