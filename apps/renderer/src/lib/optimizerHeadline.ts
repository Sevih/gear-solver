/**
 * The one line above the Optimizer's results (sevih 18/12): what is optimized
 * and under which rule, the detail in its (?) — the hero alone, a preset
 * (« Optimize preset → » or its kept filters), a team member, a Re-optimize
 * step. Pure: `BuilderScreen`, the team banner and `ReoptimizeWindow` lay it
 * out with `RuleHelp`.
 */
import type { EquippedScope } from "./solver/types.js";

/** The rule a solve runs under, in a few words, and its detail. */
export interface RuleNote { rule: string; details: string[] }

/** Where the hero's pieces may come from, as the Options panel says. */
export const SCOPE_DETAIL: Record<EquippedScope, string> = {
  none: "Pieces: the hero's own and the free ones.",
  lower: "Pieces: the hero's own, the free ones and those of heroes ranked lower (by the order of the presets).",
  all: "Pieces: any, whoever wears them.",
};

/** Said beside the line when « ≤ Lower » can take nothing: only a ranked hero
 *  may take from the others (`isLowerPriority`). Null otherwise. */
export function noRankNote(scope: EquippedScope, rank: number | null | undefined): string | null {
  return scope === "lower" && rank == null ? "No rank: takes no piece from another hero" : null;
}

/** A preset's line: « Optimizing preset ‹name› (rank N) ». */
export function presetHead(name: string, rank: number | null | undefined): string {
  return `Optimizing preset ${name} (${rank != null ? `rank ${rank}` : "unranked"})`;
}

/** What a preset's solve keeps out, whatever its rule. */
export const PRESET_RANK_DETAIL = "Pieces of the presets ranked above it are left out.";

/** The hero alone: their filters, where the pieces come from, the sets. */
export function heroRuleNote(scope: EquippedScope, sets: readonly string[]): RuleNote {
  return {
    rule: "your filters",
    details: [
      "The filters and priority you set for this hero, kept between sessions.",
      SCOPE_DETAIL[scope],
      sets.length > 0 ? `Sets: ${sets.join(" or ")}.` : "Sets open.",
    ],
  };
}
