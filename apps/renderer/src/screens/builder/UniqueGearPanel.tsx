/**
 * Builder Unique gear panel — Weapon, Accessory and Talisman in one panel
 * (it replaces the Mains, Weapons, Accessories and Talismans panels). Per
 * column, the main stat first (off → wanted → excluded, several wanted = any
 * of them), then every unique piece the hero's class can wear: the usable
 * ones first, then, greyed, the ones owned only with another main stat, then
 * the ones not owned (`uniqueGearView`). A pick on a piece no longer usable
 * shows amber, a click drops it. Mock-up validated by sevih (16/12 14:03).
 */
import type { Dispatch } from "react";
import { cx } from "../../design/cx.js";
import { raritySlotBg } from "../../design/EquipmentIcon.js";
import { GameText } from "../../design/GameText.js";
import { RichTooltip } from "../../design/RichTooltip.js";
import type { SolverAction, SolverFilters } from "../../lib/solver/builderFilters.js";
import { Panel } from "./Panel.js";
import { uniqueGearView, type MainChip, type UniqueColumnCatalog, type UniqueColumnKey, type UniqueItemView } from "./uniqueGear.js";

const CLASS_LABEL: Record<string, string> = {
  CCT_ATTACKER: "Striker", CCT_DEFENDER: "Defender", CCT_RANGER: "Ranger", CCT_MAGE: "Mage", CCT_PRIEST: "Healer",
};

export function UniqueGearPanel({ catalog, filters, heroClass = null, dispatch }: {
  catalog: readonly UniqueColumnCatalog[];
  filters: Pick<SolverFilters, "mainPicks" | "mainExcludes" | "weaponEffectPicks" | "accessoryEffectPicks" | "talismanEffectPicks">;
  /** The hero's class (`CCT_*`), named in the title; null = every class. */
  heroClass?: string | null;
  dispatch: Dispatch<SolverAction>;
}) {
  const cols = uniqueGearView(catalog, filters);
  const cls = heroClass ? CLASS_LABEL[heroClass] ?? null : null;
  return (
    <Panel
      title={cls ? `Unique gear · ${cls}` : "Unique gear"}
      hint="Per slot, the main stat first, then every weapon, accessory and talisman the hero's class can wear. Click to cycle off → wanted → excluded (several wanted main stats = any of them); a wanted piece keeps only that piece (several = any of them). The pieces you can use come first, in the game's order; below, greyed: the ones you own only with another main stat, then the ones you don't own. Violet: advised by Load reco (used if you own it). Amber: picked, but none usable now — click to drop it."
      hintWidth={360}
      action={(
        <button type="button" onClick={() => dispatch({ type: "clearUniqueGear" })} className="px-1 text-[10.5px] text-white/60 hover:text-white">
          Clear
        </button>
      )}
      width="w-[44rem]"
    >
      <div className="grid max-h-[70vh] grid-cols-3 gap-3 overflow-y-auto pr-1">
        {cols.map((col) => (
          <div key={col.key} className="flex min-w-0 flex-col gap-1">
            <h3 className="text-[10px] font-medium uppercase tracking-wider text-white/80">{col.title}</h3>
            <span className="text-[10px] text-white/55">Main stat</span>
            <div role="group" aria-label={`${col.title} main stat`} className="mb-0.5 flex flex-wrap gap-1 border-b border-white/8 pb-1.5">
              {col.mains.length === 0
                ? <span className="text-[10.5px] italic text-white/55">none owned</span>
                : col.mains.map((m) => <MainStatChip key={m.key} column={col.key} chip={m} dispatch={dispatch} />)}
            </div>
            <span className="text-[10px] text-white/55">Unique pieces</span>
            {col.items.length === 0
              ? <span className="text-[10.5px] italic text-white/55">The pieces arrive with the game data.</span>
              : col.items.map((v) => <ItemRow key={v.item.keys.join("|")} column={col.key} view={v} dispatch={dispatch} />)}
          </div>
        ))}
      </div>
    </Panel>
  );
}

