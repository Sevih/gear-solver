/**
 * Preset evaluation — how a preset's outfit plays on one hero. The preset's
 * pieces + the hero's OWN current EE (gems as socketed, or the EE gems
 * `bestEeGemsFor` proposes — `eeGems`) and Chaos reactor / module are composed through
 * the same pipeline as the Builds tab (`computeFinalStats`), then rated
 * (`computeCheapRatings`, the hero's skill factors) and scored
 * (`computeScore`, the hero's Builder priority).
 *
 * The comparison point is the hero's best KNOWN outfit: their most recent
 * saved build, else their current gear — scored with the SAME current
 * priority, so the loss compares like with like. Real rolls on both sides: a
 * saved build is recomposed from its pieces as captured (actual rolls and
 * enhance, never its stored stats, projected to the reforge target or
 * Transistone by the solve), with the gems it allocated; a saved build one of
 * whose pieces left the inventory no longer counts (`bestKnownFor`).
 *
 * Pure: the screen builds the context (`heroBases` composes each hero once).
 */
import type { PresetHolds } from "./presetHolds.js";
import { ownEe, ownEes, type EeInventory } from "../heroes/ownEe.js";
import { heroKitOf, type HeroKit } from "../heroKit.js";
import { launchOf, type Launch, type LaunchBuffs } from "../launchBonus.js";
import { sheetBuffsOf, type DeclaredBuffs } from "../solver/givenBuffs.js";
import { heroFightOf, inFight, SINGULARITY_MODE, withTargetCounted, type DamageTarget, type HeroFight, type TargetHeroDef } from "../solver/target.js";
import type { Character, CharacterDef, GameData, GearPiece, Inventory, UserGeasLevels } from "@gear-solver/core";
import { effectiveCharacter, isChaosSlot, resolveStat } from "@gear-solver/core";
import { composeHero } from "../composeHero.js";
import { computeFinalStats, type FinalStats, type FinalStatsBaseline, type GemOverride, type ScalingMap } from "../composeBuild.js";
import { computeCheapRatings, computeScore, type CheapRatings } from "../solver/ratings.js";
import type { DmgRate } from "../dmgRate.js";
import { overcapOf, type Overcap } from "../overcap.js";
import type { SavedBuildsMap } from "../storage/savedBuilds.js";
import { effectivePriority, latestSavedBuild, type PriorityPick, type PrioritySource } from "../heroPriority/weights.js";
import { scorePriority } from "../solver/noCrit.js";
import { calcBattlePower, type CpArgs } from "../solver/cp.js";

/** What the evaluation needs of one hero, composed once per screen render. */
export interface HeroBase {
  uid: string;
  baseline: FinalStatsBaseline;
  scaling: ScalingMap;
  dmgStat: "atk" | "def" | "hp";
  dmgSec?: readonly DmgRate[];
  noCrit: boolean;
  /** Best-skill factor (per-hit ratings) and rotation factor (per-turn ones). */
  skillFactor: number;
  turnFactor: number;
  /** The hero's Builder priority; null when none is set (no score then). */
  priority: Record<string, number> | null;
  /** Where `priority` comes from — the Builder's kept filters for the hero,
   *  or their most recent saved build (`priorityOf`). */
  prioritySource?: PrioritySource;
  /** The hero's constant CP terms (stars, skills, fusion): with them an
   *  evaluation carries the outfit's CP (`calcBattlePower`). */
  cp?: Pick<CpArgs, "showUIStar" | "starPlus" | "skills" | "fused">;
  /** What a target reads of the hero (`resolveTarget`). */
  profile?: TargetHeroDef;
  /** The boss the damage ratings score against (`scoredContext`). */
  target?: DamageTarget;
  /** The buffs in force (`SolverFilters.buffs`). */
  buffs?: DeclaredBuffs;
  /** PEN of the hero's attacks: the buffs they have, and what those bring
   *  against `target` (`launchOf`). */
  launchBuffs?: LaunchBuffs;
  launch?: Launch;
  /** The same once transformed, for a hero who can (`CharacterDef.form`). */
  form?: KitTerms;
}

