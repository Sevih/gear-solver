/**
 * Heroes followed in Heroes › Progress (Settings › Presets & heroes): a switch per base
 * rarity (1★, 2★, 3★), and a choice of its own for the heroes set apart. All
 * followed by default, a hero recruited later included.
 *
 * A hero is keyed by its base `charId` (one instance per account, the same one
 * after a Core Fusion), its rarity being the base hero's.
 */
export const TRACKED_HEROES_KEY = "gs.heroes.tracked";

export const BASE_STARS = [1, 2, 3] as const;
export type BaseStar = (typeof BASE_STARS)[number];

export interface TrackedHeroes {
  /** Base rarities not followed. */
  hiddenStars: readonly BaseStar[];
  /** `charId` → followed or not, only where it differs from the rarity's switch. */
  heroes: Readonly<Record<string, boolean>>;
}

export const ALL_TRACKED: TrackedHeroes = { hiddenStars: [], heroes: {} };

/** What the setting needs of a hero. `star` null = unknown to the game data. */
export interface TrackedHeroRef {
  charId: number | string;
  star: number | null | undefined;
}

const starTracked = (t: TrackedHeroes, star: TrackedHeroRef["star"]): boolean =>
  !(t.hiddenStars as readonly unknown[]).includes(star);

export function isTracked(t: TrackedHeroes, hero: TrackedHeroRef): boolean {
  return t.heroes[String(hero.charId)] ?? starTracked(t, hero.star);
}

/** Follow or not every hero of a rarity: the choices made hero by hero in that
 *  rarity (read in `roster`) go away, so the switch does what it says. */
export function setStarTracked(t: TrackedHeroes, star: BaseStar, on: boolean, roster: readonly TrackedHeroRef[]): TrackedHeroes {
  const ofStar = new Set(roster.filter((h) => h.star === star).map((h) => String(h.charId)));
  return {
    hiddenStars: BASE_STARS.filter((s) => (s === star ? !on : t.hiddenStars.includes(s))),
    heroes: Object.fromEntries(Object.entries(t.heroes).filter(([id]) => !ofStar.has(id))),
  };
}

/** Follow or not one hero; back to its rarity's switch when they agree. */
export function setHeroTracked(t: TrackedHeroes, hero: TrackedHeroRef, on: boolean): TrackedHeroes {
  const id = String(hero.charId);
  const { [id]: _previous, ...others } = t.heroes;
  return { ...t, heroes: on === starTracked(t, hero.star) ? others : { ...others, [id]: on } };
}

/** A stored or imported value; undefined when it isn't one of this setting. */
export function normalizeTrackedHeroes(value: unknown): TrackedHeroes | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const { hiddenStars, heroes } = value as Record<string, unknown>;
  if (!Array.isArray(hiddenStars) || !heroes || typeof heroes !== "object" || Array.isArray(heroes)) return undefined;
  return {
    hiddenStars: BASE_STARS.filter((s) => hiddenStars.includes(s)),
    heroes: Object.fromEntries(Object.entries(heroes).filter((e): e is [string, boolean] => typeof e[1] === "boolean")),
  };
}

/** `usePersistedState` codec: an unreadable value falls back to the default. */
export const TRACKED_HEROES_CODEC = {
  deserialize: (raw: string): TrackedHeroes => {
    const v = normalizeTrackedHeroes(JSON.parse(raw));
    if (!v) throw new Error("not a tracked-heroes value");
    return v;
  },
};
