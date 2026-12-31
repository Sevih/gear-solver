/**
 * A folded preset in one line, enough to decide: its hero and whether they
 * wear it, its pieces, what it gives by its rule, and where its gems are.
 */
import { useMemo } from "react";
import type { GameData, GearPiece } from "@gear-solver/core";
import { CharacterPortrait, SlotMini } from "../../design/EquipmentIcon.js";
import { GearCardBody } from "../../design/GearCard.js";
import { RichTooltip } from "../../design/RichTooltip.js";
import { cx } from "../../design/cx.js";
import { toUiPiece } from "../../design/adapter.js";
import { HERO_GRID, toDesignSlot, toEngineSlot } from "../../design/tokens.js";
import { eeOf, evaluatePresetFor, type PresetEvalContext } from "../../lib/presets/evaluate.js";
import { eeGemLineKey, type EeGems } from "../../lib/presets/eeGems.js";
import { presetId } from "../../lib/presets/presetId.js";
import { presetOutfit, type PresetRow } from "../../lib/presets/presetRows.js";
import { ruleValue, scoredContext } from "../../lib/presets/reoptimize.js";
import { effectivePriority } from "../../lib/heroPriority/weights.js";
import { presetGemsFor, type PresetGemsMap } from "../../lib/storage/presetGems.js";
import type { SolverFilters } from "../../lib/solver/builderFilters.js";
import { pickRuleLabel, type PickRule } from "../../lib/solver/pickRule.js";
import { num } from "../../lib/format.js";
import type { HeroView } from "../teams/TeamCard.js";

/** The columns, shared by the head of the list and every line. */
export const LINE_GRID = "grid items-center gap-x-4 grid-cols-[minmax(150px,1fr)_minmax(170px,1.15fr)_396px_minmax(84px,0.5fr)_minmax(84px,0.5fr)_84px] max-[1400px]:gap-x-3 max-[1400px]:grid-cols-[minmax(120px,0.7fr)_minmax(140px,1.3fr)_348px_80px_82px_84px]";

/** How much of the preset its hero has on; else who wears it whole. */
export function wornState(row: PresetRow, heroUid: string | null, nameOf: (uid: string) => string | undefined = () => undefined): { text: string; tone: string } {
  const held = [...row.pieces, ...row.chaosPieces].flatMap((p) => (p.piece ? [p.piece] : []));
  if (!heroUid) return { text: "Pick a hero", tone: "text-amber-200" };
  const on = held.filter((p) => p.equippedBy === heroUid).length;
  if (held.length > 0 && on === held.length && row.missingCount === 0) return { text: "Equipped", tone: "text-emerald-300" };
  const others = (row.wearerUids ?? []).flatMap((uid) => (uid !== heroUid && nameOf(uid)) || []);
  if (others.length > 0) return { text: `Worn by ${others.join(", ")}`, tone: "text-amber-200" };
  return on === 0 ? { text: "Not equipped", tone: "text-zinc-300" } : { text: `${on} of ${held.length} pieces on`, tone: "text-amber-200" };
}

/** Where the gems kept for the preset are: null when none is kept. */
export function gemsState(kept: { talisman?: number[]; ee?: number[] } | null, talisman: GearPiece | null, ee: GearPiece | null): "set" | "toSet" | null {
  if (!kept) return null;
  const all = ([[kept.talisman, talisman], [kept.ee, ee]] as const).every(([wanted, piece]) => {
    const on = [...(piece?.gemSlots ?? [])];
    return (wanted ?? []).every((id) => !id || (on.includes(id) && on.splice(on.indexOf(id), 1).length > 0));
  });
  return all ? "set" : "toSet";
}

