/**
 * Hero priority ranking — an account-global, persisted map of `charUid → rank`
 * (the generic rank model lives in `rankPriority.ts`, shared with the presets).
 *
 * The rank is a UNIQUE integer per hero (no two heroes share one), where
 * **rank 1 = highest priority** (a smaller number is more important). A hero
 * with no entry is "unranked", which counts as the LOWEST priority (below every
 * rank).
 *
 * Drives the Builder's "Equipped items → ≤ lower priority" scope: the solver may
 * pull gear off a hero only when that hero is STRICTLY lower priority than the
 * one being optimized (so your important heroes never get stripped, and an
 * unranked hero is fair game for any ranked one — but two unranked heroes can't
 * take from each other).
 *
 * Never set by hand since 16/12 (sevih): App takes the ranks from the preset
 * ranks (`heroRanksOf`, `lib/presets/heroRankFromPresets.ts`) and hands them to
 * the Builder, Teams, Re-optimize and the Heroes sort. `gs.priority.rank`, the
 * ranks set by hand before, stays stored (and in the backup), unread.
 */
import type { PriorityRank } from "./rankPriority.js";

export { fillUnrankedByOrder, isLowerPriority, rankOrder, reorderRank } from "./rankPriority.js";

export const HERO_PRIORITY_KEY = "gs.priority.rank";
/** Every hero uid once offered a default rank by CP (before 16/12) — kept
 *  known to the backup registry, no longer read nor written. */
export const HERO_PRIORITY_SEEN_KEY = "gs.priority.seen";

/** charUid → unique integer rank. Absent = unranked (lowest priority). */
export type HeroPriority = PriorityRank;
