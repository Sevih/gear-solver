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
import { heroKitOf } from "../../lib/heroKit.js";
import { heroFightOf, inFight, ratedDef, resolveTarget, targetInForce, withTargetCounted } from "../../lib/solver/target.js";
import { givenBuffsOf, sheetBuffsOf, type DeclaredBuffs } from "../../lib/solver/givenBuffs.js";
import type { TeamContext } from "../../lib/teams/teamContext.js";
import type { Character, GameData, Inventory, UserGeasLevels } from "@gear-solver/core";
import { composeCharStats, personalGiftOf, effectiveCharacter, expToLevel, gameRulesOf } from "@gear-solver/core";
import { computeFinalStats, computeFinalStatsInTeam, type TeamBuff } from "../../lib/composeBuild.js";
import { calcBattlePower } from "../../lib/solver/cp.js";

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
  /** The buffs in force (`SolverFilters.buffs`), counted in `current`. */
  buffs?: DeclaredBuffs;
  /** The hero's kit as another target rates it (the one of the solve). */
  kitAgainst: (choice: TargetChoice | null | undefined) => HeroKit;
}

/** Compose the picked hero's full stats (gear included) via the shared
 *  composeBuild helpers, on the hero's effective character (the Core Fusion
 *  variant when fused). Same pipeline the Builds tab uses — so a hero's
 *  Current column here matches their card there. */
export function composeSelected({ inventory, game, selected, userGeasLevels, userCodexLevel, teamBuffs, targetChoice, buffs, team }: {
  inventory: Inventory | null;
  game: GameData | null;
  selected: Character | null;
  userGeasLevels: UserGeasLevels | null;
  userCodexLevel: number | null;
  teamBuffs: readonly TeamBuff[];
  /** The filters' target; the team's own goes first (`targetInForce`). */
  targetChoice: TargetChoice | null | undefined;
  /** The buffs in force: the CHC on the sheet, the others in the damage. */
  buffs?: DeclaredBuffs;
  team: TeamContext | null;
}): SelectedComposition | null {
  if (!inventory || !game || !selected) return null;
  const meta = effectiveCharacter(selected, game.characters).def;
  if (!meta?.ingredients || !game.codexCurve) return null;
  const level = expToLevel(game.expCharacter, selected.exp);
  const lbKey = meta.star != null && selected.levelMaxStep > 0 ? `${meta.star}|${selected.levelMaxStep}` : null;
  const levelMaxModifier = lbKey ? (game.charLevelMax[lbKey]?.statModifierAfter100 ?? 0) : 0;
  const composed = composeCharStats(meta.ingredients, game.codexCurve, {
    transStar: selected.stars,
    fusionLevel: selected.fusionLevel,
    level,
    levelMaxModifier,
    levelMaxStep: selected.levelMaxStep,
    evoUnlockLevel: gameRulesOf(game).evoUnlockLevel,
    userGeasLevels,
    personalGift: personalGiftOf(game, selected),
    userSkillLevels: { first: selected.skills.first, second: selected.skills.second, ultimate: selected.skills.ultimate },
    ...(userCodexLevel != null ? { codexLevel: userCodexLevel } : {}),
  });
  const choice = targetInForce(targetChoice, team?.target);
  const fight = heroFightOf(game, selected, meta, userGeasLevels);
  const profile = { ...ratedDef(meta, choice), ...fight };
  const target = resolveTarget(game, choice, profile, team?.passives?.roster ?? null, buffs);
  const scaling = inFight(composed.scaling, target, buffs);
  const added = [...teamBuffs, ...sheetBuffsOf(buffs)];
  const equippedPieces = inventory.gear.filter((g) => g.equippedBy === selected.uid).map((g) => withTargetCounted(g, target));
  // The CP reads the hero's own sheet; in team context the Current column
  // counts the other members' Talisman mains, as the results do.
  const own = computeFinalStats(composed.noGearStats, scaling, equippedPieces, game);
  const current = added.length > 0
    ? computeFinalStatsInTeam(composed.noGearStats, scaling, equippedPieces, game, added)
    : own;
  // Current-loadout Battle Power — same CalcBattlePower the Builds tab computes,
  // so ΔCP in the gear-band header reads against a faithful baseline. Needs the
  // TransStar UI metadata (showUIStar/starPlus) + equipped EE/Talisman.
  const transRow = meta.ingredients.transcendByStar?.[String(selected.stars)] ?? null;
  const ee = equippedPieces.find((p) => p.slot === "exclusive") ?? null;
  const ooparts = equippedPieces.find((p) => p.slot === "ooparts") ?? null;
  const currentCp = transRow
    ? calcBattlePower({
        stats: own,
        showUIStar: transRow.showUIStar ?? 0,
        starPlus: transRow.starPlus ?? 0,
        skills: selected.skills,
        ee,
        ooparts,
        fused: selected.fusionCharId !== 0,
      })
    : null;
  const sumFlat = (s: { baseValue: number; evoValue: number; awakValue: number }) => s.baseValue + s.evoValue + s.awakValue;
  const baseFlat = { atk: sumFlat(composed.scaling.atk), def: sumFlat(composed.scaling.def), hp: sumFlat(composed.scaling.hp) };
  const dmgStat = meta.dmgStat ?? "atk";
  const { dmgSec, launchBuffs, dmgSkill } = heroKitOf(meta, selected, ee, choice);
  // The Astral Prisms and the buffs in force against the target amplify like the hero's own rates.
  const GIVEN = { vsAtkPct: "vsNamedAtk", vsDefPct: "vsNamedDef" } as const;
  const given = target ? target.given : givenBuffsOf(buffs);
  const prisms = (k: string) => (given?.[GIVEN[k as "vsAtkPct"]] ?? 0) + (target?.twice?.[k as "vsAtkPct"] ?? 0) + (target?.bonus?.[k as "vsAtkPct"] ?? 0) + equippedPieces.reduce((n, p) => n + p.main.reduce((m, l) => m + ((l.stat as string) === k ? l.value : 0), 0), 0);
  const amp = (k: "atk" | "def" | "hp") => 1 + ((composed.scaling[k]?.buffPct ?? 0) + prisms(`vs${k[0]!.toUpperCase()}${k.slice(1)}Pct`)) / 100;
  const dmgAmp = { atk: amp("atk"), def: amp("def"), hp: amp("hp") };
  return { current, currentCp, baseFlat, dmgStat, dmgSec, launchBuffs, dmgAmp, noCrit: meta.noCrit ?? false, dmgSkill, sheet: { baseline: composed.noGearStats, scaling: composed.scaling }, target, profile, kitAgainst: (c) => heroKitOf(meta, selected, ee, c), fight, ...(buffs ? { buffs } : {}) };
}
