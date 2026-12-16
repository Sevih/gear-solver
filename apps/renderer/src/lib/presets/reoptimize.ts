/**
 * « Re-optimize presets » (demand 6 of sevih, 16/12): every in-game preset
 * with a reference hero, unlocked, solved again in a row, as « Optimize
 * preset → » solves one — the outfit's weapon, accessory and Talisman effects
 * required, its sets, the reco's mains, the priority of the outfit and the
 * reco (`presetOptimizePatch`), over the hero's kept Optimizer filters (their
 * stat filters, CHC and SPD included, and their required +15 passives).
 * - CHC kept (sevih, 16/12 15:44): a preset whose current outfit reaches
 *   100 % CHC in real rolls is solved with CHC ≥ 100 % on top of those
 *   filters (`chcFloorFilters`; not for a hero who can't crit), and its new
 *   outfit is kept only if it still has 100 % in real rolls. A preset that
 *   lost a piece can't stay as it is: with no outfit at 100 %, it is solved
 *   again without the floor (`chcDropped`, R-157).
 *
 * - Order: the hero ranks of the reference heroes, then the preset ranks.
 * - Pieces: never the never-use pieces, those of a locked preset, those an
 *   unapplied Worklist entry claims for another hero, nor those an earlier
 *   preset of the pass keeps. The other pieces are open, whoever wears them
 *   today: a preset is an outfit, not a loadout (scope "all", as « Build
 *   team »).
 * - Pick: each preset's rule (`pickRule.ts`), its own or the class default of
 *   its hero, among the results the solve kept.
 * - Adopted or not, decided during the pass on the same footing as the
 *   preview (`judge`: real rolls, the rule's value, `checkedByDefault`): an
 *   adopted preset keeps its new outfit, any other its current one — so a
 *   later preset never takes the pieces of a preset that stays as it is
 *   (R-141). The order of the heroes decides (sevih): a preset whose current
 *   outfit lost a piece to a preset adopted before it can't stay as it is —
 *   its new outfit is adopted even when worse, the old one no longer exists
 *   (R-144). A second preset of a hero already adopted can't enter the
 *   Worklist (one entry per hero): it isn't adopted, takes nothing (R-145).
 *
 * The pass only computes: the screen shows a preview (before → after on the
 * rule, pieces changed) and « Apply » queues the checked outfits in the
 * Worklist; `previewPlan` replays the pass's rules on the ticks, the player's
 * clicks included, to say which go and what each preset loses. Nothing is written to the game: the
 * preset itself is saved again in-game by the player.
 */
import type { GameData, GearPiece, Inventory } from "@gear-solver/core";
import { effectiveCharacter } from "@gear-solver/core";
import { diffBuildVsLoadout, takeOffsOf } from "../buildDiff.js";
import { displayNameOf } from "../heroes/heroName.js";
import { rankOrder, type PriorityRank } from "../storage/rankPriority.js";
import type { WorklistEntry } from "../storage/worklist.js";
import type { PresetHeroesMap } from "../storage/presetHeroes.js";
import { worklistChangesFor } from "../worklist/changes.js";
import type { Priority } from "../heroPriority/weights.js";
import { hasPriority } from "../heroPriority/weights.js";
import type { SolverFilters } from "../solver/builderFilters.js";
import { isPickRule, type PickRule } from "../solver/pickRule.js";
import { hasScorePriority } from "../solver/noCrit.js";
import type { SolveBuild } from "../solver/types.js";
import type { MemberSolver } from "../teams/buildTeam.js";
import { evaluateOutfitFor, evaluatePresetFor, withGearIndex, type PresetEval, type PresetEvalContext } from "./evaluate.js";
import { unwearablePieces, type PresetRow } from "./presetRows.js";
import { CLASSES } from "../gear/overviewStats.js";

/** Preset num (as a string) → its rule (`gs.presets.rules`). Absent = the
 *  class default of its reference hero. */
export type PresetRules = Record<string, PickRule>;

/** `rules` with preset `num`'s rule set (null = back to the class default). */
export function withPresetRule(rules: PresetRules, num: number, rule: PickRule | null): PresetRules {
  const { [String(num)]: _old, ...rest } = rules;
  return rule ? { ...rest, [String(num)]: rule } : rest;
}