/** The part of a hero's damage their kit decides. */
type KitTerms = Pick<HeroBase, "dmgSec" | "skillFactor" | "turnFactor" | "profile" | "launchBuffs" | "launch">;

export interface PresetEvalContext {
  inventory: Inventory;
  game: GameData | null;
  heroes: ReadonlyMap<string, HeroBase>;
  savedBuilds: SavedBuildsMap;
  /** pieceUid → claiming heroUid (`worklistClaims`, the Builder's and Builds'
   *  value): a Talisman / EE reserved by an unapplied worklist entry counts as
   *  worn by that hero in the EE gem pool (`bestEeGemsFor`). */
  worklistClaims?: Readonly<Record<string, string>>;
  /** What the in-game presets hold, gems included, for that same pool. */
  presetHolds?: PresetHolds;
  /** The « Never use » pieces: their gems are out of the EE gem pool. */
  excludedPieces?: ReadonlySet<string>;
  /** The heroes a preset's hero takes no gem from (its « Don't take from… »);
   *  preset null: a local one. */
  excludedHeroesFor?: (heroUid: string, presetNum: number | null) => ReadonlySet<string> | undefined;
  /** The inventory's gear by uid (`withGearIndex`): an outfit is then read
   *  without scanning the inventory — Re-optimize presets reads up to
   *  Result count builds per preset (R-160). Absent: scanned. */
  gearIndex?: GearIndex;
}

/** The inventory's gear indexed once: by uid with its inventory position
 *  (the composer is order-sensitive), each hero's own EE and worn Chaos
 *  pieces. */
export interface GearIndex {
  byUid: ReadonlyMap<string, GearPiece>;
  pos: ReadonlyMap<string, number>;
  eeOf: ReadonlyMap<string, GearPiece>;
  chaosOf: ReadonlyMap<string, readonly GearPiece[]>;
}

export function gearIndexOf(inventory: EeInventory): GearIndex {
  const byUid = new Map<string, GearPiece>();
  const pos = new Map<string, number>();
  const chaosOf = new Map<string, GearPiece[]>();
  inventory.gear.forEach((g, i) => {
    byUid.set(g.uid, g);
    pos.set(g.uid, i);
    if (!g.equippedBy) return;
    if (isChaosSlot(g.slot)) chaosOf.set(g.equippedBy, [...(chaosOf.get(g.equippedBy) ?? []), g]);
  });
  return { byUid, pos, eeOf: ownEes(inventory), chaosOf };
}

/** `ctx` with its gear indexed (`gearIndexOf`), once for many reads. */
export function withGearIndex(ctx: PresetEvalContext): PresetEvalContext {
  return ctx.gearIndex ? ctx : { ...ctx, gearIndex: gearIndexOf(ctx.inventory) };
}

export interface PresetEval {
  finalStats: FinalStats;
  ratings: CheapRatings;
  /** Null when the hero has no priority set. */
  score: number | null;
  /** In-game CP of the outfit (its EE and Talisman included); null when the
   *  hero's constant terms are unknown (`HeroBase.cp`). */
  cp?: number | null;
}

export interface BestKnown extends PresetEval {
  /** "saved" = the most recent saved build, "current" = the equipped gear. */
  source: "saved" | "current";
}

/** The CHC the buffs in force add to the sheet. */
const chcDeclared = (hero: HeroBase): number => sheetBuffsOf(hero.buffs)[0]?.value ?? 0;

/** The sheet without that CHC, for the CP. */
function ownSheet(hero: HeroBase, s: FinalStats): FinalStats {
  const chc = chcDeclared(hero);
  return chc ? { ...s, critRate: Math.min(100, Math.max(0, (s.critRateUncapped ?? s.critRate) - chc)) } : s;
}

function rate(hero: HeroBase, { finalStats, pieces }: Composed): PresetEval {
  return {
    finalStats,
    ratings: computeCheapRatings(finalStats, hero.dmgStat, hero.dmgSec, hero.noCrit, hero.skillFactor, hero.turnFactor, hero.target, hero.launch),
    score: hero.priority ? computeScore(finalStats, scorePriority(hero.priority, hero.noCrit)) : null,
    cp: hero.cp
      ? calcBattlePower({
          ...hero.cp, stats: ownSheet(hero, finalStats),
          ee: pieces.find((g) => g.slot === "exclusive") ?? null,
          ooparts: pieces.find((g) => g.slot === "ooparts") ?? null,
        })
      : null,
  };
}

