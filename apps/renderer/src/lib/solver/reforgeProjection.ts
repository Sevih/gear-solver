/**
 * Reforge projection: the state a pool piece is scored in (`ReforgeMode`), its
 * own ceiling (`pieceReforgePlan`), the "Maxed only" floor and the substat
 * ticks spent to get there (`simulateReforges`). Read by the solver for its
 * pools and by the gear cards, which show the same projected piece.
 */
import type { GameData, GearPiece, ReforgeCeiling, RolledStat } from "@gear-solver/core";
import { DEFAULT_RULES, gameRulesOf, isChaosSlot, projectMainToCeiling, type GameRules } from "@gear-solver/core";
import { computeFinalStats, computeFinalStatsPlusRoll, type FinalStats, type FinalStatsBaseline, type ScalingMap } from "../composeBuild.js";
import { ROLL_NORMS, STAT_TO_PRIORITY } from "./ratings.js";
import { applyRerollPotential } from "./reroll.js";
import { hasPriority } from "../heroPriority/weights.js";

/** Reforge-mode preview: how aggressively to project each pool piece toward
 *  an endgame ceiling before scoring. `disable` keeps pieces as captured; the
 *  others project main stats + substat reforge ticks toward a 6★ endgame, each
 *  piece stopping at its own ceiling (`pieceReforgePlan`):
 *   - `classic`    → +10, NOT ascended, 6 reforge ticks            (label "+10R6")
 *   - `ascended10` → +10, ascended for the reforges only, 9 ticks  (label "+10R9")
 *   - `ascended`   → +15 full Singularity, 9 ticks + passive       (label "+15R9")
 *  Ascending (50 chips) grants +3 reforges (R6→R9) and unlocks +10→+15 — nothing
 *  else. The Singularity passive (DMG± on weapon/acc vs armor) AND the +11→+15
 *  main-stat steps unlock ONLY at +15. So `ascended10` is `classic`'s exact
 *  ceiling (+10 main stat) with 3 extra reforges and NO passive — the
 *  cost-conscious endgame that skips the steep +10→+15 enhancement (chips at
 *  90/80/70/60/40%). Only `ascended` (+15) adds the steps + passive on top.
 *  A piece that can't ascend (under 6★, or a 6★ that isn't `unique`) stops at
 *  +10 with its own reforge count and no passive, whatever the mode. */
export type ReforgeMode = "disable" | "classic" | "ascended10" | "ascended";

type ReforgePlans = Record<Exclude<ReforgeMode, "disable">, { ceiling: ReforgeCeiling; budget: number }>;

const reforgePlansCache = new WeakMap<GameRules, ReforgePlans>();

/** Per-mode projection plan — the MODE's ceiling: the enhance ceiling fed to
 *  `projectMainToCeiling` (main-stat re-scale) and the reforge budget fed to
 *  `simulateReforges` (substat ticks), as a 6★ `unique` piece reaches them. A
 *  piece is projected to the min of this and its own ceiling
 *  (`pieceReforgePlan`). `ceiling.ascended` is a MAIN-STAT formula flag (use the
 *  Singularity main-stat path) AND gates the passive — so `ascended10` keeps
 *  `ascended: false` (its +10 main stat is unchanged by ascending; only the
 *  reforge budget grows). The budgets come from the contract `enhance.json ›
 *  reforge` (fallback: DEFAULT_RULES): a 6★'s count, plus the ascended bonus in
 *  the modes that ascend. Memoized per rules object. */
function reforgePlansOf(rules: GameRules): ReforgePlans {
  const hit = reforgePlansCache.get(rules);
  if (hit) return hit;
  const six = rules.reforge.countByStar[6] ?? 6;
  const plans: ReforgePlans = {
    classic:    { ceiling: { enhanceLevel: 10, ascended: false, singularityLevel: 0 }, budget: six },
    ascended10: { ceiling: { enhanceLevel: 10, ascended: false, singularityLevel: 0 }, budget: six + rules.reforge.ascendedBonus },
    ascended:   { ceiling: { enhanceLevel: 15, ascended: true,  singularityLevel: 5 }, budget: six + rules.reforge.ascendedBonus },
  };
  reforgePlansCache.set(rules, plans);
  return plans;
}

