/**
 * The rule that picks a build among a solve's results when nobody is there to
 * pick it (« Build team », « Re-optimize presets », demand 6 of sevih, 16/12):
 * the best Damage, DPS, EHP or EHP × SPD of the results kept, or the solve's
 * own order (Score, or CP in a CP solve). By default it comes from the hero's
 * class: Striker, Ranger and Mage → Damage, Defender → EHP, Healer → Score.
 *
 * It sorts the results the solve kept (its usual ranking by priority, then
 * the top ones): the engine itself doesn't rank by a rating.
 */
import { effectiveCharacter, type GameData, type Inventory } from "@gear-solver/core";
import type { SolveBuild } from "./types.js";

export type PickRule = "dmg" | "dmgs" | "ehp" | "ehps" | "score";

export const PICK_RULES: ReadonlyArray<{ key: PickRule; label: string }> = [
  { key: "dmg", label: "Damage" },
  { key: "dmgs", label: "DPS" },
  { key: "ehp", label: "EHP" },
  { key: "ehps", label: "EHP × SPD" },
  { key: "score", label: "Score" },
];

export function isPickRule(v: unknown): v is PickRule {
  return typeof v === "string" && PICK_RULES.some((r) => r.key === v);
}

export function pickRuleLabel(rule: PickRule): string {
  return PICK_RULES.find((r) => r.key === rule)!.label;
}

/** The rule a hero of class `cls` (`CCT_*`) gets by default. */
export function defaultRuleOfClass(cls: string | null | undefined): PickRule {
  if (cls === "CCT_ATTACKER" || cls === "CCT_RANGER" || cls === "CCT_MAGE") return "dmg";
  if (cls === "CCT_DEFENDER") return "ehp";
  return "score";
}

/** The default rule of hero `heroUid` (its class); Score without the hero. */
export function defaultRuleOfHero(
  game: Pick<GameData, "characters"> | null | undefined,
  heroes: Inventory["characters"] | null | undefined,
  heroUid: string,
): PickRule {
  const hero = heroes?.find((c) => c.uid === heroUid);
  return defaultRuleOfClass(hero && game ? effectiveCharacter(hero, game.characters).def?.cls : null);
}

/** The build `rule` picks among `builds` (the solve's order): the highest
 *  rating, the earlier on a tie; the first for Score. Null when empty. */
export function pickByRule<B extends Pick<SolveBuild, "ratings">>(builds: readonly B[], rule: PickRule): B | null {
  if (builds.length === 0) return null;
  if (rule === "score") return builds[0]!;
  let best = builds[0]!;
  for (const b of builds) if (b.ratings[rule] > best.ratings[rule]) best = b;
  return best;
}
