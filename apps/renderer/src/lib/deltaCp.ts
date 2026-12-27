/**
 * Builder ΔCP label — the gear-band headline "is this swap worth it?".
 *
 * ΔCP is `build.cp − currentCp`: the build is scored in the results' reforge
 * mode (projected to +10R6 etc.) while `currentCp` is the equipped gear AS IT
 * IS NOW. So with a reforge mode on, a build identical to the loadout still
 * shows a positive ΔCP — the label says which base it compares against
 * rather than silently mixing the two.
 */
import type { ReforgeMode } from "./solver/engine.js";
import { num } from "./format.js";

/** Text + tooltip for the ΔCP span. `modeLabel` is the reforge mode's chip
 *  label (e.g. "+10R6"); ignored for "disable", where both sides are the
 *  captured gear and the label stays the bare `ΔCP ±X`. `noGems`: the build
 *  was solved without gems, the loadout keeps its own. `transistone`: the build
 *  counts the Transistone potential, the loadout doesn't. */
export function deltaCpLabel(
  deltaCp: number,
  reforgeMode: ReforgeMode,
  modeLabel: string,
  noGems = false,
  transistone = false,
): { text: string; title: string | null } {
  const base = `ΔCP ${deltaCp > 0 ? "+" : ""}${num(Math.round(deltaCp))}`;
  const projected = reforgeMode !== "disable";
  if (!projected && !noGems && !transistone) return { text: base, title: null };
  const how = [projected && `at ${modeLabel}`, transistone && "with Transistone", noGems && "without gems"].filter(Boolean).join(", ");
  return {
    text: `${base} vs equipped (build ${how})`,
    title: [
      projected && `The build is projected to ${modeLabel}; your equipped gear is counted as it is now.`,
      transistone && "The build counts the rolls a Transistone could still give; your equipped gear doesn't.",
      noGems && "The build counts no gem; your equipped gear counts its own.",
    ].filter(Boolean).join(" "),
  };
}
