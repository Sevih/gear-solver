/** What an outfit lacks of a preset's needs, in words: « CHC 94% (needs 100%) ». */
import type { MissedNeed } from "../../lib/presets/presetNeeds.js";
import { SOLVER_STATS } from "../builder/statColumns.js";

export function needsText(missed: readonly MissedNeed[]): string {
  return missed.map((m) => {
    const stat = SOLVER_STATS.find((s) => s.key === m.key);
    const fmt = (v: number) => `${Math.floor(v * 10 + 1e-6) / 10}${stat?.unit ?? ""}`;
    return `${stat?.label.replace(/%$/, "") ?? m.key} ${fmt(m.value)} (needs ${fmt(m.min)})`;
  }).join(", ");
}