/** An outfit composed: its stats and the pieces they come from. */
interface Composed { finalStats: FinalStats; pieces: readonly GearPiece[] }

/** Compose `pieces` for the hero in inventory order — the order the Builds
 *  tab composes equipped gear in, so a preset identical to the hero's gear
 *  gives the very same stats (the in-game truncations are order-sensitive).
 *  A Chaos slot `uids` leaves empty takes the reactor / module the hero wears
 *  today, like the EE: a preset is read on its 8 regular slots, so every side
 *  of the comparison carries the same Chaos pieces.
 *  `gems` swaps the socketed gems of the slots it lists (`gemAllocationOverride`);
 *  `wornChaos` false: an empty Chaos slot stays empty. */
function composeFor(hero: HeroBase, uids: ReadonlySet<string>, ctx: PresetEvalContext, gems?: GemAllocationPick, wornChaos = true): Composed {
  const { target } = hero;
  const worn = piecesOf(hero.uid, uids, ctx, wornChaos);
  const pieces = target ? worn.map((p) => withTargetCounted(p, target)) : worn;
  const override = gems && ctx.game ? gemAllocationOverride(pieces, gems, ctx.game) : undefined;
  const chc = chcDeclared(hero);
  const baseline = chc ? { ...hero.baseline, chc: hero.baseline.chc + chc } : hero.baseline;
  return { finalStats: computeFinalStats(baseline, inFight(hero.scaling, target, hero.buffs), pieces, ctx.game, override), pieces };
}

/** The outfit's pieces, plus the Chaos pieces the hero wears in a Chaos slot
 *  the outfit leaves empty, in inventory order. */
function scannedPieces(heroUid: string, uids: ReadonlySet<string>, gear: readonly GearPiece[]): GearPiece[] {
  const filled = new Set(gear.filter((g) => uids.has(g.uid) && isChaosSlot(g.slot)).map((g) => g.slot));
  return gear.filter((g) => uids.has(g.uid) || (isChaosSlot(g.slot) && g.equippedBy === heroUid && !filled.has(g.slot)));
}

/** `scannedPieces` read from the index: same pieces, same order. */
function indexedPieces(heroUid: string, uids: ReadonlySet<string>, index: GearIndex): GearPiece[] {
  const out: GearPiece[] = [];
  for (const u of uids) { const g = index.byUid.get(u); if (g) out.push(g); }
  const filled = new Set(out.filter((g) => isChaosSlot(g.slot)).map((g) => g.slot));
  for (const g of index.chaosOf.get(heroUid) ?? []) if (!filled.has(g.slot) && !uids.has(g.uid)) out.push(g);
  return out.sort((a, b) => index.pos.get(a.uid)! - index.pos.get(b.uid)!);
}

/** The hero's own EE: the one they wear, else theirs in the bag (`ownEe`). */
export function eeOf(heroUid: string, ctx: PresetEvalContext): GearPiece | null {
  if (ctx.gearIndex) return ctx.gearIndex.eeOf.get(heroUid) ?? null;
  return ownEe(ctx.inventory, heroUid);
}

/** Gems per gem-bearing slot (OptionIDs, 0 = empty) — a `SolveBuild.gemAllocation`,
 *  or one slot of it. A slot left out keeps the gems socketed on its piece. */
export interface GemAllocationPick {
  talisman?: readonly number[];
  ee?: readonly number[];
}

/** The gem override that puts `alloc`'s gems on the Talisman and the EE. The
 *  composer's override skips the subs of BOTH gem-bearing slots (the solver
 *  re-allocates the two), so a slot `alloc` leaves out has its piece's own subs
 *  — its socketed gems — folded back in. Same buckets as `allocateGems`' delta. */
