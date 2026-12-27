/**
 * The one way the app composes a hero's own sheet, no gear on: Heroes, Presets,
 * the Optimizer and the solver read the same numbers.
 */
import {
  composeCharStats, expToLevel, gameRulesOf, personalGiftOf,
  type Character, type CharacterDef, type ComposedStats, type GameData, type UserGeasLevels,
} from "@gear-solver/core";

/** Null while the game data can't tell (no kit, no codex curve). `meta`: the
 *  hero's effective character (`effectiveCharacter`). `skills`: instead of the
 *  hero's captured ones. */
export function composeHero(
  hero: Character,
  meta: CharacterDef | null | undefined,
  game: GameData | null,
  userGeasLevels: UserGeasLevels | null | undefined,
  userCodexLevel: number | null | undefined,
  skills: Pick<Character["skills"], "first" | "second" | "ultimate"> = hero.skills,
): ComposedStats | null {
  if (!meta?.ingredients || !game?.codexCurve) return null;
  // The level cap row exists only past level 100 (`${star}|${levelMaxStep}`).
  const lbKey = meta.star != null && hero.levelMaxStep > 0 ? `${meta.star}|${hero.levelMaxStep}` : null;
  return composeCharStats(meta.ingredients, game.codexCurve, {
    transStar: hero.stars,
    fusionLevel: hero.fusionLevel,
    level: game.expCharacter ? expToLevel(game.expCharacter, hero.exp) : 100,
    levelMaxModifier: lbKey ? (game.charLevelMax[lbKey]?.statModifierAfter100 ?? 0) : 0,
    levelMaxStep: hero.levelMaxStep,
    evoUnlockLevel: gameRulesOf(game).evoUnlockLevel,
    userGeasLevels,
    personalGift: personalGiftOf(game, hero),
    userSkillLevels: { first: skills.first, second: skills.second, ultimate: skills.ultimate },
    ...(userCodexLevel != null ? { codexLevel: userCodexLevel } : {}),
  });
}