export function PresetSummaryLine({ row, heroUid, rule, ctx, heroes, game, kept, presetGems, eeProposals, folded }: {
  row: PresetRow;
  heroUid: string | null;
  rule: PickRule;
  ctx: PresetEvalContext;
  heroes: ReadonlyMap<string, HeroView>;
  game: GameData | null;
  kept?: SolverFilters;
  presetGems?: PresetGemsMap;
  eeProposals?: ReadonlyMap<string, EeGems | null>;
  /** The pieces show: open, the card draws them larger below. */
  folded: boolean;
}) {
  const h = heroUid ? heroes.get(heroUid) : undefined;
  const ee = heroUid ? eeOf(heroUid, ctx) : null;
  const { value, gems } = useMemo(() => {
    if (!heroUid) return { value: null, gems: null };
    const mine = presetGemsFor(presetGems, row.preset, heroUid, [...row.presentPieces, eeOf(heroUid, ctx)]);
    const offered = row.localId ? null : eeProposals?.get(eeGemLineKey(presetId(row.preset), heroUid)) ?? null;
    const priority = effectivePriority(kept?.priority);
    const counted = mine ? { ...mine, ...(!mine.ee && offered ? { ee: offered.ee } : {}) } : offered;
    return { gems: mine, value: ruleValue(evaluatePresetFor(heroUid, presetOutfit(row), priority ? scoredContext(ctx, heroUid, priority) : ctx, counted), rule) };
  }, [heroUid, row, ctx, rule, kept, presetGems, eeProposals]);
  const bySlot = new Map([...row.pieces, ...row.chaosPieces].flatMap((p) => (p.slot ? [[p.slot, p] as const] : [])));
  const worn = wornState(row, heroUid, (uid) => heroes.get(uid)?.name);
  const state = gemsState(gems, bySlot.get("ooparts")?.piece ?? null, ee);
  return (
    <>
      <div className="flex min-w-0 items-center gap-2.5">
        {h
          ? <CharacterPortrait charId={h.displayCharId} name={h.name} cls={h.cls} element={h.element} size={36} />
          : <span className="h-9 w-9 shrink-0 rounded-lg border border-dashed border-white/20" />}
        <div className="min-w-0 leading-tight">
          <div className="truncate text-[13px] text-white" title={h?.name}>{h?.name ?? "No hero"}</div>
          <div className={cx("truncate text-[12px]", worn.tone)} title={worn.text}>{worn.text}</div>
        </div>
      </div>
      <div className="flex gap-1">
        {folded && HERO_GRID.map((d) => {
          const slot = toEngineSlot(d);
          const own = slot === "exclusive";
          const p = own ? null : bySlot.get(slot) ?? null;
          const piece = own ? ee : p?.piece ?? null;
          const ui = piece ? toUiPiece(piece, game) : null;
          const tile = <SlotMini slot={toDesignSlot(slot) ?? slot} piece={ui?.iconPiece ?? null} size={36} />;
          return (
            <span key={d} title={p?.missing ? "No longer in your inventory" : p && p.sharedWith.length > 0 ? "Also in another preset" : undefined} className={cx("shrink-0 rounded-md max-[1400px]:-mr-[4.8px] max-[1400px]:origin-left max-[1400px]:scale-[0.87]", p?.missing && "ring-2 ring-rose-400", p && p.sharedWith.length > 0 && !p.missing && "ring-2 ring-amber-400/80", own && "opacity-60")}>
              {ui ? <RichTooltip placement="right" className="cursor-help" content={<GearCardBody piece={ui} game={game} effects="card" inTooltip />}>{tile}</RichTooltip> : tile}
            </span>
          );
        })}
      </div>
      <div className="text-right leading-tight">
        <div className="text-[14px] font-medium tabular-nums text-white">{value == null ? "—" : num(Math.round(value))}</div>
        <div className="text-[12px] text-zinc-300">{pickRuleLabel(rule)}</div>
      </div>
      <div className={cx("text-[12.5px]", state === "toSet" ? "text-zinc-200" : state === "set" ? "text-emerald-300" : "text-zinc-400")} title={state === "toSet" ? "The gems kept for this preset aren't in its Talisman or its hero's EE yet: put them there in the game" : state === "set" ? "The gems kept for this preset are in place" : "No gems kept for this preset: it counts the ones in place"}>
        {state === "toSet" ? "Gems to set" : state === "set" ? "Gems set" : "—"}
      </div>
    </>
  );
}