export function gemAllocationOverride(pieces: readonly GearPiece[], alloc: GemAllocationPick, game: GameData): GemOverride {
  const out: GemOverride = { flat: {}, pct: {} };
  const add = (stat: string, value: number, percent: boolean) => {
    const bucket = percent ? out.pct : out.flat;
    bucket[stat] = (bucket[stat] ?? 0) + value;
  };
  for (const p of pieces) {
    const kept = p.slot === "ooparts" ? !alloc.talisman : p.slot === "exclusive" ? !alloc.ee : false;
    if (kept) for (const s of p.subs) add(s.stat, s.value, s.percent);
  }
  for (const id of [...(alloc.talisman ?? []), ...(alloc.ee ?? [])]) {
    const r = id ? resolveStat(id, 1, game.options) : null;
    if (r) add(r.stat, r.value, r.percent);
  }
  return out;
}

/** The gem override that puts `eeGems` (OptionIDs, 0 = empty) on the EE, the
 *  Talisman's socketed gems — part of the preset — kept. */
export function eeGemOverride(pieces: readonly GearPiece[], eeGems: readonly number[], game: GameData): GemOverride {
  return gemAllocationOverride(pieces, { ee: eeGems }, game);
}

/** The hero wearing the preset's pieces + their own current EE — with the gems
 *  as socketed, or `gems` in their place (an array: the EE's). Null when the hero isn't
 *  composable (missing game data). */
export function evaluatePresetFor(
  heroUid: string,
  presetPieces: readonly GearPiece[],
  ctx: PresetEvalContext,
  gems?: readonly number[] | GemAllocationPick | null,
): PresetEval | null {
  const hero = ctx.heroes.get(heroUid);
  if (!hero) return null;
  const uids = presetUids(heroUid, presetPieces, ctx);
  const pick: GemAllocationPick = !gems ? {} : "length" in gems ? { ee: gems } : gems;
  const ee = eeOf(heroUid, ctx) ? pick.ee : undefined;
  return rate(hero, composeFor(hero, uids, ctx, ee || pick.talisman ? { ...(pick.talisman ? { talisman: pick.talisman } : {}), ...(ee ? { ee } : {}) } : undefined));
}

/** The pieces `evaluatePresetFor` composes: the preset's (its EE aside), the
 *  hero's own EE, the Chaos pieces the hero wears. */
export function presetPiecesFor(heroUid: string, presetPieces: readonly GearPiece[], ctx: PresetEvalContext): GearPiece[] {
  return piecesOf(heroUid, presetUids(heroUid, presetPieces, ctx), ctx);
}

/** The Chaos pieces a preset without its own is read with: those its hero
 *  wears, in the Chaos slots `presetPieces` leaves empty. */
export function borrowedChaos(heroUid: string, presetPieces: readonly GearPiece[], ctx: PresetEvalContext): GearPiece[] {
  const own = new Set(presetPieces.map((p) => p.uid));
  return presetPiecesFor(heroUid, presetPieces, ctx).filter((g) => isChaosSlot(g.slot) && !own.has(g.uid));
}

function piecesOf(heroUid: string, uids: ReadonlySet<string>, ctx: PresetEvalContext, wornChaos = true): GearPiece[] {
  if (!wornChaos) {
    const index = ctx.gearIndex;
    if (!index) return ctx.inventory.gear.filter((g) => uids.has(g.uid));
    return [...uids].flatMap((u) => index.byUid.get(u) ?? []).sort((a, b) => index.pos.get(a.uid)! - index.pos.get(b.uid)!);
  }
  return ctx.gearIndex ? indexedPieces(heroUid, uids, ctx.gearIndex) : scannedPieces(heroUid, uids, ctx.inventory.gear);
}

function presetUids(heroUid: string, presetPieces: readonly GearPiece[], ctx: PresetEvalContext): Set<string> {
  const uids = new Set(presetPieces.filter((p) => p.slot !== "exclusive").map((p) => p.uid));
  const ee = eeOf(heroUid, ctx);
  if (ee) uids.add(ee.uid);
  return uids;
}

function outfitUids(heroUid: string, pieceUids: readonly string[], ctx: PresetEvalContext): Set<string> {
  const uids = new Set(pieceUids.filter((u) => u));
  const owned = ctx.gearIndex
    ? [...uids].map((u) => ctx.gearIndex!.byUid.get(u)).filter((g): g is GearPiece => g != null)
    : ctx.inventory.gear.filter((g) => uids.has(g.uid));
  if (!owned.some((g) => g.slot === "exclusive")) {
    const ee = eeOf(heroUid, ctx);
    if (ee) uids.add(ee.uid);
  }
  return uids;
}

