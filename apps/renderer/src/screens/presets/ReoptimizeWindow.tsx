/**
 * The « Re-optimize presets » window (sevih, 16/12 16:01), step by step: the
 * preset at hand — its reference hero's portrait, its rule, its outfit today
 * and the new one in the game's grid (5 × 2, `GearGrid`, sevih 16/12 16:35;
 * the pieces that change highlighted as in Compare), the reactor's lines and the
 * module's effect in words (no stat below tells what a module brings), the stats below
 * (before → after, the rule's value first) — then Apply (its outfit goes to
 * the Worklist at once) or Skip (it stays as it is). « Change what it
 * requires » opens the weapon, accessory, set and Chaos filters to solve it again
 * (`ReoptimizeEdit`, sevih 29/12). Stop ends the pass; the
 * summary lists every preset. Nothing is written to the game.
 */
import { useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { GameData, GearPiece } from "@gear-solver/core";
import { CyanButton } from "../../design/Shell.js";
import { CharacterPortrait, SlotMini, StatIcon } from "../../design/EquipmentIcon.js";
import { ChaosLines } from "../../design/ChaosLines.js";
import { GearGrid } from "../../design/GearGrid.js";
import { toUiPiece } from "../../design/adapter.js";
import { SLOT_BY, toEngineSlot } from "../../design/tokens.js";
import { cx } from "../../design/cx.js";
import { RuleHelp } from "../../design/RuleHelp.js";
import { PRESET_KEPT_NOTE } from "../../lib/presets/optimize.js";
import {
  buildPiecesFor, eeOf, evaluateBuildFor, evaluatePresetFor, presetPiecesFor, type PresetEval, type PresetEvalContext,
} from "../../lib/presets/evaluate.js";
import { presetOutfit, type PresetRow } from "../../lib/presets/presetRows.js";
import {
  CHC_FLOOR, canApply, changesReference, changesSomething, chcFallsShort, checkedByDefault, lostNote, reoptimizeLine, ruleValue, scoredContext,
  type ReoptimizeLine, type ReoptimizeOutcome, type ReoptimizeRecord,
} from "../../lib/presets/reoptimize.js";
import { EE_NOT_WORN } from "../../lib/heroes/ownEe.js";
import { MODULE_MISSED_NOTE } from "../../lib/chaos/chaosPick.js";
import { needsText } from "./needsText.js";
import type { MinOf } from "../../lib/presets/reoptimizeMins.js";
import { isPickRule, pickRuleLabel, type PickRule } from "../../lib/solver/pickRule.js";
import { SOLVER_RATINGS, SOLVER_STATS } from "../builder/statColumns.js";
import type { SolverFilters } from "../../lib/solver/builderFilters.js";
import type { ReoptimizeState } from "./useReoptimizePresets.js";
import { ReoptimizeEdit } from "./ReoptimizeEdit.js";
import { presetId, presetIdNum } from "../../lib/presets/presetId.js";
import { numberedPresets } from "../../lib/presets/presetNumber.js";
import { PresetNumber, presetNumberTitle } from "./PresetNumber.js";
import { Modal } from "../../design/Modal.js";
import { gemsText } from "../../lib/worklist/changes.js";
import { num } from "../../lib/format.js";

/** What App hands the Presets tab for the pass (`useReoptimizePresets`). */
export interface ReoptimizeHook {
  pass: ReoptimizeState | null;
  /** The pass's number: the window is keyed on it. */
  runId: number;
  /** Why the button is greyed out (another pass, a solve, loading), else null. */
  blocked: string | null;
  onStart: () => void;
  onApply: () => void;
  onSkip: () => void;
  onStop: () => void;
  onClose: () => void;
  /** Solve the preset at hand again with these filters (null: its own). */
  onRetry?: (filters: SolverFilters | null) => void;
  /** Whether Apply keeps the changed filters for the preset. */
  onKeepFilters?: (on: boolean) => void;
}

/** A hero as the window shows them. */
export interface ReoptimizeHero {
  name: string;
  displayCharId: number;
  cls: string | null;
  element: string | null;
}

function fmt(v: number | null, unit = ""): string {
  if (v == null) return "—";
  if (unit === "%") return `${Math.round(v * 10) / 10}%`;
  return Math.abs(v) >= 100 ? num(Math.round(v)) : String(Math.round(v * 10) / 10);
}

function delta(before: number | null, after: number | null, unit = ""): { text: string; tone: string } {
  if (before == null || after == null) return { text: "", tone: "text-zinc-400" };
  const d = after - before;
  if (Math.abs(d) < 0.05) return { text: "=", tone: "text-zinc-400" };
  const pct = unit !== "%" && before > 0 ? ` (${d > 0 ? "+" : ""}${Math.round((d / before) * 1000) / 10}%)` : "";
  return { text: `${d > 0 ? "+" : "−"}${fmt(Math.abs(d), unit)}${pct}`, tone: d > 0 ? "text-emerald-300" : "text-rose-300" };
}

export function ReoptimizeWindow({ hook, game, ownOrder = false, hero }: {
  hook: ReoptimizeHook;
  game: GameData | null;
  /** The order is the player's own, not the presets'. */
  ownOrder?: boolean;
  hero: (uid: string) => ReoptimizeHero | null;
}) {
  const { pass } = hook;
  if (!pass) return null;
  // The pass's own presets and evaluation (its inventory at the start, R-161).
  const { rows, ctx } = pass;
  const total = pass.targets.length;
  // Stopped before the end: the bar and the label say so.
  const stopped = pass.phase === "done" && pass.records.length < total;
  const at = pass.phase === "done" ? pass.records.length : pass.index;
  const target = pass.targets[pass.index];
  const body = (
    <Modal label="Re-optimize presets" tint="bg-black/70 backdrop-blur-sm">
      <section
        data-reoptimize-window={pass.phase}
        className="flex max-h-[92vh] w-full max-w-6xl flex-col rounded-xl border border-white/10 bg-bg-elev-2 text-[13px] shadow-2xl"
      >
        <div className="flex shrink-0 items-center gap-3 border-b border-white/7 px-5 py-3">
          <span className="text-[13px] font-semibold text-white">Re-optimize presets</span>
          <span className={cx("rounded-md border px-2 py-0.5 text-[12.5px] tabular-nums", stopped ? "border-amber-400/40 bg-amber-500/10 text-amber-200" : pass.phase === "done" ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300" : "border-cyan-400/30 bg-cyan-500/10 text-cyan-200")}>
            {pass.phase === "done" ? `${stopped ? "Stopped" : "Done"} · ${pass.records.length} of ${total}` : `Preset ${pass.index + 1} of ${total}`}
          </span>
          {ownOrder && <span data-own-order="" title="The presets come in the order you set, not the one of your presets. Change it in Settings › Presets" className="rounded-md border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 text-[12px] text-amber-200">Your own order, not the presets'</span>}
          <div className="h-1 flex-1 overflow-hidden rounded bg-white/7" aria-hidden="true">
            <div className="h-full bg-cyan-400" style={{ width: `${Math.round((at / Math.max(1, total)) * 100)}%` }} />
          </div>
          {pass.phase !== "done" && (
            <button type="button" onClick={hook.onStop} disabled={pass.stopping} className="inline-flex h-8 items-center rounded-md border border-white/14 px-3 text-[13px] text-zinc-200 hover:text-white disabled:opacity-40">
              {pass.stopping ? "Stopping…" : "Stop"}
            </button>
          )}
        </div>
        {pass.phase === "solving" && target && (
          <p className="px-5 py-10 text-center text-[14px] text-zinc-300" aria-live="polite">
            {pass.stopping ? "Stopping…" : <>Solving <strong className="text-white">{target.presetName || "Unnamed preset"}</strong> for {hero(target.heroUid)?.name ?? "Unknown hero"}…</>}
          </p>
        )}
        {pass.phase === "deciding" && pass.current && (
          <PresetStep hook={hook} o={pass.current} numbered={numberedPresets(rows.map(({ preset }) => ({ id: presetId(preset), name: preset.name }))).has(pass.current.presetNum)} row={rows.find((r) => presetId(r.preset) === pass.current!.presetNum)} ctx={ctx} game={game} hero={hero} records={pass.records} queued={pass.queued} />
        )}
        {pass.phase === "done" && <Summary pass={pass} rows={rows} ctx={ctx} hero={hero} onClose={hook.onClose} />}
      </section>
    </Modal>
  );
  return typeof document === "undefined" ? body : createPortal(body, document.body);
}

/** One preset, solved, waiting for Apply or Skip. */
function PresetStep({ hook, o, numbered, row, ctx, game, hero, records, queued }: {
  /** Its number shows (`numberedPresets`). */
  numbered: boolean;
  hook: ReoptimizeHook;
  o: ReoptimizeOutcome;
  row: PresetRow | undefined;
  ctx: PresetEvalContext;
  game: GameData | null;
  hero: (uid: string) => ReoptimizeHero | null;
  records: readonly ReoptimizeRecord[];
  queued: readonly number[];
}) {
  const [editing, setEditing] = useState(false);
  const h = hero(o.heroUid);
  const heroName = h?.name ?? "Unknown hero";
  const view = useMemo(() => {
    const line = reoptimizeLine(o, row, ctx);
    const scored = scoredContext(ctx, o.heroUid, o.priority, o.target, o.buffs);
    const presetPieces = row ? presetOutfit(row) : [];
    const beforeEval = evaluatePresetFor(o.heroUid, presetPieces, scored, o.savedGems);
    const afterEval = o.build ? evaluateBuildFor(o.heroUid, o.build, scored) : null;
    const before = presetPiecesFor(o.heroUid, presetPieces, ctx);
    const after = o.build ? buildPiecesFor(o.heroUid, o.build, ctx) : null;
    return { line, beforeEval, afterEval, before, after };
  }, [o, row, ctx]);
  const { line } = view;
  const lost = lostNote(o.lost, line.currentLabels);
  const lostSlots = o.lost.map((l) => line.currentLabels[l.uid] ?? "piece").join(" and ");
  const appliable = canApply(o) && changesSomething(line);
  const recommendApply = appliable && !line.underMins && (o.lost.length > 0 || checkedByDefault(line));
  const appliedFor = o.sameHero ? records.find((r) => r.decision === "apply" && r.heroUid === o.heroUid) : undefined;
  // Applied with nothing to queue: the hero already wore that outfit (R-163).
  const inWorklist = appliedFor == null || queued.includes(appliedFor.presetNum);
  const appliedName = appliedFor?.presetName || "an earlier preset";
  const notes = stepNotes(o, line, eeOf(o.heroUid, ctx), (uid) => hero(uid)?.name ?? "Unknown hero");
  /** The reference keeps its outfit and its gems: one outfit to show, no stat moves. */
  const still = o.build != null && !changesReference(line);
  const { talisman = [], ee = [] } = o.build?.gemAllocation ?? {};
  const gems = ([["Talisman", talisman], ["EE", ee]] as const).flatMap(([slot, ids]) => (ids.some((id) => id) ? [`${slot}: ${gemsText(ids, game)}`] : []));

  const skipLabel = !o.build || o.sameHero ? "Skip" : o.lost.length > 0 ? `Skip — keep it without its ${lostSlots}` : "Skip — keep it as it is";
  const skip = (
    <button key="skip" type="button" onClick={hook.onSkip} className={cx(
      "inline-flex h-10 items-center rounded-lg px-4 text-[13px] font-medium",
      recommendApply ? "border border-white/14 bg-white/4 text-zinc-200 hover:text-white" : "bg-cyan-400 font-semibold text-zinc-950 hover:bg-cyan-300",
    )}>{skipLabel}</button>
  );
  const apply = (
    <button key="apply" type="button" onClick={hook.onApply} disabled={!appliable} className={cx(
      "inline-flex h-10 items-center rounded-lg px-4 text-[13px]",
      recommendApply ? "bg-cyan-400 font-semibold text-zinc-950 hover:bg-cyan-300" : "border border-white/14 bg-white/4 font-medium text-zinc-200 hover:text-white",
      "disabled:cursor-not-allowed disabled:border-dashed disabled:bg-transparent disabled:text-zinc-500",
    )}>{o.sameHero ? `Apply — ${heroName} already ${inWorklist ? "queued" : "applied"}` : line.associated > 0 && !changesReference(line) ? "Apply — keep these gems" : "Apply — to the Worklist"}</button>
  );

  return (
    <div className="flex min-h-0 flex-col" data-reoptimize-preset={o.presetNum}>
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 py-4" key={o.presetNum}>
      <div className="flex items-center gap-3">
        {h && (
          <div className="shrink-0" data-reoptimize-portrait="">
            <CharacterPortrait charId={h.displayCharId} name={h.name} cls={h.cls} element={h.element} size={56} />
          </div>
        )}
        <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <PresetNumber num={presetIdNum(o.presetNum)} shown={numbered} className="text-[12px]" />
          <h2 className="font-display text-[19px] font-bold text-white" title={presetNumberTitle(presetIdNum(o.presetNum))}>{o.presetName.trim() || "Unnamed preset"}</h2>
          <span className="text-[13px] text-zinc-300">for <strong className="text-white">{heroName}</strong></span>
          <span className="rounded-md border border-white/12 px-2 py-0.5 text-[12px] text-zinc-300">Best by {pickRuleLabel(o.rule)}</span>
          {o.edited ? <EditedTag /> : solvedOnKept(o) && <KeptTag />}
          <span className="self-center"><RuleHelp {...reoptimizeRuleNote(solvedOnKept(o))} /></span>
        </div>
        {/* The verdict, before anything to read. */}
        {o.build && (
          <p className="mt-0.5 text-[15px] text-white" data-reoptimize-verdict="">
            {!still && <strong className={cx("font-semibold", (line.after ?? 0) >= (line.before ?? 0) ? "text-emerald-300" : "text-rose-300")}>{gainText(o.rule, line)}</strong>}
            {!still && " · "}{changeText(line)}
          </p>
        )}
        </div>
      </div>
      {lost && (
        <Banner tone="rose"><strong className="text-rose-50">{lost}.</strong> Skip leaves this preset without its {lostSlots}.</Banner>
      )}
      {o.sameHero && (
        inWorklist
          ? <Banner tone="amber"><strong className="text-amber-50">{heroName} is already in the Worklist</strong> for {appliedName}, applied above: one entry per hero, so this preset isn't solved and can only be skipped. Save the first one in-game, then run Re-optimize again.</Banner>
          : <Banner tone="amber"><strong className="text-amber-50">{heroName} already wears the outfit applied for {appliedName}</strong>, above: one preset per hero in a pass, so this preset isn't solved and can only be skipped. Save that one in-game, then run Re-optimize again.</Banner>
      )}
      {!o.build && !o.sameHero && <Banner tone="amber"><strong className="text-amber-50">No new outfit</strong>{o.reason ? ` — ${o.reason}` : ""}.</Banner>}
      {o.missed && o.missed.length > 0 && (
        <Banner tone="amber"><strong className="text-amber-50">{o.edited ? "No outfit within these minimums." : "No better outfit within this preset's minimums."}</strong> Without them: {gainText(o.rule, line)}, but {missedText(o.missed)}.</Banner>
      )}
      <div className="flex flex-wrap justify-center gap-4">
        <Outfit title={still ? "Its outfit, kept" : "Today"} tone="before" pieces={view.before} other={view.after} lostUids={new Set(o.lost.map((l) => l.uid))} game={game} />
        {view.after && !still && <Outfit title="New outfit" tone="after" pieces={view.after} other={view.before} lostUids={new Set(o.lost.map((l) => l.uid))} game={game} />}
      </div>
      {gems.length > 0 && (
        <p className="text-[13px] leading-relaxed text-zinc-200" data-reoptimize-gems="" title="The game keeps no gems in a preset: on Apply the app remembers these for this one, shows them on its card and counts them">
          <span className="text-cyan-300">Gems:</span> {gems.join(" · ")}
        </p>
      )}
      <StatTable rule={o.rule} before={view.beforeEval} after={view.afterEval} />
      {notes.length > 0 && <ul className="flex flex-col gap-0.5 text-[12.5px] leading-relaxed text-zinc-300">{notes.map((n) => <li key={n}>{n}.</li>)}</ul>}
      {editing && o.asked && hook.onRetry && (
        <ReoptimizeEdit base={o.asked} heroUid={o.heroUid} leftOut={o.leftOut} inventory={ctx.inventory} game={game} onSolve={hook.onRetry} onCancel={() => setEditing(false)} />
      )}
      {o.edited && hook.onKeepFilters && (
        <label className="flex cursor-pointer items-center gap-2 text-[12px] text-zinc-200" title="Off: these filters count for this pass only, and the preset keeps the ones it had">
          <input type="checkbox" checked={hook.pass?.keepFilters ?? true} onChange={(e) => hook.onKeepFilters?.(e.target.checked)} className="h-3.5 w-3.5 accent-cyan-400" />
          On Apply, keep these filters for this preset&apos;s next solves
        </label>
      )}
      </div>
      <div className="shrink-0 border-t border-white/7 px-5 py-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {o.asked && hook.onRetry && !editing && (
          <span className="mr-auto flex items-center gap-3">
            <button type="button" onClick={() => setEditing(true)} title="Another weapon, accessory, Talisman, set or Chaos effect for this preset, then solve it again" className="inline-flex h-10 items-center rounded-lg border border-white/14 bg-white/4 px-4 text-[13px] font-medium text-zinc-200 hover:text-white">Change what it requires…</button>
            {o.edited && <button type="button" onClick={() => hook.onRetry?.(null)} className="text-[12px] text-cyan-300 hover:text-cyan-200">Back to its own filters</button>}
          </span>
        )}
        {skip}
        {apply}
      </div>
      </div>
    </div>
  );
}

/** Solved with its kept filters — not when it wasn't solved at all. */
const solvedOnKept = (o: ReoptimizeOutcome): boolean => o.kept === true && !o.edited && !o.blocked && !o.sameHero;

/** A preset solved with the filters the user last used on it, not with its
 *  outfit and the reco of today (R-200). */
/** The (?) of a step: the rule it was solved under (sevih 18/12). */
function reoptimizeRuleNote(kept: boolean): { title: string; details: string[] } {
  return {
    title: kept ? PRESET_KEPT_NOTE.rule : "same rules applied",
    details: [
      ...(kept ? PRESET_KEPT_NOTE.details : ["Same weapon / accessory / talisman effects required; substats and sets from the preset and outerpedia's reco, as Optimize preset →."]),
      "A minimum this preset doesn't reach today is lowered to what it has. With nothing better within the minimums, the best outfit without them is shown, with what it gives up.",
      "A preset with a Rogue's Charm, or another talisman that gives Chain Points on critical hits, goes for 100% CHC.",
      "The Chaos reactor and module are picked too, as in the Optimizer. Before counts the preset's own, or the ones the hero wears when it holds none.",
      "The gems of an outfit you apply are kept in the app for its preset, and counted on its Before side from then on.",
      "Left out: the pieces of the presets before it in this pass, applied or skipped, those of the presets ranked above it, and those the Worklist reserves for other heroes.",
      "Presets come in the Re-optimize order (Settings › Presets).",
    ],
  };
}

function EditedTag() {
  return (
    <span data-reoptimize-edited="" title="Solved again with the filters you changed in this window" className="shrink-0 rounded-md border border-cyan-400/30 bg-cyan-500/10 px-2 py-0.5 text-[11px] font-normal text-cyan-200">Changed filters</span>
  );
}

function KeptTag() {
  return (
    <span
      data-reoptimize-kept=""
      title="Solved with the filters and priority you last used on this preset, required effects and sets included. Start over on its card goes back to its outfit and the outerpedia reco."
      className="shrink-0 rounded-md border border-violet-400/30 bg-violet-500/10 px-2 py-0.5 text-[11px] font-normal text-violet-200"
    >Your filters</span>
  );
}

/** A minimum's stat or rating, and one of its values, in words. */
function minText(m: MinOf, value: number): { label: string; value: string } {
  if (m.kind === "rating") {
    return { label: isPickRule(m.key) ? pickRuleLabel(m.key) : SOLVER_RATINGS.find((r) => r.key === m.key)?.label ?? m.key, value: fmt(value) };
  }
  const stat = SOLVER_STATS.find((s) => s.key === m.key);
  return { label: stat?.label.replace(/%$/, "") ?? m.key, value: fmt(value, stat?.unit) };
}

/** « SPD 183 (minimum 260) and CHC 72% (minimum 90%) ». */
function missedText(missed: NonNullable<ReoptimizeOutcome["missed"]>): string {
  const parts = missed.map((m) => `${minText(m, m.value).label} ${minText(m, m.value).value} (minimum ${minText(m, m.min).value})`);
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** « +67% EHP » — the rule's value against today's. */
function gainText(rule: PickRule, { before, after }: ReoptimizeLine): string {
  if (before == null || after == null || !(before > 0)) return `${pickRuleLabel(rule)} ${fmt(after)}`;
  const pct = Math.round((after / before - 1) * 1000) / 10;
  return `${pct >= 0 ? "+" : "−"}${Math.abs(pct)}% ${pickRuleLabel(rule)}`;
}

/** What moves, in a few words. */
function changeText(line: ReoptimizeLine): string {
  return line.gems > 0 ? `No piece changes, ${line.gems} gem${line.gems === 1 ? " on the Talisman or the EE does" : "s on the Talisman and the EE do"}`
    : line.changed > 0 ? `${line.changed} piece${line.changed === 1 ? " changes" : "s change"}`
    : line.associated > 0 ? "The outfit doesn't change: it is already the best for its rule" : "Nothing changes: it is already the best outfit for its rule";
}

/** The notes under the stats: the CHC kept or not, what Apply does. */
function stepNotes(o: ReoptimizeOutcome, line: ReoptimizeLine, ee: GearPiece | null, nameOf: (heroUid: string) => string): string[] {
  const out: string[] = [];
  if (ee && !ee.equippedBy) out.push(EE_NOT_WORN);
  if (o.recoFailed) out.push("Outerpedia's reco couldn't be loaded: solved from its current pieces alone");
  if (o.rogueCharm === "missed") out.push(`No outfit reaches ${CHC_FLOOR}% CHC for its talisman's Chain Points: ${o.build ? "the best one without it is shown" : "and none comes out without it either"}`);
  else if (line.chcDropped) out.push(`No outfit keeps CHC at ${CHC_FLOOR}% ${o.edited ? "with these filters" : "without its lost piece"}: solved without the floor`);
  else if (chcFallsShort(line)) out.push(`Falls to ${fmt(line.chcAfter, "%")} CHC in real rolls: below ${CHC_FLOOR}%`);
  else if (line.chcGained) out.push(`Brought to ${CHC_FLOOR}% CHC for its talisman's Chain Points`);
  else if (line.chcKept && o.build) out.push(`CHC kept at ${CHC_FLOOR}%`);
  if (o.build?.moduleMissed) out.push(MODULE_MISSED_NOTE[o.build.moduleMissed]);
  for (const m of o.lowered ?? []) out.push(`${minText(m, m.to).label} minimum lowered from ${minText(m, m.from).value} to ${minText(m, m.to).value}: what this preset has today`);
  if (line.associated > 0) out.push(`EE gems of the associated heroes, chosen for what the preset asks — ${o.associated!.filter((a) => a.swaps > 0).map((a) => `${nameOf(a.heroUid)}: ${a.swaps} change${a.swaps === 1 ? "s" : ""}`).join(", ")}`);
  for (const a of o.associated ?? []) if (a.missed.length > 0) out.push(`${nameOf(a.heroUid)} still falls short: ${needsText(a.missed)}`);
  if (canApply(o) && line.associated > 0 && !changesReference(line)) out.push("Apply keeps these gems with the preset, whose outfit stays as it is");
  if (canApply(o) && line.gems > 0) out.push("Apply queues these gems in the Worklist; the preset's pieces are held for the presets after it");
  else if (canApply(o) && line.changed > 0) out.push("Apply queues this outfit in the Worklist; its pieces are held for the presets after it");
  return out;
}

function Banner({ tone, children }: { tone: "rose" | "amber"; children: ReactNode }) {
  return (
    <div role="status" className={cx(
      "rounded-lg border px-3.5 py-2.5 text-[12.5px]",
      tone === "rose" ? "border-rose-400/35 bg-rose-500/10 text-rose-200" : "border-amber-400/35 bg-amber-500/10 text-amber-200",
    )}>{children}</div>
  );
}

const CHAOS_ROWS = [["chaosReactor", "Reactor"], ["chaosModule", "Module"]] as const;

/** One side's ten slots, the game's 5 × 2 grid: the slots whose piece
 *  differs from the other side highlighted (amber leaving, cyan coming, rose
 *  taken by an earlier preset), the others dimmed; then what its reactor and
 *  its module do, each with its rank, and the Astral Prisms to move from today's. */
function Outfit({ title, tone, pieces, other, lostUids, game }: {
  title: string;
  tone: "before" | "after";
  pieces: readonly GearPiece[];
  other: readonly GearPiece[] | null;
  lostUids: ReadonlySet<string>;
  game: GameData | null;
}) {
  const bySlot = new Map(pieces.map((g) => [g.slot, g] as const));
  const otherBySlot = new Map((other ?? pieces).map((g) => [g.slot, g] as const));
  return (
    <div className="flex min-w-72 flex-1 flex-col gap-2 rounded-lg border border-white/6 bg-black/20 p-3" data-reoptimize-side={tone}>
      <span className={cx("text-[13px] font-semibold", tone === "after" ? "text-cyan-200" : "text-zinc-200")}>{title}</span>
      <div className="flex flex-wrap items-start gap-x-5 gap-y-3">
      <GearGrid gap="gap-1.5" label={title} cell={(slot) => {
        const piece = bySlot.get(toEngineSlot(slot)) ?? null;
        const differs = (piece?.uid ?? null) !== (otherBySlot.get(toEngineSlot(slot))?.uid ?? null);
        const lost = piece != null && lostUids.has(piece.uid);
        const label = SLOT_BY[slot]?.label ?? slot;
        return (
          <div
            key={slot}
            data-slot={slot}
            data-differs={differs ? "true" : undefined}
            data-lost={lost ? "true" : undefined}
            title={`${label}: ${piece?.name ?? "empty"}${lost ? " — taken by an earlier preset" : differs ? (tone === "after" ? " — new" : " — leaves") : ""}`}
            className={cx("rounded-md", lost ? "ring-2 ring-rose-400" : differs ? (tone === "after" ? "ring-2 ring-cyan-400" : "ring-2 ring-amber-400/80") : "opacity-55")}
          >
            <SlotMini slot={slot} piece={piece && game ? toUiPiece(piece, game).iconPiece : null} size={46} />
          </div>
        );
      }} />
      <dl className="min-w-52 flex-1 space-y-2">
        {CHAOS_ROWS.map(([slot, label]) => {
          const piece = bySlot.get(slot);
          const current = otherBySlot.get(slot);
          const differs = piece?.uid !== current?.uid;
          // Prisms can be moved in the game: a reminder, the pick stays (sevih, 29/12).
          // Not when an earlier preset took the piece, its prisms with it.
          const held = current && !lostUids.has(current.uid) ? current.prisms?.length ?? 0 : 0;
          const toMove = tone === "after" && differs && piece != null && held > (piece.prisms?.length ?? 0);
          return (
            <div key={slot} data-chaos={slot} data-differs={differs ? "true" : undefined}>
              <dt className={cx("text-[12.5px] font-semibold", !differs ? "text-zinc-400" : tone === "after" ? "text-cyan-300" : "text-amber-300")}>{label}</dt>
              <dd>{tone === "after" && !differs && piece ? <span className="text-[12.5px] text-zinc-400">Same as today</span> : piece ? <ChaosLines lines={toUiPiece(piece, game).chaosLines ?? []} compact /> : <span className="text-[12.5px] text-zinc-400">None</span>}</dd>
              {toMove && <dd data-prisms-to-move="" className="mt-0.5 text-[12.5px] text-zinc-300">Today&apos;s {label} holds {held} Astral Prism{held === 1 ? "" : "s"}: move {held === 1 ? "it" : "them"} to this one in the game.</dd>}
            </div>
          );
        })}
      </dl>
      </div>
    </div>
  );
}

/** Before → after: the rule's value first, then the CP, then every stat
 *  (PEN and CDMG RED included, at 0 too: sevih, 16/12 16:35). */
function StatTable({ rule, before, after }: { rule: PickRule; before: PresetEval | null; after: PresetEval | null }) {
  const stat = (e: PresetEval | null, key: string) => (e ? ((e.finalStats as unknown as Record<string, number>)[key] ?? null) : null);
  const rows = [
    { key: "rule", label: `${pickRuleLabel(rule)} (rule)`, icon: null as string | null, unit: "", b: ruleValue(before, rule), a: ruleValue(after, rule), main: true },
    { key: "cp", label: "CP", icon: null as string | null, unit: "", b: before?.cp ?? null, a: after?.cp ?? null, main: false },
    // Each stat with its icon, as in Compare (sevih, 16/12 16:35).
    ...SOLVER_STATS.map((s) => ({ key: s.key, label: s.label, icon: s.iconKey as string | null, unit: s.unit, b: stat(before, s.key), a: stat(after, s.key), main: false })),
  ];
  const moves = (r: (typeof rows)[number]) => r.main || !after || delta(r.b, r.a, r.unit).text !== "=";
  const moving = rows.filter(moves);
  const same = rows.filter((r) => !moves(r));
  const table = (list: typeof rows) => (
    <table className="w-full text-[13px]" data-reoptimize-stats="">
      <thead>
        <tr className="text-left text-[12px] text-zinc-400">
          <th className="px-2 py-1 font-normal">Stat</th>
          <th className="px-2 py-1 text-right font-normal">Before</th>
          <th className="px-2 py-1 text-right font-normal">{after ? "After" : ""}</th>
          <th className="px-2 py-1 text-right font-normal">{after ? "Change" : ""}</th>
        </tr>
      </thead>
      <tbody>
        {list.map((r) => {
          const d = delta(r.b, r.a, r.unit);
          return (
            <tr key={r.key} data-stat={r.key} className={r.main ? "bg-cyan-500/8 font-semibold text-white" : "text-zinc-200"}>
              <td className="rounded-l px-2 py-1">
                <span className="inline-flex items-center gap-2">
                  <span className="grid w-4 shrink-0 place-items-center" aria-hidden={r.icon ? undefined : true}>{r.icon && <StatIcon stat={r.icon} size={14} title={null} />}</span>
                  {r.label}
                </span>
              </td>
              <td className="px-2 py-1 text-right font-mono tabular-nums text-zinc-400">{fmt(r.b, r.unit)}</td>
              <td className="px-2 py-1 text-right font-mono tabular-nums">{after ? fmt(r.a, r.unit) : ""}</td>
              <td className={cx("rounded-r px-2 py-1 text-right font-mono tabular-nums", d.tone)}>{after ? d.text : ""}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
  return (
    <div className="flex flex-col gap-1">
      {/* Nothing but the rule's value, and it stands still: the verdict said it. */}
      {(moving.length > 1 || same.length === 0 || delta(rows[0]!.b, rows[0]!.a).text !== "=") && table(moving)}
      {same.length > 0 && (
        <details>
          <summary className="w-max cursor-pointer rounded px-2 py-1 text-[12.5px] text-zinc-300 hover:text-white">{moving.length > 1 ? `${same.length} stats don't move` : "Its stats"}</summary>
          {table(moving.length > 1 ? same : rows)}
        </details>
      )}
    </div>
  );
}

/** The end of the pass (or Stop): one line per preset. */
function Summary({ pass, rows, ctx, hero, onClose }: {
  pass: ReoptimizeState;
  rows: readonly PresetRow[];
  ctx: PresetEvalContext;
  hero: (uid: string) => ReoptimizeHero | null;
  onClose: () => void;
}) {
  const lines = useMemo(() => {
    const rowOf = new Map(rows.map((r) => [presetId(r.preset), r]));
    const queued = new Set(pass.queued);
    const recordOf = (t: { presetNum: number }) => pass.records.find((r) => r.presetNum === t.presetNum);
    return pass.targets.map((t) => {
      const rec = recordOf(t);
      const name = hero(t.heroUid)?.name ?? "Unknown hero";
      if (!rec) return { t, name, status: "Not reached", tone: "text-zinc-400", detail: "" };
      const line = reoptimizeLine(rec, rowOf.get(t.presetNum), ctx);
      if (rec.decision === "apply") {
        return queued.has(t.presetNum)
          ? { t, name, status: "Applied", tone: "text-emerald-300", detail: `${pickRuleLabel(t.rule)} ${fmt(line.before)} → ${fmt(line.after)}` }
          : !changesReference(line) && line.associated > 0 ? { t, name, status: "Gems kept", tone: "text-emerald-300", detail: `EE of its associated heroes: ${line.associated} change${line.associated === 1 ? "" : "s"}` }
          : { t, name, status: "Already worn", tone: "text-emerald-300", detail: "No change to queue" };
      }
      if (rec.sameHero) {
        const first = pass.records.find((r) => r.decision === "apply" && r.heroUid === rec.heroUid);
        const detail = !first || queued.has(first.presetNum) ? `${name} already queued` : `${name} already wears the outfit applied for ${first.presetName || "an earlier preset"}`;
        return { t, name, status: "Skipped", tone: "text-zinc-400", detail };
      }
      if (!rec.build) return { t, name, status: "No outfit", tone: "text-amber-300", detail: rec.reason ?? "" };
      const lostSlots = rec.lost.map((l) => line.currentLabels[l.uid] ?? "piece").join(" and ");
      return { t, name, status: "Skipped", tone: "text-zinc-400", detail: lostSlots ? `Kept without its ${lostSlots}` : "Kept as it is" };
    }).map((l) => { const rec = recordOf(l.t); return { ...l, detail: [l.detail, rec?.recoFailed ? "reco not loaded" : ""].filter(Boolean).join(" · "), onKept: rec != null && solvedOnKept(rec) }; });
  }, [pass, rows, ctx, hero]);
  const applied = lines.filter((l) => l.status === "Applied").length;
  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-5 py-4">
      <h2 className="font-display text-[19px] font-bold text-white">
        {applied === 0 ? "No preset applied" : `${applied} preset${applied === 1 ? "" : "s"} applied`}
      </h2>
      <ul className="flex flex-col gap-1.5" data-reoptimize-summary="">
        {lines.map((l) => (
          <li key={l.t.presetNum} className="grid grid-cols-[96px_minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1.6fr)] items-center gap-3 rounded-lg border border-white/6 bg-black/20 px-3 py-1.5">
            <span className={cx("text-[12.5px] font-medium", l.tone)}>{l.status}</span>
            <span className="flex min-w-0 items-center gap-2 font-semibold text-white">
              <span className="truncate">{l.t.presetName || "Unnamed preset"}</span>
              {l.onKept && <KeptTag />}
            </span>
            <span className="truncate text-zinc-300">{l.name}</span>
            <span className="truncate text-[12.5px] tabular-nums text-zinc-300">{l.detail}</span>
          </li>
        ))}
      </ul>
      <p className="text-[12.5px] leading-relaxed text-zinc-300">The applied outfits are in the Worklist, one entry per hero. Nothing is written to the game: once a hero wears the new outfit, save the preset again in-game, or the next pass starts from the old one.</p>
      </div>
      <div className="flex shrink-0 items-center justify-end gap-2 border-t border-white/7 px-5 py-3">
        <CyanButton onClick={onClose}>Close</CyanButton>
      </div>
    </div>
  );
}