/** Reforge mode the "Maxed only" toggle gates on, or null when nothing is
 *  gated (toggle off, or reforge mode "disable" = pieces in their current
 *  state whatever the level). Non-null → the solve admits only pieces ALREADY
 *  at their own ceiling in that mode or better (`meetsMaxedFloor`), taken
 *  as-is (no projection). Exported for tests. */
export function maxedFloorOf(onlyMaxed: boolean, mode: ReforgeMode): Exclude<ReforgeMode, "disable"> | null {
  return onlyMaxed && mode !== "disable" ? mode : null;
}

/** Does the piece meet the "Maxed only" investment floor of `mode`? The floor
 *  is the piece's own ceiling in that mode (`pieceReforgePlan`) — what the
 *  projection would bring it to: a 6★ `unique` needs the mode's state
 *  (+10R6 → ≥ +10 & ≥ 6 reforges · +10R9 → ≥ +10 & ≥ 9 · +15R9 → ≥ +15 & ≥ 9);
 *  a piece that can't ascend needs +10 and its own budget (its star under 6★,
 *  6 for a 6★), whatever the mode. A piece with no star (item absent from the
 *  contract) has no known ceiling (budget 0 in `pieceReforgePlan`): it keeps
 *  the mode's floor, an unknown piece is not "maxed" by default. Talisman is
 *  gated on enhance only (gems replace reforge there), and at most on its own
 *  ceiling: it has no Singularity, so it stops at `talismanMaxEnhance` (+10,
 *  the contract's `enhance.maxEnhanceLevel`) — a +15 floor would empty its pool
 *  and every +15R9 "Maxed only" solve would return 0 builds. EE never reaches
 *  the pool filter; it is gated on the mode's enhance only, for symmetry. Null
 *  mode = nothing gated. */
export function meetsMaxedFloor(
  g: GearPiece,
  slot: string,
  mode: Exclude<ReforgeMode, "disable"> | null,
  talismanMaxEnhance: number,
  rules: GameRules = DEFAULT_RULES,
): boolean {
  if (!mode) return true;
  const plans = reforgePlansOf(rules);
  const modeEnhance = plans[mode].ceiling.enhanceLevel;
  if (slot === "ooparts") return g.enhanceLevel >= Math.min(modeEnhance, talismanMaxEnhance);
  if (slot === "exclusive") return g.enhanceLevel >= modeEnhance;
  const floor = g.star == null ? plans[mode] : pieceReforgePlan(g, mode, rules);
  return g.enhanceLevel >= floor.ceiling.enhanceLevel && g.reforgeCount >= floor.budget;
}

/** Can the piece ascend (Singularity)? Only a 6★ `unique` one — the game's
 *  `CItem.IsSingularityActivate` gate. Ascension is what unlocks +11→+15, the
 *  +3 reforges and the Singularity passive. */
function canAscend(piece: GearPiece): boolean {
  return piece.star === 6 && piece.rarity === "unique";
}

/** The ceiling a piece is projected to in a reforge mode: the min of the mode
 *  (`reforgePlansOf`) and what the piece can reach. A piece that can't ascend
 *  stops at +10 (the `classic` ceiling: no ascension, no passive) whatever the
 *  mode; its reforge budget is the game's (`maxReforgesOf`: its star under 6★,
 *  6 for a 6★, 9 for a 6★ `unique` in a mode that ascends — +10R9, +15R9),
 *  capped by the mode's. `projectMainToCeiling` still never downgrades a piece
 *  already above the ceiling. */
export function pieceReforgePlan(
  piece: GearPiece,
  mode: Exclude<ReforgeMode, "disable">,
  rules: GameRules = DEFAULT_RULES,
): { ceiling: ReforgeCeiling; budget: number } {
  const plans = reforgePlansOf(rules);
  const plan = plans[mode];
  const ascends = canAscend(piece);
  return {
    ceiling: ascends ? plan.ceiling : plans.classic.ceiling,
    budget: Math.min(plan.budget, maxReforgesOf(piece, ascends && mode !== "classic", rules)),
  };
}