/** The stored rule of preset `num`, null when it has none (or a bad one). */
export function storedPresetRule(rules: PresetRules, num: number): PickRule | null {
  const r = rules[String(num)];
  return isPickRule(r) ? r : null;
}

export interface ReoptimizeTarget {
  presetNum: number;
  presetName: string;
  heroUid: string;
  rule: PickRule;
  /** Set when the preset can't be solved for its reference: the reason, said
   *  on its line (a hero of another class than its weapon / accessory). */
  blocked?: string;
}

/** The hero the pass solves preset `row` for — the one its card shows as the
 *  reference: the stored one, else the unique current wearer (« current
 *  wearer », F1, 16/12); null for a local or locked preset, or no hero in the
 *  roster. */
export function reoptimizeHeroOf(
  row: PresetRow, presetHeroes: PresetHeroesMap, locked: ReadonlySet<number>, roster: ReadonlySet<string>,
  classOf: (heroUid: string) => string | null = () => null,
): string | null {
  if (row.localId || locked.has(row.preset.num)) return null;
  // The current wearer only of the preset's class (sevih, 16/12); a reference
  // picked by hand stays, its line saying why it can't be solved.
  const wearer = row.wearerUids.length === 1 && unwearablePieces(row, classOf(row.wearerUids[0]!)).length === 0 ? row.wearerUids[0]! : null;
  const heroUid = presetHeroes[String(row.preset.num)]?.referenceUid ?? wearer;
  return heroUid && roster.has(heroUid) ? heroUid : null;
}

/** A roster's class (`CCT_*`, through its fusion) and display name lookups. */
export function heroLookups(inventory: Pick<Inventory, "characters">, game: Pick<GameData, "characters"> | null): {
  classOf: (heroUid: string) => string | null; nameOf: (heroUid: string) => string;
} {
  const byUid = new Map(inventory.characters.map((c) => [c.uid, c] as const));
  const defOf = (uid: string) => { const c = byUid.get(uid); return c ? { c, def: effectiveCharacter(c, game?.characters).def } : null; };
  return {
    classOf: (uid) => defOf(uid)?.def?.cls ?? null,
    nameOf: (uid) => { const d = defOf(uid); return d ? displayNameOf(d.c, d.def) : "Unknown hero"; },
  };
}

const CLASS_LABEL: Readonly<Record<string, string>> = Object.fromEntries(CLASSES.map((c) => [c.id, c.label]));

/** Why `heroUid` can't be a preset's reference: the class-restricted weapon /
 *  accessory it can't wear, in words; null when it can. */
export function classMismatchReason(row: Pick<PresetRow, "presentPieces">, heroName: string, heroCls: string | null): string | null {
  const off = unwearablePieces(row, heroCls);
  if (off.length === 0) return null;
  const byClass = new Map<string, string[]>();
  for (const o of off) byClass.set(o.classLimit, [...(byClass.get(o.classLimit) ?? []), o.slot]);
  const what = [...byClass].map(([cls, slots]) => `${CLASS_LABEL[cls] ?? cls} ${slots.join(" and ")}`).join(" and ");
  return `${heroName} (${CLASS_LABEL[heroCls ?? ""] ?? heroCls}) can't wear this preset's ${what}`;
}

/** Why « Re-optimize presets » has nothing to do, null when some preset
 *  qualifies — said beside the disabled button rather than after a click. */
export function reoptimizeEmptyReason(
  rows: readonly PresetRow[], presetHeroes: PresetHeroesMap, locked: readonly number[], roster: ReadonlySet<string>,
  classOf?: (heroUid: string) => string | null,
): string | null {
  const set = new Set(locked);
  if (rows.some((r) => reoptimizeHeroOf(r, presetHeroes, set, roster, classOf))) return null;
  return "No preset to re-optimize: pick a reference hero on a preset card (locked presets are left out)";
}

/** The presets the pass solves, in its order: in-game rows (no local preset),
 *  with a reference hero still in the roster (`reoptimizeHeroOf`), not
 *  locked; by hero rank, then preset rank, then the in-game order of `rows`. */
