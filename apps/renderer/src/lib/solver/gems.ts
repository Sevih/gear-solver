/**
 * Gem sub-solver. Builds the player's gem pool from the gems free in the bag
 * and those socketed on Talisman / EE pieces, scores each gem against the user's priority
 * weights, and greedily picks the top K to fill the available gem slots.
 *
 * Why greedy? Each gem is a pure additive contribution to a single stat
 * axis — there's no inter-gem synergy or marginal-diminishing-returns within
 * a single build. So the per-build optimal is "the K highest-scoring gems"
 * where K = open slot count (4 or 5 per piece, gated by enhanceLevel).
 * SOLVE CP is the exception: CP is not linear in the
 * stats (ATK compounds, CHC caps), so there the gems are picked one at a
 * time by their marginal CP gain (`allocateGemsByCp`).
 *
 * The compose-time effect of a gem can still be non-linear (e.g. atkPct
 * gems compound through the ATK scaling formula, so two atk% gems on a
 * high-ATK build help more than on a low-ATK one). For ranking THIS build
 * vs THAT build, we use the build's own priority weights to capture intent —
 * the absolute compose value lands in the rated `finalStats` of the build
 * regardless.
 */
import type { GameData, GearPiece, Inventory } from "@gear-solver/core";
import { DEFAULT_RULES, gemSlotsAt, resolveStat, type GameRules } from "@gear-solver/core";
import { ROLL_NORMS, STAT_TO_PRIORITY } from "./ratings.js";
import { isLowerPriority, type HeroPriority } from "../storage/heroPriority.js";
import type { EquippedScope } from "./types.js";

/** The only level proposed, unless the player counts them all (« Level 6 gems
 *  only »; sevih, 30/12). */
export const GEM_LEVEL = 6;

/** Whether gem `id` is under `GEM_LEVEL` (an unknown one isn't). */
export const isLowGem = (id: number, gems: GameData["gems"] | undefined): boolean => (gems?.[String(id)]?.level ?? GEM_LEVEL) < GEM_LEVEL;

/** The gems on `piece` too low to be proposed: each may stay in its socket when
 *  nothing better is left for it, and goes nowhere else. */
export function lowGemsOn(piece: Pick<GearPiece, "gemSlots"> | null | undefined, inv: Pick<Inventory, "gemsAnyLevel">, gems: GameData["gems"] | undefined): number[] {
  return inv.gemsAnyLevel ? [] : (piece?.gemSlots ?? []).filter((id) => id !== 0 && isLowGem(id, gems));
}

/** `pool` with `ids` added, one copy each. */
export function withGems(pool: ReadonlyMap<number, number>, ids: readonly number[]): Map<number, number> {
  const out = new Map(pool);
  for (const id of ids) out.set(id, (out.get(id) ?? 0) + 1);
  return out;
}

/** Eligibility filter for the gem pool. Mirrors the piece-pool rule used by
 *  the engine's `allow()`: gear of the current hero is always in; gear equipped
 *  on other heroes is gated by `equippedScope` ("none" excludes all, "lower"
 *  keeps only strictly-lower-priority heroes via `heroPriority`, "all" keeps
 *  everything); gear on an explicitly-excluded hero is never counted. */
export interface GemPoolOptions {
  heroUid: string;
  equippedScope: EquippedScope;
  heroPriority: HeroPriority;
  excludedHeroes: Set<string>;
  /** The gems' levels: only the level 6 ones enter, unless the inventory counts
   *  them all (`gemsAnyLevel`). Absent: every one enters. */
  gems?: GameData["gems"];
  /** pieceUid → claiming heroUid (worklist reservations). A claimed Talisman/EE
   *  counts as equipped on the claiming hero — same owner override as the piece
   *  pool, so gems sitting on a reserved piece aren't proposed to another hero. */
  worklistClaims?: Record<string, string>;
  /** Talisman / EE uids whose socketed gems are out of the pool whoever wears
   *  them, the hero included — in team context, the pieces of the builds
   *  retained by the team's other members (`reservedGemPieces`), and always
   *  the « Never use » pieces. The hero's own EE is exempt: it is in every
   *  build, whatever its mark. Absent = none. */
  reservedPieceUids?: ReadonlySet<string>;
  /** Gems already promised to another build, one id per copy: out of the pool
   *  wherever they sit (`reservedGemIds`). Absent = none. */
  reservedIds?: readonly number[];
  // No preset rule here: the gems of a Talisman a better-ranked
  // in-game preset keeps stay in the pool — a preset holds pieces, not gems
  // (`presetBlockedUids` gates the piece pool only).
}

