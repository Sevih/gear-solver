/**
 * What a hero's maximum leaves out in Heroes › Progress (sevih, 18/12: « il
 * faut prévoir un endroit pour dire que tel ou tel EE je ne veux pas le max »,
 * « on doit pouvoir dire quelque part j'exclus tel arbre ou tel node », « autant
 * mettre des réglages pour tout »).
 * Everything counts by default; a hero's entry lists what doesn't:
 *  - `axes`: whole axes (`AxisId`: level, skills or Core Fusion, affinity,
 *    transcendence, either EE);
 *  - `gift`: Personal Gift trees (their key, `attack`…) or nodes (their id).
 *
 * A hero is keyed by its base `charId`, as in `trackedHeroes.ts`: one instance
 * per account, the same one after a Core Fusion.
 */
export const HERO_GOALS_KEY = "gs.heroes.goals";

export interface HeroGoal {
  axes?: readonly string[];
  gift?: readonly string[];
}

export type HeroGoals = Readonly<Record<string, HeroGoal>>;

export const NO_GOALS: HeroGoals = {};

const listOf = (v: unknown): string[] | null =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x !== ""))] : null;

export function isAxisExcluded(goals: HeroGoals, charId: number | string, axis: string): boolean {
  return goals[String(charId)]?.axes?.includes(axis) ?? false;
}

/** The Personal Gift trees and nodes a hero leaves out. */
export function giftExcluded(goals: HeroGoals, charId: number | string): ReadonlySet<string> {
  return new Set(goals[String(charId)]?.gift ?? []);
}

/** One list of a hero's entry with `key` in or out; an emptied entry goes. */
function toggle(goals: HeroGoals, charId: number | string, field: keyof HeroGoal, key: string, off: boolean): HeroGoals {
  const id = String(charId);
  const { [id]: entry = {}, ...others } = goals;
  const list = (entry[field] ?? []).filter((k) => k !== key);
  if (off) list.push(key);
  const next: HeroGoal = { ...entry, [field]: list };
  if (list.length === 0) delete next[field];
  return Object.keys(next).length === 0 ? others : { ...others, [id]: next };
}

export function setAxisExcluded(goals: HeroGoals, charId: number | string, axis: string, off: boolean): HeroGoals {
  return toggle(goals, charId, "axes", axis, off);
}

export function setGiftExcluded(goals: HeroGoals, charId: number | string, key: string, off: boolean): HeroGoals {
  return toggle(goals, charId, "gift", key, off);
}

/** One hero's entry as stored or imported; undefined when it isn't one. */
export function normalizeHeroGoal(value: unknown): HeroGoal | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  const axes = v.axes === undefined ? [] : listOf(v.axes);
  const gift = v.gift === undefined ? [] : listOf(v.gift);
  if (!axes || !gift) return undefined;
  return { ...(axes.length ? { axes } : {}), ...(gift.length ? { gift } : {}) };
}

/** The whole setting; undefined when it isn't one. Unreadable or empty
 *  entries are dropped, the others kept. */
export function normalizeHeroGoals(value: unknown): HeroGoals | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out: Record<string, HeroGoal> = {};
  for (const [id, entry] of Object.entries(value)) {
    const goal = normalizeHeroGoal(entry);
    if (goal && Object.keys(goal).length > 0) out[id] = goal;
  }
  return out;
}

/** Backup merge (`map` shape): an imported entry replaces the stored one. */
export const isHeroGoal = (value: unknown): boolean => normalizeHeroGoal(value) !== undefined;

/** `usePersistedState` codec: an unreadable value falls back to the default. */
export const HERO_GOALS_CODEC = {
  deserialize: (raw: string): HeroGoals => {
    const v = normalizeHeroGoals(JSON.parse(raw));
    if (!v) throw new Error("not a hero-goals value");
    return v;
  },
};