export function reoptimizeQueue(input: {
  rows: readonly PresetRow[];
  presetHeroes: PresetHeroesMap;
  locked: readonly number[];
  heroPriority: PriorityRank;
  presetRank: PriorityRank;
  roster: ReadonlySet<string>;
  rules: PresetRules;
  defaultRule: (heroUid: string) => PickRule;
  /** A hero's class (`CCT_*`) and name: a reference that can't wear the
   *  preset's weapon / accessory gets a line saying so, no solve. */
  classOf?: (heroUid: string) => string | null;
  nameOf?: (heroUid: string) => string;
}): ReoptimizeTarget[] {
  const locked = new Set(input.locked);
  const out: Array<ReoptimizeTarget & { at: number }> = [];
  input.rows.forEach((row, at) => {
    const heroUid = reoptimizeHeroOf(row, input.presetHeroes, locked, input.roster, input.classOf);
    if (!heroUid) return;
    const rule = storedPresetRule(input.rules, row.preset.num) ?? input.defaultRule(heroUid);
    const blocked = input.classOf ? classMismatchReason(row, input.nameOf?.(heroUid) ?? "This hero", input.classOf(heroUid)) : null;
    out.push({ presetNum: row.preset.num, presetName: row.preset.name, heroUid, rule, ...(blocked ? { blocked } : {}), at });
  });
  const order = (t: ReoptimizeTarget & { at: number }) => [
    rankOrder(input.heroPriority, t.heroUid), rankOrder(input.presetRank, String(t.presetNum)), t.at,
  ];
  out.sort((a, b) => {
    const [a1, a2, a3] = order(a);
    const [b1, b2, b3] = order(b);
    return a1! - b1! || a2! - b2! || a3! - b3!;
  });
  return out.map(({ at: _at, ...t }) => t);
}

/** Pieces of the locked presets (their regular slots; EE and empty aside). */
export function lockedPresetPieces(rows: readonly PresetRow[], locked: readonly number[]): Set<string> {
  const set = new Set(locked);
  return new Set(rows.filter((r) => !r.localId && set.has(r.preset.num)).flatMap((r) => r.presentPieces.filter((g) => g.slot !== "exclusive").map((g) => g.uid)));
}

/** Pieces an unapplied Worklist entry claims for another hero than `heroUid`. */
export function claimedByOthers(claims: Readonly<Record<string, string>> | undefined, heroUid: string): string[] {
  return Object.entries(claims ?? {}).filter(([, hero]) => hero !== heroUid).map(([uid]) => uid);
}

/** The filters in real rolls (sevih 16/12: « on compte les stats
 *  d'aujourd'hui »): no reforge projection, no Transistone potential — the
 *  pass solves on what the pieces roll today, as its preview judges. */
export function realRollsFilters(filters: SolverFilters): SolverFilters {
  return { ...filters, options: { ...filters.options, reforgeMode: "disable", rerollPotential: false } };
}

/** The build the preset's rule picks among `builds`, each read in real rolls
 *  as the preview reads it (`evaluateOutfitFor`, Score with `priority`); the
 *  first on a tie or when none can be read. */
export function pickInRealRolls(
  builds: readonly SolveBuild[], heroUid: string, rule: PickRule, priority: Priority, ctx: PresetEvalContext,
): SolveBuild | null {
  if (builds.length === 0) return null;
  // Indexed once for the whole list (R-160), unless the pass already did.
  const scored = scoredContext(withGearIndex(ctx), heroUid, priority);
  let best = builds[0]!;
  let bestValue = Number.NEGATIVE_INFINITY;
  for (const b of builds) {
    const v = ruleValue(evaluateOutfitFor(heroUid, b.pieceUids, scored, b.gemAllocation), rule);
    if (v != null && v > bestValue) { best = b; bestValue = v; }
  }
  return best;
}

/** The CHC a preset at 100 % keeps through the pass. */
export const CHC_FLOOR = 100;

/** The filters with CHC ≥ 100 % added when the current outfit has it (real
 *  rolls) and the hero can crit — the hero's own bounds left as they are, a
 *  lower CHC minimum raised. Null when no floor applies. */
