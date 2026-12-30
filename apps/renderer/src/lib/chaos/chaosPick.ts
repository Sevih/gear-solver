/**
 * The Chaos reactor and module a solve puts on the hero (client 1.4.23). Pure:
 * the engine (`precomputeContext`) passes the available pieces and an
 * objective, and every build of the solve carries the pair picked here.
 *
 * Reactor:
 *   - with the reco's line tiers (`ChaosPrefs.reactor`): the reactor whose
 *     lines best fill the tiers — Σ tier weight (3, 2, then 1, as the substat
 *     tiers, counted over the lines some candidate carries) × the line's value
 *     over the best value of that line among the candidates; ELEM lines count here (the reco asks for them), though they
 *     apply in battle only;
 *   - without: the reactor that gives the best objective (the solve's
 *     priority score, or the CP; for a hero built for damage against a
 *     target, that damage, Astral Prisms and ELEM lines counted) on the
 *     hero's equipped build.
 * Module (sevih, 11/12): with the reco's effects, the first one the hero owns
 * on a module of their class, at its best level owned; without, the module
 * of best level whatever its effect. Level 1 is the strongest. Against a
 * target, when some add damage, the one that does the most on the hero's
 * equipped build; else the prisms decide between two of one level.
 *
 * A solve that finds nothing under its Mins is tried again with another reactor
 * (`reactorForMins`, by the orchestrator).
 *
 * Ties keep the worn piece (no needless swap), then the lower uid.
 */
import { isChaosSlot, type GearPiece } from "@gear-solver/core";
import { isLowerPriority, type HeroPriority } from "../storage/heroPriority.js";
import { presetBlockedUids, type PresetHolds } from "../presets/presetHolds.js";
import { tokenOfLine, type ChaosPrefs } from "./chaosPrefs.js";

/** The account's rules on whose pieces a solve may take. */
export interface OwnerScope {
  heroUid: string;
  /** `options.equippedScope`; absent = "all". */
  equippedScope?: "none" | "lower" | "all";
  heroPriority?: HeroPriority;
  excludedHeroes: Iterable<string>;
  /** pieceUid → the hero whose queued Worklist build claims it. */
  worklistClaims?: Record<string, string>;
}

/** Whether a piece may be taken from whoever wears it, or claimed it on the
 *  Worklist: free and own pieces always, another hero's by the scope, never an
 *  excluded hero's. */
export function ownerGate({ heroUid, equippedScope = "all", heroPriority = {}, excludedHeroes, worklistClaims = {} }: OwnerScope): (g: GearPiece) => boolean {
  const excluded = new Set(excludedHeroes);
  return (g) => {
    const owner = worklistClaims[g.uid] ?? g.equippedBy;
    if (!owner || owner === heroUid) return true;
    if (equippedScope === "none") return false;
    if (equippedScope === "lower" && !isLowerPriority(heroPriority, owner, heroUid)) return false;
    return !excluded.has(owner);
  };
}

/** The Chaos reactors and modules a solve may put on the hero — the solve's
 *  candidates and what the Chaos panel shows the best rank of: not excluded,
 *  not held by a preset ranked above the one optimized, the owner's rule, the
 *  module's class. */
export function availableChaos(gear: readonly GearPiece[], scope: OwnerScope & {
  heroClass: string | null;
  excludedPieceUids?: Iterable<string>;
  presetHolds?: PresetHolds;
  targetPresetNum?: number | null;
}): GearPiece[] {
  const excluded = new Set(scope.excludedPieceUids ?? []);
  const blocked = presetBlockedUids(scope.presetHolds, scope.targetPresetNum);
  const ownerAllowed = ownerGate(scope);
  return gear.filter((g) => isChaosSlot(g.slot) && !excluded.has(g.uid) && !blocked.has(g.uid) && ownerAllowed(g)
    && !(scope.heroClass && g.classLimit && g.classLimit !== scope.heroClass));
}