function MainStatChip({ column, chip, dispatch }: { column: UniqueColumnKey; chip: MainChip; dispatch: Dispatch<SolverAction> }) {
  // A main no piece of the column the hero can wear has: greyed; still picked
  // (filter preset, piece sold, other class), it empties the slot or does
  // nothing — amber, and a click drops it (R-147).
  const orphan = !chip.owned && chip.state !== "off";
  const disabled = !chip.owned && !orphan;
  const none = `you don't own ${column === "accessory" ? "an accessory" : `a ${column}`} with ${chip.label}`;
  const title = disabled ? none[0]!.toUpperCase() + none.slice(1)
    : orphan ? `${chip.state === "wanted" ? "Wanted" : "Excluded"}, but ${none} — click to drop it`
    : chip.state === "off" ? "Click to want it"
    : chip.state === "wanted" ? "Wanted — click to exclude" : "Excluded — click to clear";
  const onClick = () => {
    if (disabled) return;
    // off → wanted; wanted → excluded; excluded → off. An orphan goes off:
    // toggling its own state clears it (`toggleMainPick` on a wanted one).
    dispatch(chip.state === "off" || (orphan && chip.state === "wanted")
      ? { type: "toggleMainPick", slot: column, stat: chip.key }
      : { type: "toggleMainExclude", slot: column, stat: chip.key });
  };
  return (
    <button
      type="button"
      onClick={onClick}
      aria-disabled={disabled || undefined}
      aria-label={`${chip.label} — ${title}`}
      title={title}
      className={cx(
        "h-6 rounded-md border px-1.5 font-mono text-[10.5px] transition-colors",
        disabled ? "cursor-not-allowed border-dashed border-white/10 bg-transparent text-white/35"
          : orphan ? cx("border-amber-400/55 bg-amber-500/12 text-amber-100 hover:bg-amber-500/20", chip.state === "excluded" && "line-through")
          : chip.state === "wanted" ? "border-cyan-400/55 bg-cyan-500/15 text-cyan-50 hover:bg-cyan-500/25"
          : chip.state === "excluded" ? "border-rose-400/50 bg-rose-500/12 text-rose-100 line-through hover:bg-rose-500/20"
          : "border-white/12 bg-white/3 text-white/90 hover:bg-white/8",
      )}
    >
      {chip.label}
    </button>
  );
}

function ItemRow({ column, view, dispatch }: { column: UniqueColumnKey; view: UniqueItemView; dispatch: Dispatch<SolverAction> }) {
  const { item, state, orphan, disabled } = view;
  const greyed = view.tier > 0;
  const lower = (s: string) => s[0]!.toLowerCase() + s.slice(1);
  const stateLine = orphan ? `${state === "required" ? "Required" : "Excluded"}, but ${lower(view.why!)} — click to drop it`
    : disabled ? view.why!
    : state === "preferred" ? (greyed ? `Advised by the reco — ${lower(view.why!)}; any will do (click to require)` : "Advised by the reco — used if you own it (click to require)")
    : state === "off" ? `${view.usable} usable — click to require`
    : state === "required" ? "Required (click to exclude)" : "Excluded (click to clear)";
  const onClick = () => {
    if (disabled) return;
    dispatch({ type: orphan ? "clearUniquePick" : "cycleUniquePick", group: column, keys: item.keys });
  };
  const src = item.image ? `/img/equipment/${item.image}.webp` : null;
  return (
    <>
      {view.divider && <span className="mt-1 text-[9.5px] uppercase tracking-wider text-white/50">{view.divider}</span>}
      <RichTooltip className="flex w-full min-w-0" content={(
        <div className="space-y-1">
          <div className="text-[11.5px] font-semibold">{item.name}</div>
          {item.otherNames.length > 0 && (
            <div className="text-[10.5px] text-white/60">Also counts: {item.otherNames.join(", ")} (lower stars, same effect)</div>
          )}
          {item.descT4 && (
            <>
              <div className="border-t border-white/10" />
              <div className="text-[11px] leading-snug"><GameText text={item.descT4} /></div>
            </>
          )}
          <div className="border-t border-white/10" />
          <div className="text-[10.5px] italic text-white/70">{stateLine}</div>
        </div>
      )}>
        <button
          type="button"
          onClick={onClick}
          aria-disabled={disabled || undefined}
          aria-label={`${item.name} — ${stateLine}`}
          className={cx(
            "flex h-[26px] w-full min-w-0 items-center gap-1.5 rounded-md border px-1.5 text-left text-[11px] transition-colors",
            disabled ? "cursor-not-allowed border-dashed border-white/10 bg-transparent text-white/40"
              : orphan ? "border-amber-400/55 bg-amber-500/12 text-amber-100 hover:bg-amber-500/20"
              : state === "required" ? "border-cyan-400/55 bg-cyan-500/15 text-cyan-50 hover:bg-cyan-500/25"
              : state === "excluded" ? "border-rose-400/50 bg-rose-500/12 text-rose-100 hover:bg-rose-500/20"
              : state === "preferred" ? cx("border-violet-400/55 bg-violet-500/12 hover:bg-violet-500/20", greyed ? "text-white/60" : "text-violet-50")
              : "border-white/12 bg-white/3 text-white/90 hover:bg-white/8",
          )}
        >
          <span aria-hidden className={cx("relative grid h-4 w-4 shrink-0 place-items-center overflow-hidden rounded-[4px]", greyed && "opacity-35")}>
            {src && item.rarity && <img src={`/img/ui/bg/${raritySlotBg(item.rarity)}.webp`} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />}
            {src && <img src={src} alt="" className="relative h-4 w-4 object-contain" draggable={false} />}
          </span>
          <span className={cx("truncate", state === "excluded" && "line-through")}>{item.name}</span>
        </button>
      </RichTooltip>
    </>
  );
}
