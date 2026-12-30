/**
 * « Re-optimize presets » (demand 6 of sevih, 16/12): every in-game preset
 * with a reference hero, solved again in a row, as « Optimize
 * preset → » solves one — the outfit's weapon, accessory and Talisman effects
 * required, its sets, the reco's mains, the priority of the outfit and the
 * reco (`presetOptimizePatch`), over the hero's kept Optimizer filters (their
 * stat filters, CHC and SPD included, and their required +15 passives).
 * - A preset the user tuned in the Optimizer is solved with the filters and
 *   priority kept for it (`presetFilters.ts`) instead.
 * - CHC kept (sevih, 16/12 15:44): a preset whose current outfit reaches
 *   100 % CHC in real rolls is solved with CHC ≥ 100 % on top of those
 *   filters (`chcFloorFilters`; not for a hero who can't crit), and its new
 *   outfit is kept only if it still has 100 % in real rolls. A preset that
 *   lost a piece can't stay as it is: with no outfit at 100 %, it is solved
 *   again without the floor (`chcDropped`, R-157).
 * - Rogue's Charm, or a talisman with its effect (sevih, 29/12; `rogueCharm.ts`): a preset that carries one is
 *   solved with that floor even when its outfit is under it today; with no
 *   outfit at 100 %, the best one without the floor, and the window says so.
 *
 * - Minimums (sevih, 20/12; `reoptimizeMins.ts`): one the current outfit
 *   doesn't reach goes down to what it has; with nothing better within them,
 *   the best outfit without them is shown with what it gives up (`missed`).
 * - Chaos (sevih, 29/12): the solve picks the reactor and the module as the
 *   Optimizer does (`chaosPick.ts`), under the same rules as the other pieces;
 *   an outfit applied or kept holds its own. The preset's side counts those it
 *   holds, else the ones the hero wears.
 *
 * - Gems (sevih, 29/12; `lib/storage/presetGems.ts`): the app keeps those of an
 *   applied outfit for its preset (`presetGemsOf`) and counts them on the
 *   preset's side from then on (`savedGems`).
 *
 * - Order: the hero ranks of the reference heroes, then the preset ranks.
 * - Pieces: never the never-use pieces, those an
 *   unapplied Worklist entry claims for another hero, nor those an earlier
 *   preset of the pass keeps, nor those of a better-ranked preset it leaves
 *   out (no reference hero) or comes to later. The other pieces are open, whoever wears them
 *   today: a preset is an outfit, not a loadout (scope "all", as « Build
 *   team »).
 * - Pick: each preset's rule (`pickRule.ts`), its own or the class default of
 *   its hero, among the results the solve kept, read in real rolls.
 * - Step by step (sevih, 16/12 16:01): one preset solved at a time, then the
 *   player decides (`decide`). Apply queues its new outfit in the Worklist
 *   at once and holds its pieces; Skip keeps the preset as it is and holds
 *   what is left of it — so a later preset never takes the pieces of a
 *   preset that stays (R-141). Then the next preset is solved. A preset
 *   whose outfit lost a piece to one applied before it is said so (« Lost
 *   its Weapon to … »), Apply recommended; nothing is adopted for the
 *   player. A second preset of a hero already applied can only be skipped:
 *   the Worklist keeps one entry per hero (R-145). Stop ends the pass; what
 *   was applied stays in the Worklist.
 * - Another weapon, accessory or set (sevih, 29/12): on the preset at hand the
 *   player changes the filters (`asked`) and has it solved again (`retry`),
 *   without leaving the pass. Applied, they become the filters kept for the
 *   preset, unless the player unticks it (`useReoptimizePresets`).
 *
 * Nothing is written to the game: the preset itself is saved again in-game
 * by the player.
 */
import { launchOf } from "../launchBonus.js";
import type { DeclaredBuffs } from "../solver/givenBuffs.js";
import { resolveTarget, type TargetChoice } from "../solver/target.js";
import type { GameData, GearPiece, Inventory } from "@gear-solver/core";
import { effectiveCharacter } from "@gear-solver/core";
import { diffBuildVsLoadout, takeOffsOf } from "../buildDiff.js";
import { displayNameOf } from "../heroes/heroName.js";
import { rankOrder, type PriorityRank } from "../storage/rankPriority.js";
import type { WorklistEntry } from "../storage/worklist.js";
import type { AssociatedGems } from "./associatedGems.js";
import type { PresetGems } from "../storage/presetGems.js";
import type { PresetHeroesMap } from "../storage/presetHeroes.js";
import { worklistChangesFor } from "../worklist/changes.js";
import type { Priority } from "../heroPriority/weights.js";
import { hasPriority } from "../heroPriority/weights.js";
import { solverFiltersReducer, type SolverFilters } from "../solver/builderFilters.js";
import type { RecoFilterPatch } from "../reco/translateReco.js";
import { cloneFilters } from "../storage/heroFilters.js";
import { isPickRule, type PickRule } from "../solver/pickRule.js";
import { hasScorePriority } from "../solver/noCrit.js";
import type { SolveBuild } from "../solver/types.js";
import type { MemberSolver } from "../teams/buildTeam.js";
import { alignToSockets } from "./eeGems.js";
import { borrowedChaos, buildUids, evaluateBuildFor, evaluatePresetFor, presetPiecesFor, withGearIndex, type GemAllocationPick, type PresetEval, type PresetEvalContext } from "./evaluate.js";
import { missedMins, withoutMins, type LoweredMin, type MissedMin } from "./reoptimizeMins.js";
import { presetOutfit, unwearablePieces, type PresetRef, type PresetRow } from "./presetRows.js";
import { withSocketed, type HeldGems } from "./presetGemHolds.js";
import { presetId } from "./presetId.js";
import { CLASSES } from "../gear/overviewStats.js";