/** The reactor of a search run again because the Mins let no build through
 *  (GS-4): the worn one, or the one that leaves the least of the Mins missing
 *  (`sheetOf`: the hero's sheet with it), then gives the most of their stats.
 *  `picked` when that one gives more of none of them: no use trying it. */
export function reactorForMins(by: "worn" | "best", picked: GearPiece, reactors: readonly GearPiece[], heroUid: string, mins: ReadonlyArray<{ key: string; min: number }>, sheetOf: (r: GearPiece) => Record<string, number>): GearPiece {
  const of = (r: GearPiece) => { const s = sheetOf(r); return mins.map(({ key }) => s[key] ?? 0); };
  const ratio = (v: number, min: number) => v / Math.max(1, Math.abs(min));
  const missing = (r: GearPiece) => of(r).reduce((n, v, i) => n + ratio(Math.max(0, mins[i]!.min - v), mins[i]!.min), 0);
  const given = (r: GearPiece) => of(r).reduce((n, v, i) => n + ratio(v, mins[i]!.min), 0);
  let other: GearPiece | null | undefined;
  if (by === "worn") other = reactors.find((r) => r.equippedBy === heroUid);
  else {
    const least = Math.min(...reactors.map(missing));
    other = bestBy(reactors.filter((r) => missing(r) <= least + 1e-9), given, heroUid);
  }
  if (!other) return picked;
  const [a, b] = [of(other), of(picked)];
  return a.some((v, i) => v > b[i]! + 1e-9) ? other : picked;
}

/** Tier rank → weight, as `translateReco`'s substat tiers. */
function tierWeight(i: number): number {
  return i <= 0 ? 3 : i === 1 ? 2 : 1;
}

/** Ordering helper: the higher `a`, the earlier; ties → worn, then uid. */
function bestBy<T extends GearPiece>(list: readonly T[], value: (p: T) => number, heroUid: string): T | null {
  let best: T | null = null;
  let bestValue = -Infinity;
  for (const p of list) {
    const v = value(p);
    if (best == null || v > bestValue + 1e-9
      || (Math.abs(v - bestValue) <= 1e-9 && (
        (p.equippedBy === heroUid && best.equippedBy !== heroUid)
        || ((p.equippedBy === heroUid) === (best.equippedBy === heroUid) && p.uid < best.uid)))) {
      best = p;
      bestValue = v;
    }
  }
  return best;
}

/** The reco's tier score of each reactor, its lines over the best value of
 *  each line among `reactors`. */
export function reactorTierScores(reactors: readonly GearPiece[], tiers: readonly (readonly string[])[]): Map<string, number> {
  const best = new Map<string, number>();
  for (const r of reactors) {
    for (const m of r.main) {
      const t = tokenOfLine(m);
      best.set(t, Math.max(best.get(t) ?? 0, m.value));
    }
  }
  // A line no candidate carries takes no place (R-149): the tiers are counted
  // over the lines there are, as the Chaos panel numbers them.
  const held = tiers.map((t) => t.filter((x) => (best.get(x) ?? 0) > 0)).filter((t) => t.length > 0);
  const weightOf = new Map<string, number>();
  held.forEach((tier, i) => {
    for (const t of tier) if (!weightOf.has(t)) weightOf.set(t, tierWeight(i));
  });
  const out = new Map<string, number>();
  for (const r of reactors) {
    let s = 0;
    for (const m of r.main) {
      const t = tokenOfLine(m);
      const w = weightOf.get(t);
      const top = best.get(t) ?? 0;
      if (w && top > 0) s += w * (m.value / top);
    }
    out.set(r.uid, s);
  }
  return out;
}

/** A module's rank (1 = SSS, the strongest): its effect's `grade`, the level
 *  when the table doesn't carry it (a Rare's level 1 is rank A, so the level
 *  alone puts it level with a Unique's level 1); Infinity without effect read. */