/** A solve's build, its Chaos reactor and module included: it chose them, so a
 *  Chaos slot it leaves empty stays empty. One without `chaosUids` (saved
 *  before them) takes the ones the hero wears. */
type BuildOutfit = { pieceUids: readonly string[]; chaosUids?: readonly string[]; gemAllocation?: GemAllocationPick };

/** Every piece of `build`, its Chaos ones last. */
export const buildUids = (build: BuildOutfit): string[] => [...build.pieceUids, ...(build.chaosUids ?? [])].filter((u) => u);

/** The hero wearing `build` (its EE when it carries one, else the hero's own)
 *  with the gems it allocated, in real rolls — the « after » side of
 *  « Re-optimize presets » (`reoptimize.ts`), weighed against
 *  `evaluatePresetFor`'s « before ». */
export function evaluateBuildFor(heroUid: string, build: BuildOutfit, ctx: PresetEvalContext): PresetEval | null {
  const hero = ctx.heroes.get(heroUid);
  if (!hero) return null;
  const gems = build.gemAllocation;
  const allocated = [...(gems?.talisman ?? []), ...(gems?.ee ?? [])].some((id) => id);
  return rate(hero, composeFor(hero, outfitUids(heroUid, buildUids(build), ctx), ctx, allocated ? gems : undefined, !build.chaosUids));
}

/** The pieces `evaluateBuildFor` composes. */
export function buildPiecesFor(heroUid: string, build: BuildOutfit, ctx: PresetEvalContext): GearPiece[] {
  return piecesOf(heroUid, outfitUids(heroUid, buildUids(build), ctx), ctx, !build.chaosUids);
}

/** The hero's best known outfit, in real rolls like the preset it is weighed
 *  against: their most recent saved build RECOMPOSED from its pieces as
 *  captured today (its stored `finalStats` are projected — reforge target,
 *  Transistone — so never read), with the gems it allocated on the Talisman
 *  and the EE, re-rated and re-scored with the CURRENT priority. A saved build
 *  whose pieces aren't all in the inventory any more (sold, dissolved) no
 *  longer counts: the current gear is, as without a saved build. */
export function bestKnownFor(heroUid: string, ctx: PresetEvalContext): BestKnown | null {
  const hero = ctx.heroes.get(heroUid);
  if (!hero) return null;
  const build = latestSavedBuild(ctx.savedBuilds, heroUid)?.build;
  const savedUids = new Set(build?.pieceUids ?? []);
  const owned = ctx.inventory.gear.filter((g) => savedUids.has(g.uid)).length;
  if (build && savedUids.size > 0 && owned === savedUids.size) {
    // An allocation without a gem is a solve that kept the socketed gems
    // (no gem scored, or a build saved before allocations were stored).
    const alloc = build.gemAllocation;
    const allocated = [...(alloc?.talisman ?? []), ...(alloc?.ee ?? [])].some((id) => id);
    return { ...rate(hero, composeFor(hero, savedUids, ctx, allocated ? alloc : undefined)), source: "saved" };
  }
  const uids = new Set(ctx.inventory.gear.filter((g) => g.equippedBy === heroUid).map((g) => g.uid));
  return { ...rate(hero, composeFor(hero, uids, ctx)), source: "current" };
}

/** `1 − score(preset) / score(best)` — null when either score is unknown or
 *  the best one isn't positive. Negative when the preset beats the best. */
export function presetLoss(presetScore: number | null, bestScore: number | null): number | null {
  if (presetScore == null || bestScore == null || !(bestScore > 0)) return null;
  return 1 - presetScore / bestScore;
}

/** Waste (points over the cap) from which an overcapped hero's line turns to
 *  the warning tone; below it, the badge alone. A model constant, not a
 *  setting. */
export const OVERCAP_WARN_PTS = 10;