/** Multiset of OptionIDs the player can re-socket. Pool = the gems free in the
 *  bag (`Inventory.looseGems`; sevih, 30/12), and every gem currently sitting on a Talisman / EE in the inventory, gated by the
 *  same eligibility rule the engine applies to the piece pools. Without the
 *  gate, the solver could propose to socket gems that physically require
 *  unequipping another hero's Talisman/EE even when the user explicitly
 *  unticked "Include gear equipped on other heroes". */
export function buildGemPool(inv: Inventory, opts: GemPoolOptions): Map<number, number> {
  const pool = new Map<number, number>();
  const low = (id: number) => !inv.gemsAnyLevel && isLowGem(id, opts.gems);
  for (const [id, n] of Object.entries(inv.looseGems ?? {})) if (n > 0 && !low(Number(id))) pool.set(Number(id), n);
  for (const g of inv.gear) {
    if (g.slot !== "ooparts" && g.slot !== "exclusive") continue;
    if (opts.reservedPieceUids?.has(g.uid) && !(g.slot === "exclusive" && g.equippedBy === opts.heroUid)) continue;
    // Owned by another hero — physically equipped or worklist-claimed — gated
    // like the piece pool. Selected hero is exempt (the user might tick
    // himself; that shouldn't drop his own gems).
    const owner = opts.worklistClaims?.[g.uid] ?? g.equippedBy;
    if (owner && owner !== opts.heroUid) {
      if (opts.equippedScope === "none") continue;
      if (opts.equippedScope === "lower" && !isLowerPriority(opts.heroPriority, owner, opts.heroUid)) continue;
      if (opts.excludedHeroes.has(owner)) continue;
    }
    for (const id of g.gemSlots ?? []) {
      if (!id || low(id)) continue;
      pool.set(id, (pool.get(id) ?? 0) + 1);
    }
  }
  for (const id of opts.reservedIds ?? []) {
    const n = pool.get(id) ?? 0;
    if (n > 1) pool.set(id, n - 1);
    else pool.delete(id);
  }
  return pool;
}

/** One scored gem instance — flattened from the multiset so that picking
 *  top-K is a single sort. `id` repeats when the player owns multiple
 *  copies (each copy ranks identically since they're stat-equivalent). */
export interface ScoredGem {
  id: number;
  stat: string;
  /** Per-tick resolved value (e.g. 4.0 for a +4% ATK gem). */
  value: number;
  percent: boolean;
  /** Priority × value — sort key. Negative → never picked; zero → picked only
   *  as a filler (see `fill`). */
  score: number;
  /** Filler key, set only on a gem of score EXACTLY 0 that may fill the slots
   *  the priority leaves empty: the relative `dmg` gain it brings the hero
   *  (`ScoreGemOptions.fillGain`, 0 without it). Fillers are sorted by it, then
   *  by raw magnitude (`value / ROLL_NORMS`). Absent → never a filler (a stat
   *  under a `max` bound, a scored gem built by hand, SOLVE without priority). */
  fill?: number;
}

export interface ScoreGemOptions {
  /** Relative `dmg` gain of one gem (stat, value, percent) on the hero's
   *  equipped build — the `fill` key of the zero-score gems. Omitted → every
   *  filler gains 0 and they rank by raw magnitude alone. */
  fillGain?: (stat: string, value: number, percent: boolean) => number;
  /** Sockets a build has: no more copies of a gem than that are kept. */
  sockets?: number;
  /** Priority keys never placed as filler — the stats carrying a `max` bound
   *  in `filters.statFilters` (a filler there would push the build out of its
   *  band). */
  noFill?: ReadonlySet<string>;
}

/** Resolve every gem in the pool to its (stat, value) tuple and score by
 *  `priority × (value / norm)`. Normalization makes cross-stat comparison
 *  meaningful (a +24 ATK% gem vs a +10 CHC gem with equal user priority
 *  must score comparably, not "24 > 10").
 *
 *  When NO priority is set anywhere, every score collapses to 0 —
 *  `allocateGems` then returns a `null` delta and the solver falls back to the
 *  piece's own socketed gems (preserves "no intent" semantics for SOLVE mode).
 *
 *  With a priority, the zero-score gems (stats the priority leaves out) carry
 *  a `fill` key and sort after the priority ones, by `dmg` gain then raw
 *  magnitude: once the priority is served, the free slots take the gems that
 *  help the hero most — a socketed gem never takes anything off the sheet, an
 *  empty slot does. The order among positive scores is unchanged. */