/** Project a single pool piece to its reforge-mode ceiling (`pieceReforgePlan`):
 *  main-stat re-scale (`projectMainToCeiling`) + substat reforge ticks
 *  (`simulateReforges`) up to the piece's budget in that mode. With `reroll`,
 *  the Transistone potential (`applyRerollPotential`: one line's base up to
 *  stage 4, or 3 beside a stage-4 line) goes first, so the reforge ticks then spread under the LV6 cap of
 *  the raised line. `disable` without `reroll`, and Talisman/EE, return the
 *  piece untouched. Shared by `precomputeContext` (pool scoring) and the
 *  Builder's bottom gear band (display), so the previewed card matches the
 *  scored stats. */
export function projectPieceForReforge(
  piece: GearPiece,
  game: GameData,
  mode: ReforgeMode,
  priority: Record<string, number>,
  /** No-priority tick weights (`reforgeTickWeights`) — see `simulateReforges`. */
  tickWeights?: ReforgeTickWeights,
  /** Apply the Transistone potential (`SolverOptions.rerollPotential`). */
  reroll = false,
): GearPiece {
  // No rolled subs to reforge: Talisman / EE, Chaos reactor / module.
  if (piece.slot === "ooparts" || piece.slot === "exclusive" || isChaosSlot(piece.slot)) return piece;
  const base = reroll ? applyRerollPotential(piece, game, { priority }) : piece;
  if (mode === "disable") return base;
  const rules = gameRulesOf(game);
  const plan = pieceReforgePlan(base, mode, rules);
  const projected = simulateReforges(projectMainToCeiling(base, game, plan.ceiling), priority, plan.budget, tickWeights, rules);
  // The unconditional Singularity passive (DMG+ on weapon/accessory, DMG- on the
  // four armor pieces) unlocks ONLY at +15 — not at ascension. So only the +15
  // plan carries `ceiling.ascended`; +10R9 (ascended for reforges) and +10R6
  // both go without it, and so does a piece that can't ascend.
  return plan.ceiling.ascended ? addProjectedSingularity(projected) : projected;
}

/** Best-grade unconditional Singularity passive granted at full ascension —
 *  the optimistic ceiling the ascended preview projects on a piece that can
 *  ascend (6★ `unique`). Weapon/accessory roll an unconditional
 *  DMG+ (`ST_DMG_BOOST`), the four armor pieces an unconditional DMG-
 *  (`ST_DMG_REDUCE_RATE`); these are the top values in `singularity-options.json`
 *  (DMG+ v=500 → 50%, DMG- v=250 → 25%, both stored ×10 → percent). A
 *  data-consistency test guards the numbers against table changes. */
const SINGULARITY_CEILING = { dmgUp: 50, dmgReduce: 25 } as const;
/** Slots whose unconditional Singularity passive is DMG+ (the rest get DMG-). */
const SINGULARITY_DMGUP_SLOTS = new Set(["weapon", "accessory"]);

/** Append the projected unconditional Singularity passive to an ascended-
 *  projected gear piece. No-op when the piece already carries a `singularity`
 *  main entry (an already-ascended piece keeps its REAL rolled value — we never
 *  overwrite a known roll with the ceiling). Talisman/EE never reach here
 *  (`projectPieceForReforge` returns them untouched). */