function rankOf(p: GearPiece): number {
  return p.chaosEffect?.grade ?? p.chaosEffect?.level ?? Infinity;
}

export interface ChaosPickInput {
  /** The reactors / modules the hero may wear (availability already applied:
   *  exclusions, owner scope, the module's class). */
  candidates: readonly GearPiece[];
  heroUid: string;
  prefs: ChaosPrefs | undefined;
  /** The objective (higher is better) of the hero's equipped build with this
   *  reactor in place of the worn one — read without reactor tiers, and to
   *  break a tie between them. */
  reactorObjective: (reactor: GearPiece) => number;
  /** The reactor to wear in place of the one picked, among the reactors; absent
   *  → that one. The module then goes with it. */
  instead?: (picked: GearPiece, reactors: readonly GearPiece[]) => GearPiece;
  /** The same of a module, worn with the reactor picked; absent without a target. */
  moduleObjective?: (module: GearPiece, reactor: GearPiece | undefined) => number;
}

/** The effects asked for of `module` aren't there: `other` = it has none of them,
 *  `none` = no module was free at all; null when it has one, or none is asked
 *  for. Every module with one is held by a preset above, kept out or not owned
 *  (R-600, R-602). */
export type ModuleMissed = "other" | "none";
export const moduleEffectMissed = (prefs: ChaosPrefs | undefined, module: Pick<GearPiece, "chaosEffect"> | undefined): ModuleMissed | null =>
  !prefs?.module.length || (module && prefs.module.includes(module.chaosEffect?.effect ?? "")) ? null : module ? "other" : "none";

/** What the results and the « Re-optimize presets » window say of it. */
export const MODULE_MISSED_NOTE: Readonly<Record<ModuleMissed, string>> = {
  other: "No free module has the effect asked for: another one was taken",
  none: "No module is free: none is counted",
};

/** The reactor and the module to wear (each absent when none is available),
 *  reactor first. */
export function pickChaos({ candidates, heroUid, prefs, reactorObjective, instead, moduleObjective }: ChaosPickInput): GearPiece[] {
  const reactors = candidates.filter((p) => p.slot === "chaosReactor");
  const modules = candidates.filter((p) => p.slot === "chaosModule");
  const out: GearPiece[] = [];

  if (reactors.length > 0) {
    const tiers = (prefs?.reactor ?? []).filter((t) => t.length > 0);
    let reactor: GearPiece | null;
    if (tiers.length > 0) {
      const scores = reactorTierScores(reactors, tiers);
      const top = Math.max(...reactors.map((r) => scores.get(r.uid) ?? 0));
      // The objective breaks a tie between the reactors filling the tiers best.
      const tied = reactors.filter((r) => Math.abs((scores.get(r.uid) ?? 0) - top) <= 1e-9);
      reactor = tied.length === 1 ? tied[0]! : bestBy(tied, reactorObjective, heroUid);
    } else {
      reactor = bestBy(reactors, reactorObjective, heroUid);
    }
    if (reactor) out.push(instead ? instead(reactor, reactors) : reactor);
  }

  if (modules.length > 0) {
    let pool: GearPiece[] = modules;
    for (const effect of prefs?.module ?? []) {
      const carrying = modules.filter((m) => m.chaosEffect?.effect === effect);
      if (carrying.length > 0) { pool = carrying; break; }
    }
    const rank = Math.min(...pool.map(rankOf));
    // A pool with effects that add damage goes by the damage, whatever the rank.
    const byDamage = pool.some((m) => m.chaosEffect?.dmg);
    const module = moduleObjective
      ? bestBy(byDamage ? pool : pool.filter((m) => rankOf(m) === rank), (m) => moduleObjective(m, out[0]), heroUid)
      : bestBy(pool, (m) => -rankOf(m), heroUid);
    if (module) out.push(module);
  }
  return out;
}