export function chcFloorFilters(filters: SolverFilters, currentChc: number | null, cannotCrit: boolean): SolverFilters | null {
  if (cannotCrit || currentChc == null || currentChc < CHC_FLOOR) return null;
  const prev = filters.statFilters.critRate ?? {};
  return { ...filters, statFilters: { ...filters.statFilters, critRate: { ...prev, min: Math.max(prev.min ?? 0, CHC_FLOOR) } } };
}

/** Why a preset kept at 100 % CHC got no outfit. */
export function chcFloorReason(reason: string | null): string {
  return `No outfit keeps CHC at ${CHC_FLOOR}%, as the current one does${reason ? ` (${reason})` : ""}`;
}

/** One preset solved: its new outfit, or none and why; the priority it was
 *  scored with (the outfit's and the reco's). */
export interface ReoptimizeOutcome extends ReoptimizeTarget {
  build: SolveBuild | null;
  reason: string | null;
  priority: Priority;
  /** Solved with CHC ≥ 100 %: its current outfit has it (`chcFloorFilters`). */
  chcKept?: boolean;
  /** Its current outfit had 100 % CHC, but it lost a piece and no outfit
   *  kept 100 %: solved again without the floor (R-157). */
  chcDropped?: boolean;
  /** `judge`'s verdict on the new outfit alone (worth it on its rule). */
  judged: boolean;
  /** The pass kept the new outfit for this preset (judged, or forced by a
   *  lost piece; never a second preset of an adopted hero); false = the
   *  preset stays as it is, its current pieces held for the presets after. */
  adopted: boolean;
  /** Pieces of its current outfit a preset adopted before it took (uid, that
   *  preset's name): it can't stay as it is (R-144). */
  lost: Array<{ uid: string; by: string }>;
}

export interface ReoptimizePass {
  targets: readonly ReoptimizeTarget[];
  /** Pieces every solve leaves out (never-use, locked presets). */
  excluded: ReadonlySet<string>;
  /** Unapplied Worklist claims (piece uid → hero uid): a solve leaves out
   *  those of the other heroes. */
  claims?: Readonly<Record<string, string>>;
  /** Whether a hero can't crit (`heroCannotCrit`): a priority on crit alone
   *  then counts as none and the preset is solved by CP (R-142). */
  cannotCrit?: (heroUid: string) => boolean;
  /** Whether the pass keeps the new outfit (absent: whenever there is one). */
  judge?: (o: Omit<ReoptimizeOutcome, "adopted" | "lost" | "judged">) => boolean;
  /** The current pieces of each preset (`presentPieces`), by num: what an
   *  earlier preset keeps when it gets no new outfit. */
  presetPieces: ReadonlyMap<number, readonly GearPiece[]>;
  /** The filters preset `t` is solved with (the hero's, with the outfit's
   *  patch merged), null when they can't be made (with the reason). */
  filtersOf: (t: ReoptimizeTarget) => Promise<{ filters: SolverFilters; floored?: SolverFilters } | { reason: string }>;
  /** How preset `t`'s build is picked among the results, scored with
   *  `priority` (absent: its rule on the solver's ratings, `pickByRule`). */
  pick?: (t: ReoptimizeTarget, priority: Priority) => (builds: readonly SolveBuild[]) => SolveBuild | null;
  solve: MemberSolver;
  shouldStop: () => boolean;
  onStart?: (t: ReoptimizeTarget, index: number) => void;
  onDone?: (o: ReoptimizeOutcome) => void;
}

