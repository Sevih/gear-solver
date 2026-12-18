/**
 * What a hero's maximum leaves out in Heroes › Progress (sevih, 18/12: « il
 * faut prévoir un endroit pour dire que tel ou tel EE je ne veux pas le max »,
 * « on doit pouvoir dire quelque part j'exclus tel arbre ou tel node », « autant
 * mettre des réglages pour tout »).
 * Everything counts by default; a hero's entry lists what doesn't:
 *  - `axes`: whole axes (`AxisId`: level, skills or Core Fusion, affinity,
 *    transcendence, either EE);
 *  - `gift`: Personal Gift trees (their key, `attack`…) or nodes (their id);
 *  - `targets`: an axis aimed below its maximum (sevih, 18/12: « ok pour les
 *    intermédiaires »), by `AxisId`: a level, one level for the four skills,
 *    a `TransStar` for the transcendence. An axis is never both left out and
 *    given a target.
 *
 * A hero is keyed by its base `charId`, as in `trackedHeroes.ts`: one instance
 * per account, the same one after a Core Fusion.
 */
export const HERO_GOALS_KEY = "gs.heroes.goals";

export interface HeroGoal {
  axes?: readonly string[];
  gift?: readonly string[];
  targets?: Readonly<Record<string, number>>;
}

export type HeroGoals = Readonly<Record<string, HeroGoal>>;

export const NO_GOALS: HeroGoals = {};

const listOf = (v: unknown): string[] | null =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x !== ""))] : null;

export function isAxisExcluded(goals: HeroGoals, charId: number | string, axis: string): boolean {
  return goals[String(charId)]?.axes?.includes(axis) ?? false;
}

/** The level a hero's axis aims for below its maximum; undefined = the maximum. */
export function axisTarget(goals: HeroGoals, charId: number | string, axis: string): number | undefined {
  return goals[String(charId)]?.targets?.[axis];
}

/** The Personal Gift trees and nodes a hero leaves out. */
export function giftExcluded(goals: HeroGoals, charId: number | string): ReadonlySet<string> {
  return new Set(goals[String(charId)]?.gift ?? []);
}

/** One list of a hero's entry with `key` in or out; an emptied entry goes. */
function toggle(goals: HeroGoals, charId: number | string, field: "axes" | "gift", key: string, off: boolean): HeroGoals {
  const id = String(charId);
  const { [id]: entry = {}, ...others } = goals;
  const list = (entry[field] ?? []).filter((k) => k !== key);
  if (off) list.push(key);
  const next: HeroGoal = { ...entry, [field]: list };
  if (list.length === 0) delete next[field];
  return Object.keys(next).length === 0 ? others : { ...others, [id]: next };
}

export function setAxisExcluded(goals: HeroGoals, charId: number | string, axis: string, off: boolean): HeroGoals {
  return toggle(off ? setAxisTarget(goals, charId, axis, null) : goals, charId, "axes", axis, off);
}

/** Aim an axis at `value`, or back at its maximum (`null`); either way it is
 *  counted again. */
export function setAxisTarget(goals: HeroGoals, charId: number | string, axis: string, value: number | null): HeroGoals {
  const base = value == null ? goals : toggle(goals, charId, "axes", axis, false);
  const id = String(charId);
  const { [id]: entry = {}, ...others } = base;
  const { [axis]: _old, ...rest } = entry.targets ?? {};
  const targets = value == null ? rest : { ...rest, [axis]: value };
  const next: HeroGoal = { ...entry, targets };
  if (Object.keys(targets).length === 0) delete next.targets;
  return Object.keys(next).length === 0 ? others : { ...others, [id]: next };
}

export function setGiftExcluded(goals: HeroGoals, charId: number | string, key: string, off: boolean): HeroGoals {
  return toggle(goals, charId, "gift", key, off);
}

/** Whole positive levels by axis; null when it isn't a record. */
function targetsOf(v: unknown): Record<string, number> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  return Object.fromEntries(Object.entries(v).filter(([, n]) => Number.isInteger(n) && (n as number) > 0)) as Record<string, number>;
}

/** One hero's entry as stored or imported; undefined when it isn't one. */
export function normalizeHeroGoal(value: unknown): HeroGoal | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  const axes = v.axes === undefined ? [] : listOf(v.axes);
  const gift = v.gift === undefined ? [] : listOf(v.gift);
  const targets = v.targets === undefined ? {} : targetsOf(v.targets);
  if (!axes || !gift || !targets) return undefined;
  for (const a of axes) delete targets[a];
  return { ...(axes.length ? { axes } : {}), ...(gift.length ? { gift } : {}), ...(Object.keys(targets).length ? { targets } : {}) };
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