export function scoreGemPool(
  pool: Map<number, number>,
  priority: Record<string, number>,
  game: GameData,
  options: ScoreGemOptions = {},
): ScoredGem[] {
  let hasPriority = false;
  for (const k in priority) {
    if (priority[k]) { hasPriority = true; break; }
  }
  const out: ScoredGem[] = [];
  for (const [id, count] of pool) {
    const r = resolveStat(id, 1, game.options);
    if (!r) continue;
    const pk = STAT_TO_PRIORITY[r.stat] ?? r.stat;
    // Per-roll norm (atkPct≈40, flat atk≈300, crc≈20…), NOT final-stat norm
    // — gems are per-roll contributions, not endgame totals.
    const norm = ROLL_NORMS[r.stat] ?? 100;
    const score = (priority[pk] ?? 0) * r.value / norm;
    const fill = hasPriority && score === 0 && !options.noFill?.has(pk)
      ? Math.max(0, options.fillGain?.(r.stat, r.value, r.percent) ?? 0)
      : undefined;
    for (let i = 0; i < Math.min(count, options.sockets ?? count); i++) {
      out.push({ id, stat: r.stat, value: r.value, percent: r.percent, score, ...(fill != null ? { fill } : {}) });
    }
  }
  // Ties on a zero score break by `fill` (fillers first, larger gain first),
  // then raw magnitude; positive ties keep the pool order (stable sort).
  out.sort((a, b) => b.score - a.score || (a.score === 0 ? fillOrder(a, b) : 0));
  return out;
}

function fillOrder(a: ScoredGem, b: ScoredGem): number {
  if (a.fill == null || b.fill == null) return (a.fill == null ? 1 : 0) - (b.fill == null ? 1 : 0);
  return b.fill - a.fill || b.value / (ROLL_NORMS[b.stat] ?? 100) - a.value / (ROLL_NORMS[a.stat] ?? 100);
}

/** The gems the allocators walk, in order: the priority ones (score > 0, up
 *  to the first score ≤ 0 — the pool is sorted), then the fillers (score
 *  exactly 0 with a `fill` key, already in fill order). A negative score is
 *  never walked. Shared by the four allocators so the displayed split and the
 *  composed delta can't diverge. */
export function pickOrder(scored: ScoredGem[]): ScoredGem[] {
  let n = 0;
  while (n < scored.length && scored[n]!.score > 0) n++;
  const out = scored.slice(0, n);
  for (let i = n; i < scored.length; i++) {
    const g = scored[i]!;
    if (g.score === 0 && g.fill != null) out.push(g);
  }
  return out;
}

/** Number of gem slots open on a Talisman / EE piece, by the contract's
 *  `enhance.json › gemSlots` (`gameRulesOf`; fallback: DEFAULT_RULES): 4, and a
 *  5th from +5. */
export function gemSlotsOf(piece: GearPiece | null, rules: GameRules = DEFAULT_RULES): number {
  if (!piece) return 0;
  if (piece.slot !== "ooparts" && piece.slot !== "exclusive") return 0;
  return gemSlotsAt(rules.gemSlots[piece.slot], piece.enhanceLevel);
}

/** CHC% (crit rate) at/above which crit-rate gems are wasted — in-game CHC
 *  caps at 100%. Crit gems come in 3% steps, so we accept gems while CHC is
 *  still below 100 (the one that crosses 100 is kept) and skip any further crit gem. This guarantees CHC reaches 100 without
 *  burning slots that could hold ATK/CHD/SPD. */
const CRC_GEM_CAP = 100;
/** Engine stat key for a crit-rate gem — the only capped allocation axis. */
const CRC_GEM_STAT = "critRate";

/** The smallest crit gem of an allocation, in CHC points; 0 without any. */
export function smallestCritGem(scored: readonly ScoredGem[], alloc: { talisman: readonly number[]; ee: readonly number[] }): number {
  const ids = new Set([...alloc.talisman, ...alloc.ee]);
  let min = 0;
  for (const g of scored) if (g.stat === CRC_GEM_STAT && ids.has(g.id) && (min === 0 || g.value < min)) min = g.value;
  return min;
}