/** Run the pass; resolves with the outcomes of the presets it reached. */
export async function runPresetsReoptimize(pass: ReoptimizePass): Promise<ReoptimizeOutcome[]> {
  const kept = new Set<string>();
  /** Pieces of the outfits adopted so far → the preset's name and hero. */
  const takenBy = new Map<string, { by: string; hero: string }>();
  const adoptedHeroes = new Set<string>();
  const out: ReoptimizeOutcome[] = [];
  for (let i = 0; i < pass.targets.length; i++) {
    if (pass.shouldStop()) break;
    const t = pass.targets[i]!;
    pass.onStart?.(t, i);
    const current = (pass.presetPieces.get(t.presetNum) ?? []).filter((g) => g.slot !== "exclusive").map((g) => g.uid);
    // A piece another preset of the same hero took stays on that hero: not lost (R-146).
    const lost = current.filter((u) => takenBy.has(u) && takenBy.get(u)!.hero !== t.heroUid).map((uid) => ({ uid, by: takenBy.get(uid)!.by }));
    const made = t.blocked ? { reason: t.blocked } : await pass.filtersOf(t);
    let outcome: ReoptimizeOutcome;
    if ("reason" in made) {
      outcome = { ...t, build: null, reason: made.reason, priority: {}, judged: false, adopted: false, lost };
    } else {
      const exclusion = new Set([...pass.excluded, ...claimedByOthers(pass.claims, t.heroUid), ...kept]);
      const solveWith = (filters: SolverFilters) => pass.solve({
        heroUid: t.heroUid, filters, mode: hasScorePriority(filters.priority, pass.cannotCrit?.(t.heroUid) ?? false) ? "score" : "cp",
        exclusion, gemReserved: new Set(), talismanMains: new Map(), talismanBuffs: [], rule: t.rule,
        ...(pass.pick ? { pick: pass.pick(t, filters.priority) } : {}),
      });
      let { build, reason } = await solveWith(made.floored ?? made.filters);
      let chcKept = made.floored != null;
      let chcDropped = false;
      // Lost a piece and nothing keeps 100 %: it can't stay as it is either,
      // so the best outfit left, without the floor (R-157, as R-144).
      if (!build && chcKept && lost.length > 0 && !pass.shouldStop()) {
        ({ build, reason } = await solveWith(made.filters));
        chcKept = false;
        chcDropped = true;
      }
      const solved = {
        ...t, build, reason: !build && chcKept ? chcFloorReason(reason) : reason, priority: { ...made.filters.priority },
        ...(chcKept ? { chcKept } : {}), ...(chcDropped ? { chcDropped } : {}),
      };
      const judged = build != null && (pass.judge ? pass.judge(solved) : true);
      // A preset that lost a piece has no current outfit left to keep; a
      // second preset of an adopted hero can't enter the Worklist.
      const adopted = build != null && !adoptedHeroes.has(t.heroUid) && (judged || lost.length > 0);
      outcome = { ...solved, judged, adopted, lost };
    }
    // What this preset keeps from now on: its new outfit when adopted, else
    // what is left of its current one.
    if (outcome.adopted && outcome.build) {
      adoptedHeroes.add(t.heroUid);
      for (const u of outcome.build.pieceUids.filter((x) => x)) {
        kept.add(u);
        takenBy.set(u, { by: t.presetName || "Unnamed preset", hero: t.heroUid });
      }
    } else {
      for (const u of current) kept.add(u);
    }
    out.push(outcome);
    pass.onDone?.(outcome);
  }
  return out;
}

/** One line of the preview. */
export interface ReoptimizeLine {
  presetNum: number;
  presetName: string;
  heroUid: string;
  rule: PickRule;
  /** The preset's current outfit and the new one, on the rule (Score: with
   *  the priority the preset was solved with). Null = unknown. */
  before: number | null;
  after: number | null;
  /** Pieces of the new outfit the preset doesn't hold today (EE aside). */
  changed: number;
  build: SolveBuild | null;
  reason: string | null;
  /** `judge`'s verdict (`checkedByDefault`) on the new outfit alone. */
  judged: boolean;
  /** The preset's current pieces (EE aside): held when it stays as it is. */
  currentUids: string[];
  /** Their slots' labels (« Weapon »), for « Lost its Weapon to … ». */
  currentLabels: Record<string, string>;
  /** The new outfit's pieces (EE aside), empty without a build. */
  newUids: string[];
  /** Solved with CHC kept at 100 %, and the new outfit's CHC in real rolls
   *  (null without one, or without the floor). */
  chcKept: boolean;
  chcAfter: number | null;
  /** Its 100 % CHC dropped: it lost a piece and no outfit kept it (R-157). */
  chcDropped: boolean;
}

const SLOT_LABEL: Record<string, string> = {
  weapon: "Weapon", accessory: "Accessory", helmet: "Helmet", armor: "Armor", gloves: "Gloves", boots: "Boots", ooparts: "Talisman",
};

