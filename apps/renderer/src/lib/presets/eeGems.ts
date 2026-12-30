/**
 * EE gems per hero of a preset — the outfit is worn as-is (Talisman and its
 * gems included, they are part of the preset), so what a hero can still tune
 * is the gems of their OWN EE. `bestEeGemsFor` picks them like the solver
 * does (`buildGemPool` → `scoreGemPool` → `allocateGemsCapped`), with the
 * pieces fixed: the hero's priority, only the EE's slots to fill.
 *
 * The gems on offer are the preset's, as in « Optimize preset → »: every one but
 * those the presets above it hold (`presetGemHolds.ts`), its own Talisman's and
 * its other heroes' EE ones, nor any on a hero of its « Don't take from… ». An EE a preset above holds keeps its gems. Without
 * the presets' gems (`ctx.presetHolds`): those free in the bag, the hero's own EE
 * ones and those sitting on a Talisman / EE nobody wears, nor the worklist
 * reserves for another hero.
 *
 * An associated hero serves the preset's needs first (`presetNeeds.ts`), even
 * at a lower score.
 *
 * Pure: the screen feeds it the same context as `evaluatePresetFor`.
 */
import type { GearPiece } from "@gear-solver/core";
import { gameRulesOf } from "@gear-solver/core";
import { computeFinalStats, rollGainOnSheet } from "../composeBuild.js";
import { gemDmgGains } from "../solver/engine.js";
import { allocateGemsCapped, allocateGemsServingMins, buildGemPool, gemSlotsOf, lowGemsOn, scoreGemPool, withGems, type GemMinNeed } from "../solver/gems.js";
import { STAT_TO_PRIORITY } from "../statRegistry.js";
import { heldGemIds, heldGemsAgainst, onExcludedHero, type HeldGems } from "./presetGemHolds.js";
import { answered, CHC, needsOfHero, type StatNeed } from "./presetNeeds.js";
import { eeGemOverride, eeOf, evaluatePresetFor, type PresetEvalContext } from "./evaluate.js";

export interface EeGems {
  /** OptionIDs per EE socket, 0 = empty — the `gemAllocation.ee` of a worklist entry. */
  ee: number[];
}

export interface EeGemOptions {
  /** An associated hero's: the preset's reference, whose « Don't take from… »
   *  is the preset's. A « Never use » EE then keeps its gems. */
  referenceUid?: string;
  /** What the preset asks of an associated hero, before its score: the CHC
   *  reached or neared, then as many of the minimums as the EE can reach. */
  needs?: readonly StatNeed[];
  /** The gems kept for the preset's Talisman (absent: as socketed). */
  talisman?: readonly number[];
  /** In a pass: what the EE still has of its gems, and who holds the others —
   *  the presets served before, then this one. */
  socketed?: readonly number[];
  held?: { above: readonly HeldGems[]; own: readonly HeldGems[] };
}

/** The EE gems that give `heroUid` their best score wearing `presetPieces`.
 *  Null when nothing beats the gems as socketed: no priority, no EE or no gem
 *  slot, no gem worth picking, or a pick that scores no higher — with `needs`,
 *  that brings the hero no closer to them, nor scores higher as close. */