/** Whether a crit gem of a cap-blind allocation is wasted: its smallest one
 *  (`smallestCritGem`) taken out, the build is still at the cap. The only
 *  trigger for the per-combo reallocation. */
export function critGemWasted(crcUncapped: number, smallest: number): boolean {
  return smallest > 0 && crcUncapped - smallest >= CRC_GEM_CAP - 1e-9;
}

/** A gem allocation: the OptionIDs to socket per piece (for display) and the
 *  bucketed delta they compose to (for `computeFinalStats`), derived from the
 *  very same picked gems so they can't drift. */
export interface GemAllocation {
  alloc: { talisman: number[]; ee: number[] };
  /** Bucketed delta for `computeFinalStats`, or null when no gem was picked. */
  delta: { flat: Record<string, number>; pct: Record<string, number> } | null;
}

/** Allocate the K best gems to (Talisman, EE) — first K in `pickOrder`
 *  (priority gems, then fillers), with the split decided by per-piece
 *  available slot counts. Talisman takes the first ones, then EE, both in
 *  pool-order. Called once per `(talismanSlots, eeSlots)` variant in
 *  `prepareContext` — typically 1-2 variants per solve. Returns the OptionID
 *  arrays the UI uses to display "which gems to socket where" (padded with 0s
 *  to the in-game slot count) and the pre-aggregated delta the composer merges
 *  in O(stats) per combo instead of O(gems × resolveStat) — `null` when the
 *  pool produces no gem worth picking (no positive score, no filler, no slot):
 *  the caller then drops the gemOverride and falls back to the Talisman/EE
 *  pieces' own subs. `allocateGemsCapped` without a cap (a −∞ running CHC
 *  never reaches it). */
export function allocateGems(
  scored: ScoredGem[],
  talismanSlots: number,
  eeSlots: number,
): GemAllocation {
  return allocateGemsCapped(scored, talismanSlots, eeSlots, Number.NEGATIVE_INFINITY);
}

/**
 * SOLVE CP allocation: the gems are picked one at a time by their marginal CP
 * gain on a reference composition (`cpOf`, the CP of that build with a given
 * gem delta), re-weighed after each gem placed — so a stat's diminishing or
 * compounding CP (ATK scaling, the CHC cap) is seen, which the linear
 * `score` of `pickOrder` misses (it took five DMG-reduce gems for 34 643 CP on
 * Ame where 3 ATK% + 2 DMG-reduce give 35 044). Only the gems of `pickOrder`
 * are candidates (no negative priority, no filler under a `max` bound); copies
 * of one id are stat-equivalent, so each id is weighed once per step; a tie
 * keeps the `pickOrder` one. Once no gem raises CP any more, the free slots
 * take the rest in `pickOrder`. Talisman takes the first picks, then EE.
 * Cost: (slots × distinct ids) composes, once per variant per solve.
 */
export function allocateGemsByCp(
  scored: ScoredGem[],
  talismanSlots: number,
  eeSlots: number,
  cpOf: (delta: { flat: Record<string, number>; pct: Record<string, number> }) => number,
): GemAllocation {
  const order = pickOrder(scored);
  const total = talismanSlots + eeSlots;
  const used = new Array<boolean>(order.length).fill(false);
  const picked: ScoredGem[] = [];
  let delta: { flat: Record<string, number>; pct: Record<string, number> } = { flat: {}, pct: {} };
  let cp = cpOf(delta);
  while (picked.length < total) {
    let best = -1;
    let bestCp = cp;
    let bestDelta = delta;
    const seen = new Set<number>();
    for (let i = 0; i < order.length; i++) {
      const g = order[i]!;
      if (used[i] || seen.has(g.id)) continue;
      seen.add(g.id);
      const next = withGem(delta, g);
      const c = cpOf(next);
      if (c > bestCp) { best = i; bestCp = c; bestDelta = next; }
    }
    if (best < 0) break;
    used[best] = true;
    picked.push(order[best]!);
    cp = bestCp;
    delta = bestDelta;
  }
  // No gem left raises CP: fill the free slots in `pickOrder`.
  for (let i = 0; i < order.length && picked.length < total; i++) {
    if (used[i]) continue;
    picked.push(order[i]!);
    delta = withGem(delta, order[i]!);
  }
  const talisman = picked.slice(0, talismanSlots).map((g) => g.id);
  const ee = picked.slice(talismanSlots).map((g) => g.id);
  while (talisman.length < talismanSlots) talisman.push(0);
  while (ee.length < eeSlots) ee.push(0);
  return { alloc: { talisman, ee }, delta: picked.length > 0 ? delta : null };
}

