/**
 * What a hero's damage reads of their kit: the buffs that count, the best skill
 * and the rotation, in the form a target rates them (`TargetChoice.form`). One
 * place for the solver, the presets and the Optimizer's Current column. Pure.
 */
import type { Character, CharacterDef, GearPiece } from "@gear-solver/core";
import { dmgRatesOf, type DmgRate } from "./dmgRate.js";
import { dmgSkillInfo, type DmgSkillInfo } from "./dmgSkill.js";
import { launchBuffsOf, type LaunchBuffs } from "./launchBonus.js";
import { ratedDef, type TargetChoice } from "./solver/target.js";

export interface HeroKit {
  /** The hero's definition, its kit the rated form's. */
  def: CharacterDef;
  dmgSec: DmgRate[] | undefined;
  launchBuffs: LaunchBuffs;
  dmgSkill: DmgSkillInfo;
}

/** `ee`: the one worn, null for none. */
export function heroKitOf(
  base: CharacterDef, c: Pick<Character, "stars" | "fusionLevel">, ee: Pick<GearPiece, "enhanceLevel"> | null, choice: TargetChoice | null | undefined,
): HeroKit {
  const def = ratedDef(base, choice);
  return {
    def,
    dmgSec: dmgRatesOf(def, c.stars, ee),
    launchBuffs: launchBuffsOf(def, c.stars, ee, c.fusionLevel),
    dmgSkill: { ...dmgSkillInfo(def.bestSkill, def.rotation), ...(base.form ? { form: def === base ? "normal" : "transformed" } : {}) },
  };
}