/** Preset id (`presetId`, as a string) → its rule (`gs.presets.rules`). Absent = the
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
  /** Solved with the filters kept on this preset (`presetFilters.ts`), its
   *  effects and sets as they were when last used: said on its line (R-200). */
  kept?: true;
  /** The gems the app keeps for this preset (`presetGemsFor`), counted on its
   *  side in place of the socketed ones. */
  savedGems?: GemAllocationPick;
}

/** The hero the pass solves preset `row` for — the one its card shows as the
 *  reference: the stored one, else the unique current wearer (« current
 *  wearer », F1, 16/12); null for a local preset, or no hero in the
 *  roster. */
export function reoptimizeHeroOf(
  row: PresetRow, presetHeroes: PresetHeroesMap, roster: ReadonlySet<string>,
  classOf: (heroUid: string) => string | null = () => null,
): string | null {
  if (row.localId) return null;
  // The current wearer only of the preset's class (sevih, 16/12); a reference
  // picked by hand stays, its line saying why it can't be solved.
  const wearer = row.wearerUids.length === 1 && unwearablePieces(row, classOf(row.wearerUids[0]!)).length === 0 ? row.wearerUids[0]! : null;
  const heroUid = presetHeroes[String(presetId(row.preset))]?.referenceUid ?? wearer;
  return heroUid && roster.has(heroUid) ? heroUid : null;
}

/** Each in-game preset's reference hero (`reoptimizeHeroOf`), by preset id. */
export function presetReferences(rows: readonly PresetRow[], presetHeroes: PresetHeroesMap, inventory: Pick<Inventory, "characters">, game: Pick<GameData, "characters"> | null): Map<number, string> {
  const roster = new Set(inventory.characters.map((c) => c.uid));
  const { classOf } = heroLookups(inventory, game);
  return new Map(rows.flatMap((r) => { const uid = reoptimizeHeroOf(r, presetHeroes, roster, classOf); return uid ? [[presetId(r.preset), uid] as const] : []; }));
}

/** The heroes on more than one in-game preset, reference or associated, by
 *  preset id, with their other presets (sevih, 30/12: a hero belongs on one).
 *  Heroes are told apart by uid: two versions of a character are two heroes. */
export function heroesOnSeveral(rows: readonly PresetRow[], presetHeroes: PresetHeroesMap, references: ReadonlyMap<number, string>): Map<number, Array<{ uid: string; others: PresetRef[] }>> {
  const on = new Map<string, PresetRef[]>();
  const heroesOf = (r: PresetRow) => {
    const id = presetId(r.preset);
    return new Set([references.get(id), ...(presetHeroes[String(id)]?.associatedUids ?? [])].filter((u) => u != null));
  };
  for (const r of rows) for (const uid of heroesOf(r)) on.set(uid, [...(on.get(uid) ?? []), { id: presetId(r.preset), num: r.preset.num, name: r.preset.name }]);
  return new Map(rows.flatMap((r) => {
    const id = presetId(r.preset);
    const several = [...heroesOf(r)].flatMap((uid) => { const others = on.get(uid)!.filter((p) => p.id !== id); return others.length > 0 ? [{ uid, others }] : []; });
    return several.length > 0 ? [[id, several] as const] : [];
  }));
}

/** The heroes on an in-game preset other than `preset`, reference or associated:
 *  not offered as associated on its card (sevih, 30/12). */
export function heroesElsewhere(preset: number, rows: readonly PresetRow[], presetHeroes: PresetHeroesMap, references: ReadonlyMap<number, string>): Set<string> {
  return new Set(rows.map((r) => presetId(r.preset)).filter((id) => id !== preset)
    .flatMap((id) => [references.get(id), ...(presetHeroes[String(id)]?.associatedUids ?? [])]).filter((u) => u != null));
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
  rows: readonly PresetRow[], presetHeroes: PresetHeroesMap, roster: ReadonlySet<string>,
  classOf?: (heroUid: string) => string | null,
): string | null {
  if (rows.some((r) => reoptimizeHeroOf(r, presetHeroes, roster, classOf))) return null;
  return "No preset to re-optimize: pick a reference hero on a preset card";
}

/** The presets the pass solves, in its order: in-game rows (no local preset),
 *  with a reference hero still in the roster (`reoptimizeHeroOf`); by hero
 *  rank, then preset rank, then the in-game order of `rows`. */