/** `ctx` with `heroUid` scored on `priority` (when it has one). */
function scoredContext(ctx: PresetEvalContext, heroUid: string, priority: Priority): PresetEvalContext {
  const hero = ctx.heroes.get(heroUid);
  return hero && hasPriority(priority) ? { ...ctx, heroes: new Map(ctx.heroes).set(heroUid, { ...hero, priority }) } : ctx;
}

/** The value `rule` reads on an evaluation. */
function ruleValue(e: PresetEval | null, rule: PickRule): number | null {
  if (!e) return null;
  return rule === "score" ? e.score : (e.ratings[rule] ?? null);
}

/** The preview line of outcome `o` (`row`: its preset as captured). Both sides
 *  in real rolls, the hero's own EE when the outfit has none. */
export function reoptimizeLine(o: Omit<ReoptimizeOutcome, "adopted" | "lost" | "judged"> & { judged?: boolean }, row: PresetRow | undefined, ctx: PresetEvalContext): ReoptimizeLine {
  const scored = scoredContext(ctx, o.heroUid, o.priority);
  const pieces = row?.presentPieces ?? [];
  const current = pieces.filter((g) => g.slot !== "exclusive");
  const before = ruleValue(evaluatePresetFor(o.heroUid, pieces, scored), o.rule);
  const afterEval = o.build ? evaluateOutfitFor(o.heroUid, o.build.pieceUids, scored, o.build.gemAllocation) : null;
  const after = ruleValue(afterEval, o.rule);
  const chcKept = o.chcKept ?? false;
  const held = new Set(pieces.map((g) => g.uid));
  const slotOf = new Map(ctx.inventory.gear.map((g) => [g.uid, g.slot] as const));
  const changed = o.build ? o.build.pieceUids.filter((u) => u && slotOf.get(u) !== "exclusive" && !held.has(u)).length : 0;
  return {
    presetNum: o.presetNum, presetName: o.presetName, heroUid: o.heroUid, rule: o.rule,
    before, after, changed, build: o.build, reason: o.reason, judged: o.judged ?? false,
    currentUids: current.map((g) => g.uid),
    currentLabels: Object.fromEntries(current.map((g) => [g.uid, SLOT_LABEL[g.slot ?? ""] ?? "piece"])),
    newUids: o.build ? o.build.pieceUids.filter((u) => u && slotOf.get(u) !== "exclusive") : [],
    chcKept, chcAfter: chcKept && afterEval ? afterEval.finalStats.critRate : null, chcDropped: o.chcDropped ?? false,
  };
}

/** Worth adopting: a new outfit that changes something and doesn't do worse
 *  on the rule — the pass's `judge`, and the preview's default tick. */
export function checkedByDefault(line: ReoptimizeLine): boolean {
  if (!line.build || line.changed === 0) return false;
  // Below 100 % CHC: never by default — a lost piece alone adopts it (R-159).
  if (chcFallsShort(line) || line.chcDropped) return false;
  return line.before == null || line.after == null || line.after >= line.before;
}

/** A preset kept at 100 % CHC whose new outfit falls below it in real rolls
 *  (the solve may read projected rolls): it stays as it is. */
export function chcFallsShort(line: Pick<ReoptimizeLine, "chcKept" | "chcAfter">): boolean {
  return line.chcKept && line.chcAfter != null && line.chcAfter < CHC_FLOOR;
}

/** One preview line as the ticks leave it. */
export interface PlanLine {
  /** The tick shown: the player's click, else the default. */
  checked: boolean;
  /** Its outfit goes to the Worklist. */
  applied: boolean;
  /** Checked but left out: it takes a piece a preset before it keeps. */
  conflict: string | null;
  /** Checked but left out: its hero already has a line applied above. */
  sameHero: boolean;
  /** « Lost its Weapon to ‹preset› »: a line applied before it takes a piece
   *  of its current outfit. */
  lostNote: string | null;
}