export function bestEeGemsFor(heroUid: string, presetPieces: readonly GearPiece[], ctx: PresetEvalContext, presetNum: number | null = null, options: EeGemOptions = {}): EeGems | null {
  const hero = ctx.heroes.get(heroUid);
  const game = ctx.game;
  const ee = eeOf(heroUid, ctx);
  if (!hero || !game || !ee || (options.referenceUid && ctx.excludedPieces?.has(ee.uid))) return null;
  const needs = needsOfHero(options.needs ?? [], hero);
  if (!hero.priority && needs.length === 0) return null;
  const slots = gemSlotsOf(ee, gameRulesOf(game));
  if (slots === 0) return null;

  // The gem pool sees the hero's EE and the free gem-bearing pieces only: the
  // preset's pieces are fixed, every worn piece of another hero is off limits,
  // and the hero's own Talisman comes off when the preset goes on. A free
  // piece reserved for another hero by the worklist counts as theirs.
  const presetUids = new Set(presetPieces.map((p) => p.uid));
  const offLimits = new Set([...(ctx.excludedPieces ?? []), ...(presetNum == null ? presetUids : [])]);
  const excludedHeroes = new Set(ctx.excludedHeroesFor?.(options.referenceUid ?? heroUid, presetNum) ?? []);
  const rules = { heroUid, heroPriority: {}, excludedHeroes, worklistClaims: ctx.worklistClaims, gems: game.gems, ...(ctx.excludedPieces ? { reservedPieceUids: ctx.excludedPieces } : {}) };
  const holds = ctx.presetHolds?.gems;
  const above = options.held?.above ?? (holds ? heldGemsAgainst(holds, ctx.presetHolds!.rank, presetNum) : []);
  const own = options.held?.own ?? (holds ?? []).filter((h) => h.preset === presetNum);
  const counted = holds != null || options.held != null;
  if (presetNum != null && above.some((h) => h.uid === ee.uid)) return null;
  const held = [...above, ...own.filter((h) => !above.some((a) => a.uid === h.uid))].filter((h) => h.uid !== ee.uid);
  // Its own gems under level 6 may stay.
  const pool = withGems(counted ? buildGemPool(ctx.inventory, {
    ...rules, equippedScope: "all", reservedPieceUids: offLimits, reservedIds: heldGemIds(held, ctx.inventory.gear, (g) => offLimits.has(g.uid) || onExcludedHero(g, heroUid, excludedHeroes, ctx.worklistClaims)),
  }) : buildGemPool(
    { ...ctx.inventory, gear: ctx.inventory.gear.filter((g) => g.uid === ee.uid || (!g.equippedBy && !presetUids.has(g.uid))) },
    { ...rules, equippedScope: "none" },
  ), lowGemsOn(ee, ctx.inventory, game.gems));
  if (pool.size === 0) return null;

  // The outfit the gems are weighed on — preset pieces + the hero's EE, in
  // inventory order like `evaluatePresetFor`.
  const outfitUids = new Set([...presetUids, ee.uid]);
  const outfit = ctx.inventory.gear.filter((g) => outfitUids.has(g.uid));
  const scored = scoreGemPool(pool, hero.priority ?? {}, game, {
    sockets: slots,
    fillGain: gemDmgGains(hero.baseline, hero.scaling, outfit, game, hero.dmgStat, hero.dmgSec, hero.noCrit, null, hero.launch),
  });
  // CHC before the EE gems — a crit gem past the cap is wasted (score caps at 100).
  const bare = computeFinalStats(hero.baseline, hero.scaling, outfit, game, eeGemOverride(outfit, [], game));
  const { alloc, delta } = allocateGemsCapped(scored, 0, slots, bare.critRateUncapped ?? bare.critRate);
  const socketed = options.socketed ?? ee.gemSlots ?? [];
  const talisman = options.talisman ? { talisman: options.talisman } : {};
  const read = (gems: readonly number[]) => evaluatePresetFor(heroUid, presetPieces, ctx, { ...talisman, ee: gems });
  const picks = delta ? [alloc.ee] : [];
  if (needs.length > 0) {
    // What is short without the EE's gems. The CHC is served whatever it takes;
    // the others only where the EE can reach them, in every combination.
    const sheet = read(ee.gemSlots?.map(() => 0) ?? []);
    const stats = sheet?.finalStats as unknown as Record<string, number> | undefined;
    const short = needs.flatMap((n): GemMinNeed[] => {
      const shortfall = n.min - (stats?.[n.key] ?? n.min);
      return shortfall > 1e-6 ? [{ stat: n.key, shortfall, gainOf: (g) => rollGainOnSheet(hero.scaling, STAT_TO_PRIORITY[g.stat] ?? g.stat, g.value, g.percent) }] : [];
    });
    // The gain is an estimate: a little under still gets its try.
    const reachable = (m: GemMinNeed) => scored.filter((g) => (STAT_TO_PRIORITY[g.stat] ?? g.stat) === m.stat).map(m.gainOf).sort((x, y) => y - x)
      .slice(0, slots).reduce((sum, v) => sum + v, 0) >= m.shortfall * 0.98;
    const chcNeed = short.filter((m) => m.stat === CHC);
    const sets = short.filter((m) => m.stat !== CHC && reachable(m)).reduce<GemMinNeed[][]>((all, m) => [...all, ...all.map((one) => [...one, m])], [[]]);
    const chc = sheet ? sheet.finalStats.critRateUncapped ?? sheet.finalStats.critRate : 0;
    for (const one of sets) picks.push(allocateGemsServingMins(scored, 0, slots, [...chcNeed, ...one], chc).alloc.ee);
  }
  const serves = new Set(scored.filter((g) => needs.some((n) => n.key === (STAT_TO_PRIORITY[g.stat] ?? g.stat))).map((g) => g.id));
  const rated = (gems: readonly number[]) => { const e = read(gems); return { gems, ...answered(needs, e), score: e?.score ?? null }; };
  const today = rated(socketed);
  let best = today;
  for (const pick of picks) {
    const p = rated(alignToSockets(pick, socketed, options.needs ? (id) => serves.has(id) : undefined));
    const better = Math.abs(p.chcShort - best.chcShort) > 1e-6 ? p.chcShort < best.chcShort : p.met !== best.met ? p.met > best.met
      : p.score != null && best.score != null && p.score > best.score + 1e-9;
    if (better) best = p;
  }
  return best === today ? null : { ee: [...best.gems] };
}