/** `delta` plus one gem, as a new delta (only the touched bucket is copied). */
function withGem(
  delta: { flat: Record<string, number>; pct: Record<string, number> },
  g: ScoredGem,
): { flat: Record<string, number>; pct: Record<string, number> } {
  const key = g.percent ? "pct" : "flat";
  const bucket = { ...delta[key], [g.stat]: (delta[key][g.stat] ?? 0) + g.value };
  return g.percent ? { flat: delta.flat, pct: bucket } : { flat: bucket, pct: delta.pct };
}

/**
 * Per-combo gem allocation that respects the CHC cap. Identical to the greedy
 * `allocateGems`, except a crit-rate gem is SKIPPED once the running CHC
 * (`preGemCrc` + crit gems accepted so far) has reached `CRC_GEM_CAP` — its
 * slot goes to the next-best non-crit gem instead.
 *
 * `preGemCrc` is the combo's CHC WITHOUT gems. Returns both the {talisman, ee}
 * id arrays (for display) and the bucketed delta (for compose), derived from
 * the very same picked gems so they can't drift.
 */
export function allocateGemsCapped(
  scored: ScoredGem[],
  talismanSlots: number,
  eeSlots: number,
  preGemCrc: number,
): GemAllocation {
  const talisman: number[] = [];
  const ee: number[] = [];
  const flat: Record<string, number> = {};
  const pct: Record<string, number> = {};
  const total = talismanSlots + eeSlots;
  let crc = preGemCrc;
  let picked = 0;
  for (const g of pickOrder(scored)) {
    if (picked >= total) break;
    // Already at the cap (a filler crit gem included) → this crit gem is wasted; keep scanning for a useful
    // non-crit one rather than spending the slot.
    if (g.stat === CRC_GEM_STAT && crc >= CRC_GEM_CAP) continue;
    if (talisman.length < talismanSlots) talisman.push(g.id);
    else ee.push(g.id);
    const bucket = g.percent ? pct : flat;
    bucket[g.stat] = (bucket[g.stat] ?? 0) + g.value;
    if (g.stat === CRC_GEM_STAT) crc += g.value;
    picked++;
  }
  while (talisman.length < talismanSlots) talisman.push(0);
  while (ee.length < eeSlots) ee.push(0);
  return { alloc: { talisman, ee }, delta: picked > 0 ? { flat, pct } : null };
}

/**
 * Two-stage "reach the cap, then fill by priority" allocation. Unlike
 * `allocateGemsCapped` (which only AVOIDS overshooting once already at the cap),
 * this actively spends crit gems FIRST to bring CHC up to `CRC_GEM_CAP`, then
 * fills the remaining slots by priority order (skipping any further crit gem,
 * which would be wasted). Mirrors the player's real intent for a crit DPS:
 * "guarantee the crit cap, then pour the rest into damage/EHP".
 *
 * Stage 1 walks crit gems of positive score in score-desc order (equal crit priority ⇒ highest
 * value first), so the cap is reached with the FEWEST gems, leaving the most
 * slots for stage 2. It stops as soon as `preGemCrc + accumulated ≥ cap`
 * (overshoot ≤ one 3% gem) or crit gems / slots run out. When `preGemCrc` is
 * already ≥ cap, stage 1 is a no-op and stage 2 skips crit entirely — same
 * outcome as `allocateGemsCapped` for the no-priority path.
 *
 * Used only when the user prioritized crit rate (`critRate` weight > 0) and the pool has
 * crit gems — gated by the caller so non-crit builds never pay for it.
 */