export function reoptimizeQueue(input: {
  rows: readonly PresetRow[];
  presetHeroes: PresetHeroesMap;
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
  const out: Array<ReoptimizeTarget & { at: number }> = [];
  input.rows.forEach((row, at) => {
    const heroUid = reoptimizeHeroOf(row, input.presetHeroes, input.roster, input.classOf);
    if (!heroUid) return;
    const rule = storedPresetRule(input.rules, presetId(row.preset)) ?? input.defaultRule(heroUid);
    const blocked = input.classOf ? classMismatchReason(row, input.nameOf?.(heroUid) ?? "This hero", input.classOf(heroUid)) : null;
    out.push({ presetNum: presetId(row.preset), presetName: row.preset.name, heroUid, rule, ...(blocked ? { blocked } : {}), at });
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

/** Pieces an unapplied Worklist entry claims for another hero than `heroUid`. */
export function claimedByOthers(claims: Readonly<Record<string, string>> | undefined, heroUid: string): string[] {
  return Object.entries(claims ?? {}).filter(([, hero]) => hero !== heroUid).map(([uid]) => uid);
}

/** The filters a preset is solved with, before the real rolls: those the user
 *  set on it, as they are (sevih, 17/12), else what « Optimize preset → »
 *  opens on (`patch` over the hero's own). Kept without a priority, they take
 *  the patch's; without a module effect, they ask for the one the outfit has
 *  (`pieces`), or the solve would take the best rank whatever it does.
 *  `patch` asks for the reco: called only when needed. */
export async function presetBaseFilters({ kept, noCrit, pieces = [], own, patch }: {
  kept: SolverFilters | undefined;
  noCrit: boolean;
  pieces?: readonly GearPiece[];
  own: () => SolverFilters;
  patch: () => Promise<RecoFilterPatch>;
}): Promise<SolverFilters> {
  const effect = pieces.find((g) => g.slot === "chaosModule")?.chaosEffect?.effect;
  const base = kept && cloneFilters(kept);
  if (base && effect && !base.chaos?.module.length) base.chaos = { reactor: base.chaos?.reactor ?? [], module: [effect] };
  if (base && hasScorePriority(base.priority, noCrit)) return base;
  const p = await patch();
  return base ? { ...base, priority: { ...p.priority } } : solverFiltersReducer({ ...own(), target: undefined }, { type: "mergePreset", patch: p });
}

/** The filters in real rolls (sevih 16/12: « on compte les stats
 *  d'aujourd'hui »): no reforge projection, no Transistone potential — the
 *  pass solves on what the pieces roll today, as its window judges. */
export function realRollsFilters(filters: SolverFilters): SolverFilters {
  return { ...filters, options: { ...filters.options, reforgeMode: "disable", rerollPotential: false } };
}

/** The build the preset's rule picks among `builds`, each read in real rolls
 *  as the window reads it (`evaluateBuildFor`, Score with `priority`); the
 *  first on a tie or when none can be read. */
export function pickInRealRolls(
  builds: readonly SolveBuild[], heroUid: string, rule: PickRule, priority: Priority, ctx: PresetEvalContext, target?: TargetChoice | null, buffs?: DeclaredBuffs,
): SolveBuild | null {
  if (builds.length === 0) return null;
  // Indexed once for the whole list (R-160), unless the pass already did.
  const scored = scoredContext(withGearIndex(ctx), heroUid, priority, target, buffs);
  let best = builds[0]!;
  let bestValue = Number.NEGATIVE_INFINITY;
  for (const b of builds) {
    const v = ruleValue(evaluateBuildFor(heroUid, b, scored), rule);
    if (v != null && v > bestValue) { best = b; bestValue = v; }
  }
  return best;
}

/** The CHC a preset at 100 % keeps through the pass. */
export const CHC_FLOOR = 100;

/** The filters with CHC ≥ 100 % added when the current outfit has it (real
 *  rolls) and the hero can crit — the hero's own bounds left as they are, a
 *  lower CHC minimum raised. `always`: whatever the current outfit has
 *  (`asksForRogueCharm`). Null when no floor applies. */
export function chcFloorFilters(filters: SolverFilters, currentChc: number | null, cannotCrit: boolean, always = false): SolverFilters | null {
  if (cannotCrit || (!always && (currentChc == null || currentChc < CHC_FLOOR))) return null;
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
  /** The filters it was solved with, before the real rolls, the lowered
   *  minimums and the CHC floor: what the window's editor opens on. Absent when
   *  it wasn't solved. */
  asked?: SolverFilters;
  /** The pieces its solve left out: the Chaos list of the window's editor. */
  leftOut?: ReadonlySet<string>;
  /** Solved again with filters the player changed in the window. */
  edited?: true;
  build: SolveBuild | null;
  reason: string | null;
  priority: Priority;
  /** The boss the preset was solved for (`SolverFilters.target`). */
  target?: TargetChoice;
  /** The buffs in force it was solved with (`SolverFilters.buffs`). */
  buffs?: DeclaredBuffs;
  /** Solved with CHC ≥ 100 %: its current outfit has it (`chcFloorFilters`). */
  chcKept?: boolean;
  /** Its current outfit had 100 % CHC, but it lost a piece, or the player
   *  changed its filters, and no outfit kept 100 %: solved again without the
   *  floor (R-157). */
  chcDropped?: boolean;
  /** Solved with CHC ≥ 100 % for its Rogue's Charm: an outfit has it, or none
   *  does and this one was found without the floor. */
  rogueCharm?: "reached" | "missed";
  /** Its reco couldn't be loaded: solved from its current pieces alone. */
  recoFailed?: boolean;
  /** The minimums brought down to what its current outfit has. */
  lowered?: LoweredMin[];
  /** Nothing better within the minimums: this outfit was found without them,
   *  and doesn't reach these. Shown, never recommended. */
  missed?: MissedMin[];
  /** Pieces of its current outfit a preset applied before it took (uid, that
   *  preset's name): it can't stay as it is (R-144). */
  lost: Array<{ uid: string; by: string }>;
  /** The EE gems of its associated heroes, kept with it once applied. */
  associated?: AssociatedGems[];
  /** Its hero has a preset applied before it: one Worklist entry per hero,
   *  so it can only be skipped, and isn't solved (R-145). */
  sameHero: boolean;
}

/** The player's answer to a solved preset; `retry`: the same preset again, with
 *  these filters (null: its own again). */
export type ReoptimizeDecision = "apply" | "skip" | "stop" | { retry: SolverFilters | null };

/** A preset the player decided on: applied (its new outfit went to the
 *  Worklist, its pieces held) or skipped (it stays as it is). */
export interface ReoptimizeRecord extends ReoptimizeOutcome {
  decision: "apply" | "skip";
}

/** Whether `o` can be applied: a new outfit, its hero not applied yet. */
export function canApply(o: Pick<ReoptimizeOutcome, "build" | "sameHero">): boolean {
  return o.build != null && !o.sameHero;
}

/** A new outfit against the preset's current one. */
export interface OutfitVerdict {
  /** More of the preset's rule than today. */
  better: boolean;
  /** The minimums it doesn't reach. */
  missed: MissedMin[];
}

/** `build` against preset `t`'s outfit today (`pieces`), both in real rolls,
 *  as the window reads them. Unknown values count as better. */
export function judgeOutfit(
  t: Pick<ReoptimizeTarget, "heroUid" | "rule" | "savedGems">, pieces: readonly GearPiece[], build: SolveBuild, filters: SolverFilters, ctx: PresetEvalContext,
): OutfitVerdict {
  const scored = scoredContext(ctx, t.heroUid, filters.priority, filters.target, filters.buffs);
  const now = ruleValue(evaluatePresetFor(t.heroUid, pieces, scored, t.savedGems), t.rule);
  const e = evaluateBuildFor(t.heroUid, build, scored);
  const next = ruleValue(e, t.rule);
  return { better: now == null || next == null || next > now * (1 + 1e-6), missed: missedMins(filters, e) };
}

export interface ReoptimizePass {
  targets: readonly ReoptimizeTarget[];
  /** Pieces every solve leaves out (never-use). */
  excluded: ReadonlySet<string>;
  /** Unapplied Worklist claims (piece uid → hero uid): a solve leaves out
   *  those of the other heroes. */
  claims?: Readonly<Record<string, string>>;
  /** Whether a hero can't crit (`heroCannotCrit`): a priority on crit alone
   *  then counts as none and the preset is solved by CP (R-142). */
  cannotCrit?: (heroUid: string) => boolean;
  /** The player's answer on each solved preset (the window's Apply / Skip /
   *  Stop); « apply » on one that can't be applied counts as « skip ». */
  decide: (o: ReoptimizeOutcome, index: number) => ReoptimizeDecision | Promise<ReoptimizeDecision>;
  /** The current pieces of each preset (`presetOutfit`), by num: what an
   *  earlier preset keeps when it gets no new outfit. */
  presetPieces: ReadonlyMap<number, readonly GearPiece[]>;
  /** The Chaos pieces preset `t` counts though it holds none: its hero's
   *  (`borrowedChaos`). Lost like its own when a preset of another hero takes
   *  them; kept from the other heroes only, since the hero's other presets are
   *  read with them too. */
  borrowed?: (t: ReoptimizeTarget) => readonly GearPiece[];
  /** The pieces kept from preset `t` by the presets ranked above it, but for
   *  those `decided` in the pass: the ones it leaves out, and the ones it comes
   *  to later, since it goes by hero first (R-598). */
  heldAbove?: (t: ReoptimizeTarget, decided: ReadonlySet<number>) => Iterable<string>;
  /** With no outfit: which pieces `filters` ask for are held by another preset
   *  (`heldBy`: uid → its name, null for one of `heldAbove`), when that is why
   *  (`heldReason`, R-601). */
  heldReason?: (t: ReoptimizeTarget, filters: SolverFilters, heldBy: ReadonlyMap<string, string | null>) => string | null;
  /** The gems kept from preset `t`, one id per copy (`presetGemHolds.ts`): those
   *  of the presets `decided` in the pass — the build applied, null for one left
   *  as it is — and of those ranked above it. `filters`: the heroes they exclude
   *  lend none, so what those presets hold there isn't taken off twice. */
  heldGems?: (t: ReoptimizeTarget, decided: ReadonlyMap<number, SolveBuild | null>, filters: SolverFilters) => readonly number[];
  /** The gems of its hero's EE when one of those presets holds it. */
  heldEeGems?: (t: ReoptimizeTarget, decided: ReadonlyMap<number, SolveBuild | null>) => readonly number[] | undefined;
  /** Preset `t` as the presets decided before it leave it: the gems it still has. */
  asLeft?: (t: ReoptimizeTarget, decided: ReadonlyMap<number, SolveBuild | null>) => ReoptimizeTarget;
  /** The filters preset `t` is solved with (the hero's, with the outfit's
   *  patch merged; `edited`: those the player set in the window instead), null
   *  when they can't be made (with the reason). `asked`: the same as the window
   *  edits them. `rogueCharm`: `floored` holds for its Rogue's Charm. */
  filtersOf: (t: ReoptimizeTarget, edited?: SolverFilters) => Promise<{ filters: SolverFilters; floored?: SolverFilters; rogueCharm?: { chcToday: number | null }; lowered?: LoweredMin[]; asked?: SolverFilters; recoFailed?: boolean } | { reason: string }>;
  /** How `build` compares with preset `t` today (`judgeOutfit`). Absent: no
   *  solve without the minimums. */
  judge?: (t: ReoptimizeTarget, build: SolveBuild, filters: SolverFilters) => OutfitVerdict;
  /** How preset `t`'s build is picked among the results, scored with
   *  `priority` (absent: its rule on the solver's ratings, `pickByRule`). */
  pick?: (t: ReoptimizeTarget, priority: Priority, target?: TargetChoice | null, buffs?: DeclaredBuffs) => (builds: readonly SolveBuild[]) => SolveBuild | null;
  /** The EE gems of its associated heroes with the outfit found. */
  associatedGems?: (o: ReoptimizeOutcome, decided: ReadonlyMap<number, SolveBuild | null>) => AssociatedGems[];
  solve: MemberSolver;
  shouldStop: () => boolean;
  onStart?: (t: ReoptimizeTarget, index: number) => void;
  onDone?: (r: ReoptimizeRecord) => void;
}

/** Run the pass; resolves with the presets the player decided on, in order.
 *  Stop (or `shouldStop` during a solve) ends it before the next decision. */
export async function runPresetsReoptimize(pass: ReoptimizePass): Promise<ReoptimizeRecord[]> {
  /** Pieces of the presets decided so far → the preset's name. */
  const kept = new Map<string, string>();
  /** Borrowed Chaos pieces of the presets left as they are → their hero. */
  const keptOnHero = new Map<string, string>();
  /** Pieces of the outfits applied so far → the preset's name and hero. */
  const takenBy = new Map<string, { by: string; hero: string }>();
  /** Heroes applied so far → the preset applied for them (queued in the
   *  Worklist, or already worn: either way one preset per hero, R-163). */
  const appliedHeroes = new Map<string, string>();
  const decided = new Set<number>();
  const builds = new Map<number, SolveBuild | null>();
  const out: ReoptimizeRecord[] = [];
  for (let i = 0; i < pass.targets.length; i++) {
    if (pass.shouldStop()) break;
    const t = pass.asLeft?.(pass.targets[i]!, builds) ?? pass.targets[i]!;
    const heldEeGems = pass.heldEeGems?.(t, builds);
    pass.onStart?.(t, i);
    const current = (pass.presetPieces.get(t.presetNum) ?? []).filter((g) => g.slot !== "exclusive").map((g) => g.uid);
    const borrowed = (pass.borrowed?.(t) ?? []).map((g) => g.uid);
    // A piece another preset of the same hero took stays on that hero: not lost (R-146).
    const lost = [...current, ...borrowed].filter((u) => takenBy.has(u) && takenBy.get(u)!.hero !== t.heroUid).map((uid) => ({ uid, by: takenBy.get(uid)!.by }));
    const queuedFor = appliedHeroes.get(t.heroUid);
    let outcome: ReoptimizeOutcome;
    let answer: ReoptimizeDecision = "stop";
    /** The filters the player set for this preset, solved again with them. */
    let edited: SolverFilters | undefined;
    for (;;) {
      // A hero already applied: only Skip is possible, so no solve (R-145).
      const made = queuedFor != null ? { reason: `Its hero was applied for ${queuedFor}` }
        : t.blocked ? { reason: t.blocked } : await pass.filtersOf(t, edited);
      if ("reason" in made) {
        outcome = { ...t, build: null, reason: made.reason, priority: {}, lost, sameHero: queuedFor != null };
      } else {
        const heldBy = new Map<string, string | null>([...[...(pass.heldAbove?.(t, decided) ?? [])].map((u) => [u, null] as const), ...kept]);
        const exclusion = new Set([...pass.excluded, ...claimedByOthers(pass.claims, t.heroUid), ...heldBy.keys(), ...claimedByOthers(Object.fromEntries(keptOnHero), t.heroUid)]);
        const gemReservedIds = pass.heldGems?.(t, builds, made.filters) ?? [];
        const solveWith = (filters: SolverFilters) => pass.solve({
          heroUid: t.heroUid, filters, mode: hasScorePriority(filters.priority, pass.cannotCrit?.(t.heroUid) ?? false) ? "score" : "cp",
          exclusion, gemReserved: new Set(pass.excluded), ...(gemReservedIds.length > 0 ? { gemReservedIds } : {}), ...(heldEeGems ? { heldEeGems } : {}), talismanMains: new Map(), talismanBuffs: [], rule: t.rule,
          // Its own pieces are always tried: never a worse outfit for want of them.
          ...(current.length > 0 ? { pinned: current } : {}),
          ...(pass.pick ? { pick: pass.pick(t, filters.priority, filters.target, filters.buffs) } : {}),
        });
        let { build, reason, emptySlots } = await solveWith(made.floored ?? made.filters);
        let chcKept = made.floored != null;
        let chcDropped = false;
        // Lost a piece and nothing keeps 100 %: it can't stay as it is either,
        // so the best outfit left, without the floor (R-157, as R-144). With the
        // player's own filters: what they asked for, all the same; for a Rogue's
        // Charm, the best there is.
        const charm = made.floored ? made.rogueCharm : undefined;
        const had100 = !charm || (charm.chcToday ?? 0) >= CHC_FLOOR;
        if (!build && chcKept && (lost.length > 0 || edited || charm) && !pass.shouldStop()) {
          ({ build, reason, emptySlots } = await solveWith(made.filters));
          chcKept = false;
          chcDropped = had100;
        }
        // Nothing better within the minimums: the best outfit without them,
        // when it beats today's, or when today's can't stay (a lost piece). With
        // the player's own filters, only when nothing comes out: another weapon
        // may do worse than today's, and it is the one asked for. The same for a
        // Rogue's Charm that gets its 100 %.
        let missed: MissedMin[] = [];
        const open = pass.judge && !(build && (edited || (chcKept && !had100) || pass.judge(t, build, made.filters).better)) ? withoutMins(made.filters) : null;
        if (pass.judge && open && !pass.shouldStop()) {
          const free = (await solveWith((chcKept ? chcFloorFilters(open, CHC_FLOOR, false) : null) ?? open)).build;
          const verdict = free && pass.judge(t, free, made.filters);
          if (free && verdict && (verdict.better || (!build && (lost.length > 0 || edited)))) {
            build = free;
            reason = null;
            missed = verdict.missed;
          }
        }
        const held = build || pass.shouldStop() ? null : pass.heldReason?.(t, made.filters, heldBy) ?? null;
        // Under the floor, a CHC minimum brought down isn't what counted.
        const lowered = (made.lowered ?? []).filter((m) => !(chcKept && m.kind === "stat" && m.key === "critRate"));
        outcome = {
          ...t, build, reason: held ? `Other presets hold what it asks for — ${held}` : !build && chcKept && !emptySlots?.some((s) => s !== "exclusive") ? chcFloorReason(reason) : reason, priority: { ...made.filters.priority }, ...(made.filters.target ? { target: made.filters.target } : {}), ...(made.filters.buffs ? { buffs: made.filters.buffs } : {}),
          ...(chcKept ? { chcKept } : {}), ...(chcDropped ? { chcDropped } : {}),
          ...(charm ? { rogueCharm: chcKept ? "reached" as const : "missed" as const } : {}),
          ...(lowered.length > 0 ? { lowered } : {}), ...(missed.length > 0 ? { missed } : {}),
          ...(made.recoFailed ? { recoFailed: true } : {}),
          leftOut: exclusion, ...(made.asked ? { asked: made.asked } : {}), ...(edited ? { edited: true as const } : {}),
          lost, sameHero: false,
        };
        const associated = build && !pass.shouldStop() ? pass.associatedGems?.(outcome, builds) ?? [] : [];
        if (associated.length > 0) outcome = { ...outcome, associated };
      }
      if (pass.shouldStop()) break;
      answer = await pass.decide(outcome, i);
      if (typeof answer !== "object") break;
      edited = answer.retry ?? undefined;
      pass.onStart?.(t, i);
    }
    // Stopped: during a solve, or as the answer.
    if (answer === "stop" || typeof answer === "object") break;
    const decision = answer === "apply" && canApply(outcome) ? "apply" : "skip";
    // What this preset keeps from now on: its new outfit when applied, else
    // what is left of its current one.
    const name = t.presetName || "Unnamed preset";
    if (decision === "apply" && outcome.build) {
      appliedHeroes.set(t.heroUid, name);
      for (const u of buildUids(outcome.build)) {
        kept.set(u, name);
        takenBy.set(u, { by: name, hero: t.heroUid });
      }
    } else {
      // A piece already taken stays under the name of the preset that has it.
      for (const u of current) if (!kept.has(u)) kept.set(u, name);
      for (const u of borrowed) keptOnHero.set(u, t.heroUid);
    }
    decided.add(t.presetNum);
    builds.set(t.presetNum, decision === "apply" ? outcome.build : null);
    const record: ReoptimizeRecord = { ...outcome, decision };
    out.push(record);
    pass.onDone?.(record);
  }
  return out;
}

/** One preset as the window reads it. */
export interface ReoptimizeLine {
  presetNum: number;
  presetName: string;
  heroUid: string;
  rule: PickRule;
  /** The preset's current outfit and the new one, on the rule (Score: with
   *  the priority the preset was solved with). Null = unknown. */
  before: number | null;
  after: number | null;
  /** Pieces of the new outfit the preset doesn't hold today (EE aside; a
   *  Chaos piece it takes from its hero counts as held). */
  changed: number;
  /** With no piece changing: the gems the new outfit swaps on the Talisman and
   *  the EE, when they do better on the rule. 0 otherwise. */
  gems: number;
  /** The sockets that change on its associated heroes' EE. */
  associated: number;
  build: SolveBuild | null;
  reason: string | null;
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
  /** Its Rogue's Charm gets the 100 % CHC today's outfit doesn't have: worth
   *  it whatever the rule says. */
  chcGained: boolean;
  /** The new outfit is under some minimums (`ReoptimizeOutcome.missed`). */
  underMins: boolean;
}

const SLOT_LABEL: Record<string, string> = {
  weapon: "Weapon", accessory: "Accessory", helmet: "Helmet", armor: "Armor", gloves: "Gloves", boots: "Boots", ooparts: "Talisman",
  chaosReactor: "Reactor", chaosModule: "Module",
};

/** `ctx` with `heroUid` scored on `priority` (when it has one), their damage
 *  against `choice` (when there is one) and with `buffs` in force. */
export function scoredContext(ctx: PresetEvalContext, heroUid: string, priority: Priority, choice?: TargetChoice | null, buffs?: DeclaredBuffs): PresetEvalContext {
  const own = ctx.heroes.get(heroUid);
  if (!own) return ctx;
  const hero = choice?.form && own.form ? { ...own, ...own.form } : own;
  const target = choice && ctx.game && hero.profile ? resolveTarget(ctx.game, choice, hero.profile, null, buffs) : null;
  if (!target && !buffs && !hasPriority(priority)) return ctx;
  return { ...ctx, heroes: new Map(ctx.heroes).set(heroUid, { ...hero, ...(hasPriority(priority) ? { priority } : {}), ...(buffs ? { buffs } : {}), ...(target ? { target, launch: hero.launchBuffs && launchOf(hero.launchBuffs, hero.profile!, target) } : {}) }) };
}

/** The value `rule` reads on an evaluation. */
export function ruleValue(e: PresetEval | null, rule: PickRule): number | null {
  if (!e) return null;
  return rule === "score" ? e.score : (e.ratings[rule] ?? null);
}

/** `build`'s gems set on its pieces with the fewest swaps (`alignToSockets`),
 *  and how many sockets change — against `saved`, the gems kept for the preset,
 *  where it has some. */
function gemSwaps(build: SolveBuild, pieceOf: (uid: string) => GearPiece | undefined, saved?: GemAllocationPick): { alloc: SolveBuild["gemAllocation"]; swaps: number } {
  let swaps = 0;
  const on = (slot: string, wanted: number[], held?: readonly number[]): number[] => {
    const piece = build.pieceUids.map(pieceOf).find((g) => g?.slot === slot);
    if (!piece) return wanted;
    const socketed = held ?? piece.gemSlots ?? [];
    const aligned = alignToSockets(wanted, socketed);
    swaps += aligned.filter((id, i) => id !== 0 && id !== (socketed[i] ?? 0)).length;
    return aligned;
  };
  return { alloc: { talisman: on("ooparts", build.gemAllocation.talisman, saved?.talisman), ee: on("exclusive", build.gemAllocation.ee, saved?.ee) }, swaps };
}

/** The gems the app keeps for a preset whose `build` is applied, each slot with
 *  its piece; null when the build sets none (gems not counted). Whoever applies
 *  one hands it to `withPresetGems`, gems alone included. */
export function presetGemsOf(build: SolveBuild, inventory: Pick<Inventory, "gear">): PresetGems | null {
  const uids = new Set(build.pieceUids.filter((u) => u));
  const pieces = new Map(inventory.gear.filter((g) => uids.has(g.uid)).map((g) => [g.uid, g] as const));
  const { alloc } = gemSwaps(build, (u) => pieces.get(u));
  const on = (slot: string, wanted: readonly number[], gems: number[]) => {
    const piece = [...pieces.values()].find((g) => g.slot === slot);
    return piece && wanted.some((id) => id) ? { uid: piece.uid, gems } : null;
  };
  const talisman = on("ooparts", build.gemAllocation.talisman, alloc.talisman);
  const ee = on("exclusive", build.gemAllocation.ee, alloc.ee);
  return talisman || ee ? { ...(talisman ? { talisman } : {}), ...(ee ? { ee } : {}) } : null;
}

/** The gems preset `num` holds once `build` is applied for it: the build's, a
 *  socket it leaves empty keeping its own; those socketed when it sets none. */
export function heldByBuild(num: number, build: SolveBuild, inventory: Pick<Inventory, "gear">): HeldGems[] {
  const set = presetGemsOf(build, inventory);
  const uids = new Set(build.pieceUids);
  return inventory.gear.filter((g) => uids.has(g.uid) && (g.slot === "ooparts" || g.slot === "exclusive")).map((g) => {
    const own = g.slot === "ooparts" ? set?.talisman : set?.ee;
    return { preset: num, uid: g.uid, gems: own ? withSocketed(own.gems, g) : [...(g.gemSlots ?? [])] };
  });
}

/** The line of outcome `o` (`row`: its preset as captured). Both sides
 *  in real rolls, the hero's own EE when the outfit has none. */
export function reoptimizeLine(o: Omit<ReoptimizeOutcome, "lost" | "sameHero">, row: PresetRow | undefined, ctx: PresetEvalContext): ReoptimizeLine {
  const scored = scoredContext(ctx, o.heroUid, o.priority, o.target, o.buffs);
  const pieces = row ? presetOutfit(row) : [];
  // The Chaos pieces it takes from its hero included: it can lose them too.
  const current = [...pieces, ...borrowedChaos(o.heroUid, pieces, ctx)].filter((g) => g.slot !== "exclusive");
  const beforeEval = evaluatePresetFor(o.heroUid, pieces, scored, o.savedGems);
  const before = ruleValue(beforeEval, o.rule);
  const afterEval = o.build ? evaluateBuildFor(o.heroUid, o.build, scored) : null;
  const after = ruleValue(afterEval, o.rule);
  const chcKept = o.chcKept ?? false;
  const chcGained = o.rogueCharm === "reached" && beforeEval != null && afterEval != null && beforeEval.finalStats.critRate < CHC_FLOOR && afterEval.finalStats.critRate >= CHC_FLOOR;
  const held = new Set([...pieces, ...presetPiecesFor(o.heroUid, pieces, ctx)].map((g) => g.uid));
  const pieceOf = new Map(ctx.inventory.gear.map((g) => [g.uid, g] as const));
  const slotOf = (u: string) => pieceOf.get(u)?.slot;
  const newUids = o.build ? buildUids(o.build).filter((u) => slotOf(u) !== "exclusive") : [];
  const changed = newUids.filter((u) => !held.has(u)).length;
  const gemsOnly = o.build && changed === 0 && (chcGained || (before != null && after != null && after > before * (1 + 1e-6)));
  return {
    presetNum: o.presetNum, presetName: o.presetName, heroUid: o.heroUid, rule: o.rule,
    before, after, changed, gems: o.build && gemsOnly ? gemSwaps(o.build, (u) => pieceOf.get(u), o.savedGems).swaps : 0,
    associated: o.build ? (o.associated ?? []).reduce((n, a) => n + a.swaps, 0) : 0, build: o.build, reason: o.reason,
    currentUids: current.map((g) => g.uid),
    currentLabels: Object.fromEntries(current.map((g) => [g.uid, SLOT_LABEL[g.slot ?? ""] ?? "piece"])),
    newUids,
    chcKept, chcAfter: chcKept && afterEval ? afterEval.finalStats.critRate : null, chcDropped: o.chcDropped ?? false, chcGained,
    underMins: (o.missed?.length ?? 0) > 0,
  };
}

/** Whether the new outfit changes anything for the preset's reference hero: a
 *  piece, or the gems alone. */
export const changesReference = (line: Pick<ReoptimizeLine, "changed" | "gems">): boolean => line.changed > 0 || line.gems > 0;
/** Or for its associated heroes: their EE gems. */
export const changesSomething = (line: Pick<ReoptimizeLine, "changed" | "gems" | "associated">): boolean => changesReference(line) || line.associated > 0;

/** Worth applying: a new outfit that changes something and doesn't do worse
 *  on the rule — the window then recommends Apply (a lost piece too). */
export function checkedByDefault(line: ReoptimizeLine): boolean {
  // The associated heroes' gems alone: the outfit stays as it is.
  if (line.build && !changesReference(line) && line.associated > 0) return true;
  if (!line.build || !changesSomething(line) || line.underMins) return false;
  // Below 100 % CHC: never by default — a lost piece alone adopts it (R-159).
  if (chcFallsShort(line) || line.chcDropped) return false;
  return line.chcGained || line.before == null || line.after == null || line.after >= line.before;
}

/** A preset kept at 100 % CHC whose new outfit falls below it in real rolls
 *  (the solve may read projected rolls): it stays as it is. */
export function chcFallsShort(line: Pick<ReoptimizeLine, "chcKept" | "chcAfter">): boolean {
  return line.chcKept && line.chcAfter != null && line.chcAfter < CHC_FLOOR;
}

/** « Lost its Weapon to ‹preset› »: the pieces of its current outfit a
 *  preset applied before it took (`lost`), by slot; null when none. */
export function lostNote(lost: ReoptimizeOutcome["lost"], labels: Readonly<Record<string, string>>): string | null {
  if (lost.length === 0) return null;
  return `Lost its ${lost.map((l) => labels[l.uid] ?? "piece").join(", ")} to ${[...new Set(lost.map((l) => l.by))].join(", ")}`;
}

/** The Worklist entry of an applied preset, made the way a team's
 *  « + Worklist » makes one (`teamWorklistFor`); null when the hero already
 *  wears the outfit (or left the roster). `gemsOnly`: the preset keeps its
 *  pieces (`ReoptimizeLine.gems`), so its gems alone are queued (sevih, 20/12),
 *  whatever the hero wears. The Chaos pieces are queued too, unlike a team's or
 *  the Optimizer's: they are part of the preset. */
export function reoptimizeEntry(
  o: Pick<ReoptimizeOutcome, "heroUid" | "build">,
  inventory: Inventory,
  game: GameData | null,
  newId: () => string,
  now: number,
  gemsOnly = false,
): WorklistEntry | null {
  const build = o.build;
  const hero = inventory.characters.find((c) => c.uid === o.heroUid);
  if (!build || !hero) return null;
  const pieceByUid = new Map<string, GearPiece>(inventory.gear.map((g) => [g.uid, g]));
  const diff = diffBuildVsLoadout(buildUids(build), o.heroUid, pieceByUid);
  const takeOffs = gemsOnly ? [] : takeOffsOf(build.emptySlots, o.heroUid, pieceByUid);
  const queued = worklistChangesFor(diff, gemSwaps(build, (u) => pieceByUid.get(u)).alloc, game, takeOffs);
  const changes = gemsOnly ? queued.filter((c) => c.kind === "gem") : queued;
  if (changes.length === 0) return null;
  const meta = game?.characters[String(hero.charId)] ?? null;
  return {
    id: newId(),
    heroUid: o.heroUid,
    heroName: displayNameOf(hero, meta ? { nickname: meta.nickname ?? null } : null),
    charId: effectiveCharacter(hero, game?.characters).charId,
    mode: "preset",
    cp: build.cp ?? null,
    upg: gemsOnly ? 0 : diff.filter((d) => d.changed).length + takeOffs.length,
    changes,
    createdAt: now,
  };
}