function addProjectedSingularity(piece: GearPiece): GearPiece {
  if (!piece.slot || piece.main.some((m) => m.source === "singularity")) return piece;
  const isDmgUp = SINGULARITY_DMGUP_SLOTS.has(piece.slot);
  const entry: RolledStat = {
    stat: isDmgUp ? "dmgUp" : "dmgReduce",
    value: isDmgUp ? SINGULARITY_CEILING.dmgUp : SINGULARITY_CEILING.dmgReduce,
    percent: true,
    fromBuff: true,
    source: "singularity",
    name: isDmgUp ? "DMG Increase to target" : "Reduced DMG Taken from targets",
    // Rich-text desc with the colored grade letter, verbatim from the top-grade
    // option in singularity-options.json (DMG+ id 300126 / DMG- id 310066, both
    // grade "S+") so the projected passive renders with the same colored grade
    // letter as a real rolled one (the piece card, `GearCard`, renders `desc`).
    desc: isDmgUp
      ? '<color=#ff00ff>S+</color> DMG dealt to targets increases by <color=#0D99DA>50%</color>'
      : '<color=#ff00ff>S+</color> DMG taken from targets decreases by <color=#0D99DA>25%</color>',
    combatOnly: false,
  };
  return { ...piece, main: [...piece.main, entry] };
}

/** Reforge budget for a piece, from the contract `enhance.json › reforge`
 *  (fallback: DEFAULT_RULES): N reforges for a 1★→6★ piece (`countByStar`, = its
 *  star), with a 6★ ascended (Singularity) piece getting `ascendedBonus` more
 *  (+3 → 9 total). The bonus is exclusive to 6★ Singularity items; lower-star
 *  ascension doesn't exist (ascension is a 6★-only mechanic). `ascended`
 *  defaults to the piece's own state; the reforge projection passes the state
 *  it projects to (`pieceReforgePlan`). Exported so non-solver surfaces (the
 *  Builds advice, the gear cards) read the same budget instead of re-deriving it. */
export function maxReforgesOf(piece: GearPiece, ascended = piece.ascended, rules: GameRules = DEFAULT_RULES): number {
  const star = piece.star ?? 0;
  const count = rules.reforge.countByStar[star] ?? star;
  return star === 6 && ascended ? count + rules.reforge.ascendedBonus : count;
}

/** Key of a sub in `ReforgeTickWeights`: stat + flat/percent, since the same
 *  stat can roll either way (`spd`, `eff`, `effRes`) and lands in a different
 *  CalcFinalStat bucket. */
export function reforgeTickKey(stat: string, percent: boolean): string {
  return percent ? `${stat}%` : stat;
}

/** CP added per unit of a sub's value (keyed by `reforgeTickKey`), when there
 *  is no priority to steer the reforge projection. */
export type ReforgeTickWeights = Record<string, number>;

/** Per-unit CP weight of every rollable sub: ΔCP of adding one ROLL_NORM-sized
 *  roll of it to the hero's CURRENT build (the `cpStatWeights` approach,
 *  routed like a real sub so % rolls go through the hero's base), divided by
 *  that norm, clamped ≥ 0. A stat already at its CP cap (CRC 100 %) weighs ~0. */
export function reforgeTickWeights(
  baseline: FinalStatsBaseline,
  scaling: ScalingMap,
  equipped: GearPiece[],
  game: GameData,
  cpEval: (s: FinalStats, oo: GearPiece | null) => number,
  ooparts: GearPiece | null,
): ReforgeTickWeights {
  const cp0 = cpEval(computeFinalStats(baseline, scaling, equipped, game), ooparts);
  const out: ReforgeTickWeights = {};
  for (const [stat, norm] of Object.entries(ROLL_NORMS)) {
    for (const percent of [false, true]) {
      const stats = computeFinalStatsPlusRoll(baseline, scaling, equipped, game, { stat, value: norm, percent });
      out[reforgeTickKey(stat, percent)] = Math.max(0, cpEval(stats, ooparts) - cp0) / norm;
    }
  }
  return out;
}