export function allocateGemsReachingCap(
  scored: ScoredGem[],
  talismanSlots: number,
  eeSlots: number,
  preGemCrc: number,
): GemAllocation {
  const talisman: number[] = [];
  const ee: number[] = [];
  const flat: Record<string, number> = {};
  const pct: Record<string, number> = {};
  const total = talismanSlots + eeSlots;
  const order = pickOrder(scored);
  const used = new Array(order.length).fill(false);
  let picked = 0;
  const place = (g: ScoredGem): void => {
    if (talisman.length < talismanSlots) talisman.push(g.id);
    else ee.push(g.id);
    const bucket = g.percent ? pct : flat;
    bucket[g.stat] = (bucket[g.stat] ?? 0) + g.value;
  };
  // Stage 1 — spend crit gems until the CHC cap is reached.
  let crc = preGemCrc;
  if (crc < CRC_GEM_CAP) {
    for (let i = 0; i < order.length && picked < total; i++) {
      const g = order[i];
      if (!g || used[i] || g.stat !== CRC_GEM_STAT || g.score <= 0) continue;
      place(g);
      used[i] = true;
      crc += g.value;
      picked++;
      if (crc >= CRC_GEM_CAP) break;
    }
  }
  // Stage 2 — fill the rest in `pickOrder` (priority, then fillers), skipping
  // crit once at the cap (wasted). A positive crit gem left after stage 1 only
  // exists at the cap; a filler crit gem below it is taken and counted.
  for (let i = 0; i < order.length && picked < total; i++) {
    const g = order[i];
    if (!g || used[i] || (g.stat === CRC_GEM_STAT && crc >= CRC_GEM_CAP)) continue;
    place(g);
    used[i] = true;
    if (g.stat === CRC_GEM_STAT) crc += g.value;
    picked++;
  }
  while (talisman.length < talismanSlots) talisman.push(0);
  while (ee.length < eeSlots) ee.push(0);
  return { alloc: { talisman, ee }, delta: picked > 0 ? { flat, pct } : null };
}

/** A stat filter minimum the build misses, for `allocateGemsServingMins`. */
export interface GemMinNeed {
  /** `FinalStats` axis of the bound (`atk`, `critDmg`…) — a gem serves it when
   *  its stat maps there (`STAT_TO_PRIORITY`: `atkPct` and `atk` both serve `atk`). */
  stat: string;
  /** How far below the bound the build sits, in `FinalStats` units. */
  shortfall: number;
  /** Estimated gain of one gem on that axis, in `FinalStats` units. */
  gainOf: (g: ScoredGem) => number;
}

/**
 * Allocation that serves the stat filters' minimums BEFORE the priority: a
 * filter is a hard constraint, the priority an order of preference. For each
 * bound in `mins`, in the given order, the gems of its stat are placed —
 * largest gain first, every gem of the pool, score 0 or negative included —
 * until their summed `gainOf` covers the `shortfall`; a bound the pool can't
 * cover gets all it has (the caller recomposes and retests). The free slots
 * then follow the usual rule: reach the CHC cap first when `reachCap`
 * (`allocateGemsReachingCap`), then `pickOrder` skipping the crit gems past
 * the cap (`allocateGemsCapped`). No gem is placed twice; Talisman first,
 * then EE. `preGemCrc` is the combo's CHC without gems.
 */
export function allocateGemsServingMins(
  scored: ScoredGem[],
  talismanSlots: number,
  eeSlots: number,
  mins: readonly GemMinNeed[],
  preGemCrc: number,
  reachCap = false,
): GemAllocation {
  const talisman: number[] = [];
  const ee: number[] = [];
  const flat: Record<string, number> = {};
  const pct: Record<string, number> = {};
  const total = talismanSlots + eeSlots;
  const used = new Set<ScoredGem>();
  let crc = preGemCrc;
  const place = (g: ScoredGem): void => {
    if (talisman.length < talismanSlots) talisman.push(g.id);
    else ee.push(g.id);
    const bucket = g.percent ? pct : flat;
    bucket[g.stat] = (bucket[g.stat] ?? 0) + g.value;
    if (g.stat === CRC_GEM_STAT) crc += g.value;
    used.add(g);
  };
  // Stage 1 — each missed minimum, with its own stat's gems.
  for (const m of mins) {
    const own: Array<{ g: ScoredGem; gain: number }> = [];
    for (const g of scored) {
      if (used.has(g) || (STAT_TO_PRIORITY[g.stat] ?? g.stat) !== m.stat) continue;
      const gain = m.gainOf(g);
      if (gain > 0) own.push({ g, gain });
    }
    own.sort((a, b) => b.gain - a.gain);
    let covered = 0;
    for (const { g, gain } of own) {
      if (covered >= m.shortfall || used.size >= total) break;
      place(g);
      covered += gain;
    }
  }
  // Stage 2 — the free slots by the usual rule.
  const order = pickOrder(scored);
  if (reachCap) {
    for (const g of order) {
      if (used.size >= total || crc >= CRC_GEM_CAP) break;
      if (used.has(g) || g.stat !== CRC_GEM_STAT || g.score <= 0) continue;
      place(g);
    }
  }
  for (const g of order) {
    if (used.size >= total) break;
    if (used.has(g) || (g.stat === CRC_GEM_STAT && crc >= CRC_GEM_CAP)) continue;
    place(g);
  }
  while (talisman.length < talismanSlots) talisman.push(0);
  while (ee.length < eeSlots) ee.push(0);
  return { alloc: { talisman, ee }, delta: used.size > 0 ? { flat, pct } : null };
}