export interface PresetOvercap extends Overcap {
  /** Waste of `OVERCAP_WARN_PTS` or more: the line takes the warning tone. */
  warn: boolean;
  /** The proposed EE gems add to the overflow — over by less, or not at all,
   *  with the gems as socketed. */
  fromGems: boolean;
}

/** The capped stats a hero overshoots on a preset (`overcapOf`, the Builds
 *  tab's rule) — `shown` is the evaluation the line displays (with the
 *  proposed EE gems), `socketed` the one with the gems as socketed today
 *  (null when no gem is proposed). */
export function presetOvercap(shown: PresetEval | null, socketed: PresetEval | null): PresetOvercap[] {
  if (!shown) return [];
  const before = socketed ? overcapOf(socketed.finalStats) : null;
  return overcapOf(shown.finalStats).map((o) => ({
    ...o,
    warn: o.waste >= OVERCAP_WARN_PTS,
    fromGems: before != null && o.waste > (before.find((b) => b.key === o.key)?.waste ?? 0),
  }));
}

/** Compose every roster hero once (no gear) — same inputs as the Builds tab
 *  and the Builder. `priorityOf` returns the hero's priority and its source
 *  (`heroPriority/weights.ts`' `priorityOf`). Heroes missing game data are
 *  left out. */
export function heroBases(
  inventory: Inventory,
  game: GameData | null,
  userGeasLevels: UserGeasLevels | null,
  userCodexLevel: number | null,
  priorityOf: (uid: string) => PriorityPick | null,
): Map<string, HeroBase> {
  const out = new Map<string, HeroBase>();
  if (!game?.codexCurve) return out;
  const { eeOf: ees } = gearIndexOf(inventory);
  for (const c of inventory.characters) {
    const base = heroBase(c, ees.get(c.uid) ?? null, game, userGeasLevels, userCodexLevel);
    if (!base) continue;
    const pick = priorityOf(c.uid);
    const priority = effectivePriority(pick?.priority);
    out.set(c.uid, { ...base, priority, ...(priority && pick ? { prioritySource: pick.source } : {}) });
  }
  return out;
}

/** `ee`: the hero's own, worn on every outfit a preset is read on. */
function heroBase(c: Character, ee: GearPiece | null, game: GameData, userGeasLevels: UserGeasLevels | null, userCodexLevel: number | null): Omit<HeroBase, "priority"> | null {
  const meta = effectiveCharacter(c, game.characters).def;
  if (!meta?.ingredients) return null;
  const composed = composeHero(c, meta, game, userGeasLevels, userCodexLevel);
  if (!composed) return null;
  const fight = heroFightOf(game, c, meta, userGeasLevels);
  return {
    uid: c.uid,
    baseline: composed.noGearStats,
    scaling: composed.scaling,
    dmgStat: meta.dmgStat ?? "atk",
    noCrit: meta.noCrit ?? false,
    ...kitTerms(heroKitOf(meta, c, ee, null), fight),
    ...(meta.form ? { form: kitTerms(heroKitOf(meta, c, ee, TRANSFORMED), fight) } : {}),
    ...cpTermsOf(c, meta),
  };
}

const TRANSFORMED = { mode: SINGULARITY_MODE, boss: "", form: true } as const;

/** What the damage ratings of a hero read of `kit`. */
function kitTerms({ def, dmgSec, launchBuffs, dmgSkill }: HeroKit, fight: HeroFight): KitTerms {
  return {
    dmgSec, launchBuffs, skillFactor: dmgSkill.factor, turnFactor: dmgSkill.turn.factor,
    profile: { element: def.element, cls: def.cls, bestSkill: def.bestSkill, rotation: def.rotation, attackRange: def.attackRange, ...fight },
    launch: launchOf(launchBuffs, def),
  };
}

/** The hero's constant CP terms, as the Heroes cards read them (none without
 *  the transcendence row of their stars). */
function cpTermsOf(c: Character, meta: CharacterDef): Pick<HeroBase, "cp"> {
  const trans = meta.ingredients?.transcendByStar?.[String(c.stars)] ?? null;
  if (!trans) return {};
  return { cp: { showUIStar: trans.showUIStar ?? 0, starPlus: trans.starPlus ?? 0, skills: c.skills, fused: c.fusionCharId !== 0 } };
}