/** Predict the maximum-rolled state of a piece by distributing its
 *  remaining reforge attempts (`star − reforgeCount`) across substats:
 *  greedy by `weight × per-tick value`, respecting the per-sub LV6 cap
 *  and the total budget. Returns a CLONE — caller's original piece is
 *  untouched.
 *
 *  The weight is the user priority of the sub's stat. When the priority is
 *  uniformly zero it is `tickWeights` (CP per unit, `reforgeTickWeights`), or
 *  without them the sub's per-roll norm (`1 / ROLL_NORMS`): a tick is then
 *  worth its share of a max roll. Ties go to the larger normalized tick. The
 *  raw per-tick value is never compared across stats — 180 flat HP against
 *  4 % would always win.
 *
 *  REJECTS Talisman / EE pieces — their `subs` array is the gem-slot list
 *  (the parser stores resolved gems there, not rolled substats), and gems
 *  aren't reforgeable in-game (you swap them via the gem allocator). The
 *  caller in `prepareContext` already filters these slots out; this check
 *  is defense-in-depth so a future caller can't silently inflate gem values.
 *
 *  This is intentionally a HEURISTIC — the real game lets you re-roll
 *  individual ticks (orange) but we assume monotonic additions only. Good
 *  enough for "what's the best this piece can become?" previews. */
export function simulateReforges(
  piece: GearPiece,
  priority: Record<string, number>,
  maxReforgesOverride?: number,
  tickWeights?: ReforgeTickWeights,
  rules: GameRules = DEFAULT_RULES,
): GearPiece {
  if (piece.slot === "ooparts" || piece.slot === "exclusive") return piece;
  // `maxReforgesOverride` lets the reforge-mode preview impose the budget of the
  // state it projects to (`pieceReforgePlan`: the mode's, capped by the piece's
  // own — a 6★ that ascends goes to 9 though it isn't ascended yet).
  const maxReforges = maxReforgesOverride ?? maxReforgesOf(piece, piece.ascended, rules);
  const remaining = Math.max(0, maxReforges - piece.reforgeCount);
  if (remaining === 0 || piece.subs.length === 0) return piece;
  const prioritized = hasPriority(priority);
  const subs: RolledStat[] = piece.subs.map((s) => ({ ...s }));
  // Pre-compute per-sub scoring data; mutated in the loop as ticks accumulate.
  const meta = subs.map((s) => {
    const perTick = (s.ticks && s.ticks > 0) ? s.value / s.ticks : s.value;
    const norm = ROLL_NORMS[s.stat] ?? 100;
    const w = prioritized
      ? priority[STAT_TO_PRIORITY[s.stat] ?? s.stat] ?? 0
      : tickWeights
        ? tickWeights[reforgeTickKey(s.stat, s.percent)] ?? 0
        : 1 / norm;
    return { weighted: w * perTick, normTick: perTick / norm, perTick };
  });
  for (let i = 0; i < remaining; i++) {
    let bestIdx = -1;
    let bestW = -Infinity;
    let bestN = -Infinity;
    for (let j = 0; j < subs.length; j++) {
      const s = subs[j]!;
      // Per-sub tick cap: contract `enhance.json › reforge` (fallback:
      // DEFAULT_RULES) — LV6, beyond which the reforge UI accepts no tick.
      if ((s.ticks ?? 0) >= rules.reforge.maxTicksPerSub) continue;
      const m = meta[j]!;
      // Primary: weighted value. Secondary: normalized tick (subs the weight
      // can't separate, e.g. all at 0 CP once the useful ones are capped).
      if (m.weighted > bestW || (m.weighted === bestW && m.normTick > bestN)) {
        bestIdx = j; bestW = m.weighted; bestN = m.normTick;
      }
    }
    if (bestIdx === -1) break; // every sub capped
    const target = subs[bestIdx]!;
    const m = meta[bestIdx]!;
    target.value += m.perTick;
    target.ticks = (target.ticks ?? 0) + 1;
    target.reforgeTicks = (target.reforgeTicks ?? 0) + 1;
  }
  // Bump reforgeCount to the projected investment ceiling so the displayed
  // quality denominator matches (max = 14 base ticks + reforgeCount). Otherwise
  // the projection adds reforge ticks the captured count doesn't know about and
  // quality reads as an impossible >100% (e.g. 19/14). Some subs may cap at LV6
  // before the budget is spent, so `current` can still be < max (e.g. 19/23).
  return { ...piece, subs, reforgeCount: maxReforges };
}