/** The pass's rules replayed on the ticks, in pass order (R-145): a line's
 *  default tick is `judged`, or a lost piece — to a line before it that is
 *  really applied — when its hero has no line applied yet; the player's
 *  clicks (`overrides`) win. A checked line is applied unless its hero is
 *  already (one Worklist entry per hero) or it takes a piece kept by a line
 *  before it (an applied line's new outfit, or the current outfit of one left
 *  as it is — never a piece of a line after it, R-144). */
export function previewPlan(lines: readonly ReoptimizeLine[], overrides: Readonly<Record<number, boolean>>): { byNum: Map<number, PlanLine>; applied: Set<number> } {
  const held = new Map<string, string>();
  const takenBy = new Map<string, { by: string; hero: string }>();
  const heroes = new Set<string>();
  const byNum = new Map<number, PlanLine>();
  const applied = new Set<number>();
  for (const l of lines) {
    const name = l.presetName || "Unnamed preset";
    // A piece a line of the same hero took stays on that hero: not lost (R-146).
    const lost = l.currentUids.filter((u) => takenBy.has(u) && takenBy.get(u)!.hero !== l.heroUid);
    const lostNote = lost.length > 0
      ? `Lost its ${lost.map((u) => l.currentLabels[u] ?? "piece").join(", ")} to ${[...new Set(lost.map((u) => takenBy.get(u)!.by))].join(", ")}`
      : null;
    const fresh = !heroes.has(l.heroUid);
    const checked = l.build != null && (overrides[l.presetNum] ?? (fresh && (l.judged || lost.length > 0)));
    const conflict = checked && fresh ? (l.newUids.map((u) => held.get(u)).find((n) => n != null) ?? null) : null;
    const isApplied = checked && fresh && conflict == null;
    byNum.set(l.presetNum, { checked, applied: isApplied, conflict, sameHero: checked && !fresh, lostNote });
    if (isApplied) {
      applied.add(l.presetNum);
      heroes.add(l.heroUid);
      for (const u of l.newUids) { held.set(u, name); takenBy.set(u, { by: name, hero: l.heroUid }); }
    } else {
      for (const u of l.currentUids) if (!held.has(u)) held.set(u, name);
    }
  }
  return { byNum, applied };
}

export interface ReoptimizeWorklist {
  /** In pass order. */
  entries: WorklistEntry[];
  /** Lines left out because an earlier checked line queues the same hero
   *  (the Worklist keeps one entry per hero). */
  sameHero: number[];
  /** Lines whose outfit the hero already wears. */
  unchanged: number[];
}

/** The Worklist entries of the checked lines, made the way a team's
 *  « + Worklist » makes them (`teamWorklistFor`). */
export function reoptimizeWorklist(
  lines: readonly ReoptimizeLine[],
  checked: ReadonlySet<number>,
  inventory: Inventory,
  game: GameData | null,
  newId: () => string,
  now: number,
): ReoptimizeWorklist {
  const pieceByUid = new Map<string, GearPiece>(inventory.gear.map((g) => [g.uid, g]));
  const out: ReoptimizeWorklist = { entries: [], sameHero: [], unchanged: [] };
  const heroes = new Set<string>();
  for (const line of lines) {
    const build = line.build;
    if (!build || !checked.has(line.presetNum)) continue;
    const hero = inventory.characters.find((c) => c.uid === line.heroUid);
    if (!hero) continue;
    if (heroes.has(line.heroUid)) { out.sameHero.push(line.presetNum); continue; }
    const diff = diffBuildVsLoadout(build.pieceUids, line.heroUid, pieceByUid);
    const takeOffs = takeOffsOf(build.emptySlots, line.heroUid, pieceByUid);
    const changes = worklistChangesFor(diff, build.gemAllocation, game, takeOffs);
    if (changes.length === 0) { out.unchanged.push(line.presetNum); continue; }
    heroes.add(line.heroUid);
    const meta = game?.characters[String(hero.charId)] ?? null;
    out.entries.push({
      id: newId(),
      heroUid: line.heroUid,
      heroName: displayNameOf(hero, meta ? { nickname: meta.nickname ?? null } : null),
      charId: effectiveCharacter(hero, game?.characters).charId,
      mode: "preset",
      cp: build.cp ?? null,
      upg: diff.filter((d) => d.changed).length + takeOffs.length,
      changes,
      createdAt: now,
    });
  }
  return out;
}
