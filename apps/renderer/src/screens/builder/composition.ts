/**
 * Builder selected-hero composition — the composed snapshot the right-column
 * panels read.
 */
import type { LaunchBuffs } from "../../lib/launchBonus.js";
import type { HeroKit } from "../../lib/heroKit.js";
import type { DamageTarget, HeroFight, TargetChoice, TargetHeroDef } from "../../lib/solver/target.js";
import type { DmgRate } from "../../lib/dmgRate.js";
import type { DmgSkillInfo } from "../../lib/dmgSkill.js";
import type { FinalStats, FinalStatsBaseline, ScalingMap } from "../../lib/composeBuild.js";

/** Composed snapshot for the selected hero — drives the Stats panel readout
 *  and (eventually) the solver scoring baseline. Null when no hero is picked
 *  or the composer lacked the ingredients to run. */
export interface SelectedComposition {
  current: FinalStats;
  /** In-game Battle Power of the hero's CURRENT loadout (CalcBattlePower, same
   *  evaluator the Builds tab uses) — the baseline a selected build's `cp` is
   *  diffed against to show ΔCP. Null when the star UI metadata is missing. */
  currentCp: number | null;
  /** Hero's no-gear base flat (base+evo+awak) for ATK/DEF/HP — what a %-sub
   *  tick scales against (gear-independent). Powers the flat-vs-% panel. */
  baseFlat: { atk: number; def: number; hp: number };
  /** Hero's damage-scaling stat (ATK default; DEF/HP exceptions) + the
   *  damage drawn from other stats (`dmgRatesOf`) — fed to `computeCheapRatings` for the damage panel. */
  dmgStat: "atk" | "def" | "hp";
  dmgSec?: readonly DmgRate[];
  /** PEN and damage of the hero's own attacks (`launchBuffsOf`). */
  launchBuffs: LaunchBuffs;
  /** Per-stat (1 + buffRate) amplifier: a +1% sub on a scaling stat raises the
   *  final stat by `base × 1% × dmgAmp[stat]`. */
  dmgAmp: { atk: number; def: number; hp: number };
  /** Hero can never crit (permanent crit-disable passive) — the dmg panel then
   *  evaluates at 0% crit instead of the crit cap, and CHD reads as dead. */
  noCrit: boolean;
  /** Best-skill factor the offensive ratings are scaled by (label + ×factor,
   *  `missing` when the hero has no skill data → ×1.00 fallback). Drives the
   *  Dmg/DmgS/Mcd/McdS tooltips + header badge. */
  dmgSkill: DmgSkillInfo;
  /** The hero's gearless sheet (the composer's `noGearStats` + `scaling`) —
   *  what the gear band's "why this piece?" values a piece on. */
  sheet: { baseline: FinalStatsBaseline; scaling: ScalingMap };
  /** The Optimizer's target as the hero meets it, null without one. `current`
   *  counts the lines in force against it, apart from the sheet (`vsDmg`). */
  target: DamageTarget | null;
  /** What a target reads of the hero, and the part that isn't their kit. */
  profile: TargetHeroDef;
  fight: HeroFight;
  /** The hero's kit as another target rates it (the one of the solve). */
  kitAgainst: (choice: TargetChoice | null | undefined) => HeroKit;
}
