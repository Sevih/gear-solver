/** What the line of an associated hero is read with: its preset's reference. */
import type { GearPiece } from "@gear-solver/core";
import type { SolverFilters } from "../../lib/solver/builderFilters.js";
import type { EeGems } from "../../lib/presets/eeGems.js";
import type { GemAllocationPick, PresetEvalContext } from "../../lib/presets/evaluate.js";
import { presetNeeds, type StatNeed } from "../../lib/presets/presetNeeds.js";

export interface SharedLine {
  referenceUid: string;
  /** The gems the app keeps for the preset on its reference (`presetGemsFor`). */
  kept: GemAllocationPick | null;
  /** The preset's kept filters. */
  filters?: SolverFilters;
}

/** What the preset asks, its reference read with its kept gems, else the EE ones
 *  `proposed` on its line. */
export function associatedNeeds(s: SharedLine, proposed: EeGems | null, outfit: readonly GearPiece[], ctx: PresetEvalContext): StatNeed[] {
  return presetNeeds(s.referenceUid, outfit, ctx, { ...(proposed ? { ee: proposed.ee } : {}), ...(s.kept ?? {}) }, s.filters);
}