/** A crit gem (rate or damage), the ones `placeGems` gathers. */
export const isCritGem = (id: number, game: Pick<GameData, "options">): boolean => {
  const stat = id ? resolveStat(id, 1, game.options)?.stat : undefined;
  return stat === CRC_GEM_STAT || stat === "critDmg";
};

/** The gold taking a gem off costs, by its stage (`gems.json` `level`, 1..6). */
export const GEM_REMOVE_COST: readonly number[] = [0, 1_000, 2_000, 4_000, 6_000, 8_000, 10_000];
export const gemRemoveCost = (id: number, gems: GameData["gems"] | undefined): number =>
  GEM_REMOVE_COST[gems?.[String(id)]?.level ?? 0] ?? 0;

/** The gold a split costs on the two pieces. `room`: what must come off to make
 *  room — on each piece, the gems wanted there beyond those it holds and its
 *  empty sockets, one the other piece wants leaving first, then the cheapest.
 *  `moved`: the gems that change piece without that, which cost their removal
 *  when no loose copy is at hand; the solver doesn't look for one, so
 *  it only settles equal `room`s. */
function splitCost(pieces: ReadonlyArray<{ want: readonly number[]; on: readonly number[] }>, cost: (id: number) => number): { room: number; moved: number } {
  const states = pieces.map(({ want, on }) => {
    const extra = on.filter((id) => id !== 0);
    const free = on.length - extra.length;
    const need = want.filter((id) => { const i = extra.indexOf(id); if (i >= 0) extra.splice(i, 1); return i < 0; });
    return { extra, need, out: Math.max(0, need.length - free) };
  });
  let room = 0;
  let moved = 0;
  for (const s of states) {
    const wantedElsewhere = states.flatMap((o) => (o === s ? [] : o.need));
    const leaving = s.extra.map((id) => {
      const i = wantedElsewhere.indexOf(id);
      if (i >= 0) wantedElsewhere.splice(i, 1);
      return { cost: cost(id), moves: i >= 0 };
    }).sort((a, b) => Number(b.moves) - Number(a.moves) || a.cost - b.cost);
    leaving.forEach((g, i) => { if (i < s.out) room += g.cost; else if (g.moves) moved += g.cost; });
  }
  return { room, moved };
}

/** `ids` on a piece of `length` sockets: the ones it already holds stay in
 *  their socket, the others fill the rest in order. */
function inSockets(ids: readonly number[], sockets: readonly number[], length: number): number[] {
  const rest = [...ids];
  const out = Array.from({ length }, (_, i) => {
    const at = sockets[i] ? rest.indexOf(sockets[i]) : -1;
    return at >= 0 ? rest.splice(at, 1)[0]! : 0;
  });
  return out.map((id) => id || (rest.shift() ?? 0));
}

/**
 * The same gems as `alloc`, split between the Talisman and the EE by where
 * they go — a gem gives the same on either, so nothing computed changes
 * (sevih, 17/12: the crit gems gathered on the Talismans first, then on the
 * EEs, those already socketed on an EE included):
 *  1. the crit gems (`isCrit`) take the Talisman, what doesn't fit the EE;
 *  2. the others share the sockets left.
 * Within that, the split that costs the least gold (`splitCost`, R-207): every
 * one is tried, copies of a gem counted once — ten gems at most. Equal ones:
 * the first gems picked on the Talisman. The gems that stay keep their socket.
 * One that `stays` (`lowGemsOn`) keeps its piece, before all of that.
 */