/** One hero on one in-game preset, as `eeGemProposals` reads it. */
export interface EeGemLine {
  preset: number;
  heroUid: string;
  outfit: readonly GearPiece[];
  /** The context the hero's line is scored in. */
  ctx: PresetEvalContext;
  /** The app keeps gems for this EE: none are proposed in their place. */
  kept: boolean;
  /** An associated hero's: what the preset asks, once its reference (a line
   *  before) is offered `reference`, and the Talisman's kept gems. */
  needs?: (reference: EeGems | null) => readonly StatNeed[];
  referenceUid?: string;
  talisman?: readonly number[];
}
export const eeGemLineKey = (preset: number, heroUid: string): string => `${preset}:${heroUid}`;

/** `bestEeGemsFor` on every line, best-ranked preset first: what one is offered
 *  is no longer on offer below (R-608), what it gives back is. */
export function eeGemProposals(lines: readonly EeGemLine[]): Map<string, EeGems | null> {
  const offered = new Map<string, number[]>();
  const key = (h: { preset: number; uid: string }) => `${h.preset}|${h.uid}`;
  const out = new Map<string, EeGems | null>();
  for (const l of lines) {
    const holds = l.ctx.presetHolds;
    const ctx = holds?.gems && offered.size > 0
      ? { ...l.ctx, presetHolds: { ...holds, gems: holds.gems.map((h) => { const gems = offered.get(key(h)); return gems ? { ...h, gems } : h; }) } } : l.ctx;
    const best = l.kept ? null : bestEeGemsFor(l.heroUid, l.outfit, ctx, l.preset, {
      ...(l.referenceUid ? { referenceUid: l.referenceUid } : {}), ...(l.needs ? { needs: l.needs(l.referenceUid ? out.get(eeGemLineKey(l.preset, l.referenceUid)) ?? null : null) } : {}), ...(l.talisman ? { talisman: l.talisman } : {}),
    });
    const ee = best && eeOf(l.heroUid, ctx);
    if (best && ee) offered.set(key({ preset: l.preset, uid: ee.uid }), best.ee);
    out.set(eeGemLineKey(l.preset, l.heroUid), best);
  }
  return out;
}

/** `wanted` reordered so a gem already in a socket stays there (the fewest
 *  worklist lines), the others filling the remaining sockets in pick order. A
 *  socket the pick leaves empty keeps what it holds — the game never removes a
 *  gem by itself, and the worklist doesn't queue a removal. `keep` (an
 *  associated hero's EE, R-614): the empty sockets take the picks first, then
 *  those whose gem it doesn't name; without it, in the sockets' order. */
export function alignToSockets(wanted: readonly number[], socketed: readonly number[], keep?: (id: number) => boolean): number[] {
  const left = new Map<number, number>();
  for (const id of wanted) if (id) left.set(id, (left.get(id) ?? 0) + 1);
  const out = wanted.map(() => 0);
  out.forEach((_, i) => {
    const s = socketed[i] ?? 0;
    const n = s ? left.get(s) ?? 0 : 0;
    if (n > 0) {
      out[i] = s;
      left.set(s, n - 1);
    }
  });
  const rest = wanted.filter((id) => {
    const n = id ? left.get(id) ?? 0 : 0;
    if (n > 0) left.set(id, n - 1);
    return n > 0;
  });
  const open = out.flatMap((id, i) => (id ? [] : [i]));
  if (keep) {
    const cost = (i: number) => { const s = socketed[i] ?? 0; return !s ? 0 : keep(s) ? 2 : 1; };
    open.sort((a, b) => cost(a) - cost(b) || a - b);
  }
  rest.forEach((id, k) => { out[open[k]!] = id; });
  return out.map((id, i) => id || (socketed[i] ?? 0));
}
