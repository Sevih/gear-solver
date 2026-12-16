/**
 * « Re-optimize presets » (demand 6 of sevih, 16/12): every in-game preset
 * with a reference hero, unlocked, solved again in a row, as « Optimize
 * preset → » solves one — the outfit's weapon, accessory and Talisman effects
 * required, its sets, the reco's mains, the priority of the outfit and the
 * reco (`presetOptimizePatch`), over the hero's kept Optimizer filters (their
 * stat filters, CHC and SPD included, and their required +15 passives).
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
 *   (R-144).
 *
 * The pass only computes: the screen shows a preview (before → after on the
 * rule, pieces changed, checked = adopted) and « Apply » queues the checked
 * outfits in the Worklist, one entry per hero, minus a line that takes a piece
 * of a preset left as it is that comes BEFORE it in the pass (`applyPlan`). Nothing is written to the game: the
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
import { evaluateOutfitFor, evaluatePresetFor, type PresetEval, type PresetEvalContext } from "./evaluate.js";
import type { PresetRow } from "./presetRows.js";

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
}

/** The presets the pass solves, in its order: in-game rows (no local preset),
 *  with a reference hero still in the roster, not locked; by hero rank, then
 *  preset rank, then the in-game order of `rows`. */
export function reoptimizeQueue(input: {
  rows: readonly PresetRow[];
  presetHeroes: PresetHeroesMap;
  locked: readonly number[];
  heroPriority: PriorityRank;
  presetRank: PriorityRank;
  roster: ReadonlySet<string>;
  rules: PresetRules;
  defaultRule: (heroUid: string) => PickRule;
}): ReoptimizeTarget[] {
  const locked = new Set(input.locked);
  const out: Array<ReoptimizeTarget & { at: number }> = [];
  input.rows.forEach((row, at) => {
    if (row.localId || locked.has(row.preset.num)) return;
    const heroUid = input.presetHeroes[String(row.preset.num)]?.referenceUid ?? null;
    if (!heroUid || !input.roster.has(heroUid)) return;
    const rule = storedPresetRule(input.rules, row.preset.num) ?? input.defaultRule(heroUid);
    out.push({ presetNum: row.preset.num, presetName: row.preset.name, heroUid, rule, at });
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

/** One preset solved: its new outfit, or none and why; the priority it was
 *  scored with (the outfit's and the reco's). */
export interface ReoptimizeOutcome extends ReoptimizeTarget {
  build: SolveBuild | null;
  reason: string | null;
  priority: Priority;
  /** The pass kept the new outfit for this preset (`judge`, or forced by a
   *  lost piece); false = the preset stays as it is, its current pieces held
   *  for the presets after. */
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
  judge?: (o: Omit<ReoptimizeOutcome, "adopted" | "lost">) => boolean;
  /** The current pieces of each preset (`presentPieces`), by num: what an
   *  earlier preset keeps when it gets no new outfit. */
  presetPieces: ReadonlyMap<number, readonly GearPiece[]>;
  /** The filters preset `t` is solved with (the hero's, with the outfit's
   *  patch merged), null when they can't be made (with the reason). */
  filtersOf: (t: ReoptimizeTarget) => Promise<{ filters: SolverFilters } | { reason: string }>;
  solve: MemberSolver;
  shouldStop: () => boolean;
  onStart?: (t: ReoptimizeTarget, index: number) => void;
  onDone?: (o: ReoptimizeOutcome) => void;
}

/** Run the pass; resolves with the outcomes of the presets it reached. */
export async function runPresetsReoptimize(pass: ReoptimizePass): Promise<ReoptimizeOutcome[]> {
  const kept = new Set<string>();
  /** Pieces of the outfits adopted so far → the preset's name. */
  const takenBy = new Map<string, string>();
  const out: ReoptimizeOutcome[] = [];
  for (let i = 0; i < pass.targets.length; i++) {
    if (pass.shouldStop()) break;
    const t = pass.targets[i]!;
    pass.onStart?.(t, i);
    const current = (pass.presetPieces.get(t.presetNum) ?? []).filter((g) => g.slot !== "exclusive").map((g) => g.uid);
    const lost = current.filter((u) => takenBy.has(u)).map((uid) => ({ uid, by: takenBy.get(uid)! }));
    const made = await pass.filtersOf(t);
    let outcome: ReoptimizeOutcome;
    if ("reason" in made) {
      outcome = { ...t, build: null, reason: made.reason, priority: {}, adopted: false, lost };
    } else {
      const exclusion = new Set([...pass.excluded, ...claimedByOthers(pass.claims, t.heroUid), ...kept]);
      const { build, reason } = await pass.solve({
        heroUid: t.heroUid, filters: made.filters, mode: hasScorePriority(made.filters.priority, pass.cannotCrit?.(t.heroUid) ?? false) ? "score" : "cp",
        exclusion, gemReserved: new Set(), talismanMains: new Map(), talismanBuffs: [], rule: t.rule,
      });
      const solved = { ...t, build, reason, priority: { ...made.filters.priority } };
      // A preset that lost a piece has no current outfit left to keep.
      outcome = { ...solved, adopted: build != null && (lost.length > 0 || (pass.judge ? pass.judge(solved) : true)), lost };
    }
    // What this preset keeps from now on: its new outfit when adopted, else
    // what is left of its current one.
    if (outcome.adopted && outcome.build) {
      for (const u of outcome.build.pieceUids.filter((x) => x)) {
        kept.add(u);
        takenBy.set(u, t.presetName || "Unnamed preset");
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
  /** The pass kept the new outfit (the preview's default tick). */
  adopted: boolean;
  /** The preset's current pieces (EE aside): held when it stays as it is. */
  currentUids: string[];
  /** The new outfit's pieces (EE aside), empty without a build. */
  newUids: string[];
  /** « Lost its Weapon to ‹preset› », when a preset adopted before it took a
   *  piece of its current outfit (R-144); null otherwise. */
  lostNote: string | null;
}

const SLOT_LABEL: Record<string, string> = {
  weapon: "Weapon", accessory: "Accessory", helmet: "Helmet", armor: "Armor", gloves: "Gloves", boots: "Boots", ooparts: "Talisman",
};

/** The value `rule` reads on an evaluation. */
function ruleValue(e: PresetEval | null, rule: PickRule): number | null {
  if (!e) return null;
  return rule === "score" ? e.score : (e.ratings[rule] ?? null);
}

/** The preview line of outcome `o` (`row`: its preset as captured). Both sides
 *  in real rolls, the hero's own EE when the outfit has none. */
export function reoptimizeLine(o: Omit<ReoptimizeOutcome, "adopted" | "lost"> & { adopted?: boolean; lost?: ReoptimizeOutcome["lost"] }, row: PresetRow | undefined, ctx: PresetEvalContext): ReoptimizeLine {
  const hero = ctx.heroes.get(o.heroUid);
  const scored: PresetEvalContext = hero && hasPriority(o.priority)
    ? { ...ctx, heroes: new Map(ctx.heroes).set(o.heroUid, { ...hero, priority: o.priority }) }
    : ctx;
  const pieces = row?.presentPieces ?? [];
  const before = ruleValue(evaluatePresetFor(o.heroUid, pieces, scored), o.rule);
  const after = o.build ? ruleValue(evaluateOutfitFor(o.heroUid, o.build.pieceUids, scored, o.build.gemAllocation), o.rule) : null;
  const held = new Set(pieces.map((g) => g.uid));
  const slotOf = new Map(ctx.inventory.gear.map((g) => [g.uid, g.slot] as const));
  const changed = o.build ? o.build.pieceUids.filter((u) => u && slotOf.get(u) !== "exclusive" && !held.has(u)).length : 0;
  return {
    presetNum: o.presetNum, presetName: o.presetName, heroUid: o.heroUid, rule: o.rule,
    before, after, changed, build: o.build, reason: o.reason, adopted: o.adopted ?? false,
    currentUids: pieces.filter((g) => g.slot !== "exclusive").map((g) => g.uid),
    newUids: o.build ? o.build.pieceUids.filter((u) => u && slotOf.get(u) !== "exclusive") : [],
    lostNote: o.lost && o.lost.length > 0
      ? `Lost its ${o.lost.map((l) => SLOT_LABEL[slotOf.get(l.uid) ?? ""] ?? "piece").join(", ")} to ${[...new Set(o.lost.map((l) => l.by))].join(", ")}`
      : null,
  };
}

/** Worth adopting: a new outfit that changes something and doesn't do worse
 *  on the rule — the pass's `judge`, hence the preview's default tick. */
export function checkedByDefault(line: ReoptimizeLine): boolean {
  if (!line.build || line.changed === 0) return false;
  return line.before == null || line.after == null || line.after >= line.before;
}

/** What « Apply » queues among the checked lines: in pass order, a checked
 *  line whose new outfit takes a piece held by a preset BEFORE it that stays
 *  as it is (unchecked, without a build, or itself left out), or one a checked
 *  line before it takes, is left out — named with the preset it collides
 *  with. Repeated until nothing changes (a line left out holds its current
 *  pieces from the lines after it). */
export function applyPlan(lines: readonly ReoptimizeLine[], checked: ReadonlySet<number>): { applied: Set<number>; conflicts: Map<number, string> } {
  const conflicts = new Map<number, string>();
  const nameOf = (l: ReoptimizeLine) => l.presetName || "Unnamed preset";
  const isCandidate = (l: ReoptimizeLine) => l.build != null && checked.has(l.presetNum);
  for (;;) {
    const applied = new Set(lines.filter((l) => isCandidate(l) && !conflicts.has(l.presetNum)).map((l) => l.presetNum));
    // In pass order: a preset left as it is holds its pieces from the lines
    // after it only — one before it, of a better-ranked hero, takes them
    // (R-144); an applied line holds its new pieces from the lines after it.
    const held = new Map<string, string>();
    let hit: { num: number; with: string } | null = null;
    for (const l of lines) {
      if (!applied.has(l.presetNum)) {
        for (const u of l.currentUids) if (!held.has(u)) held.set(u, nameOf(l));
        continue;
      }
      const other = l.newUids.map((u) => held.get(u)).find((n) => n != null);
      if (other != null) { hit = { num: l.presetNum, with: other }; break; }
      for (const u of l.newUids) held.set(u, nameOf(l));
    }
    if (!hit) return { applied, conflicts };
    conflicts.set(hit.num, hit.with);
  }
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