export function placeGems(
  alloc: GemAllocation["alloc"],
  socketed: { talisman?: readonly number[]; ee?: readonly number[] },
  isCrit: (id: number) => boolean,
  removeCost: (id: number) => number = () => 1,
  stays: (id: number) => boolean = () => false,
): GemAllocation["alloc"] {
  const wanted = [...alloc.talisman, ...alloc.ee].filter((id) => id !== 0);
  const onPiece = (length: number, sockets: readonly number[] | undefined) => Array.from({ length }, (_, i) => sockets?.[i] ?? 0);
  const onTalisman = onPiece(alloc.talisman.length, socketed.talisman);
  const onEe = onPiece(alloc.ee.length, socketed.ee);
  const crits = wanted.filter(isCrit).length;
  let critOnTalisman = Math.min(crits, onTalisman.length);
  const kinds = [...new Set(wanted)].map((id) => ({ id, n: wanted.filter((x) => x === id).length, crit: isCrit(id) }));

  let best: { talisman: number[]; ee: number[]; room: number; moved: number } | null = null;
  const tryFrom = (k: number, talisman: readonly number[], ee: readonly number[], critsHere: number): void => {
    if (talisman.length > onTalisman.length || ee.length > onEe.length || critsHere > critOnTalisman) return;
    const kind = kinds[k];
    if (!kind) {
      if (critsHere !== critOnTalisman) return;
      const cost = splitCost([{ want: talisman, on: onTalisman }, { want: ee, on: onEe }], removeCost);
      if (!best || cost.room < best.room || (cost.room === best.room && cost.moved < best.moved)) best = { talisman: [...talisman], ee: [...ee], ...cost };
      return;
    }
    const copies = (n: number) => Array.from({ length: n }, () => kind.id);
    const pinned = stays(kind.id);
    const held = (sockets: readonly number[]) => (pinned ? sockets.filter((id) => id === kind.id).length : Infinity);
    for (let n = kind.n; n >= 0; n--) if (n <= held(onTalisman) && kind.n - n <= held(onEe)) tryFrom(k + 1, [...talisman, ...copies(n)], [...ee, ...copies(kind.n - n)], critsHere + (kind.crit ? n : 0));
  };
  tryFrom(0, [], [], 0);
  while (!best && critOnTalisman > 0) { critOnTalisman--; tryFrom(0, [], [], 0); }
  const split = best as { talisman: number[]; ee: number[] } | null;
  if (!split) return alloc; // more gems than sockets: not from the solver
  const critsFirst = (ids: readonly number[]) => [...ids.filter(isCrit), ...ids.filter((id) => !isCrit(id))];
  return {
    talisman: inSockets(critsFirst(split.talisman), onTalisman, onTalisman.length),
    ee: inSockets(critsFirst(split.ee), onEe, onEe.length),
  };
}

/** `piece` with its sockets empty (a gem-bearing piece's `subs` are its gems);
 *  any other piece as is. */
export function withoutGems(piece: GearPiece): GearPiece {
  return piece.slot === "ooparts" || piece.slot === "exclusive"
    ? { ...piece, subs: [], ...(piece.gemSlots ? { gemSlots: piece.gemSlots.map(() => 0) } : {}) }
    : piece;
}

/** The bucketed delta of the gems `ids` (OptionIDs, 0 = empty). */
export function gemDeltaOf(ids: readonly number[], game: Pick<GameData, "options">): NonNullable<GemAllocation["delta"]> {
  const delta: NonNullable<GemAllocation["delta"]> = { flat: {}, pct: {} };
  for (const id of ids) {
    const r = id ? resolveStat(id, 1, game.options) : null;
    if (!r) continue;
    const bucket = r.percent ? delta.pct : delta.flat;
    bucket[r.stat] = (bucket[r.stat] ?? 0) + r.value;
  }
  return delta;
}

/** Cheap structural equality for two gem bucket deltas (`{flat, pct}` or null).
 *  Lets the hot loop skip a redundant recompose when the cap-reaching
 *  allocation lands on the exact same gem contribution as the precomputed
 *  default greedy (common when crit gems already rank high in priority). */
export function gemDeltaEquals(
  a: { flat: Record<string, number>; pct: Record<string, number> } | null,
  b: { flat: Record<string, number>; pct: Record<string, number> } | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return bucketEquals(a.flat, b.flat) && bucketEquals(a.pct, b.pct);
}

function bucketEquals(a: Record<string, number>, b: Record<string, number>): boolean {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
}
