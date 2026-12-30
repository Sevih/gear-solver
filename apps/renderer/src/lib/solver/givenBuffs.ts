/**
 * The buffs the player says are on the hero in this fight, and the Decreased
 * Defense and Marked on the boss (the Target's « Buffs in force »): counted for
 * every build, whatever puts them on (an ally, the hero's own skills), with a
 * boss or against the reference enemy.
 *
 * At the game's standard values, the same on every such buff of its tables
 * (named effects, `GearEffect.tooltipId`). A named effect doesn't add up with
 * itself: the composer keeps the strongest of this one, the weapon's and the
 * accessory's; the Increased Penetration an attack carries is held to the same
 * (`FinalStats.vsSharedPen`).
 *
 * Buff Enhancement (`ENHANCE_BUFF`) doubles the hero's named stat buffs, not
 * the boss's debuffs: those declared here, those of the pieces
 * (`gearEffectLines`) and the Increased Penetration an attack carries
 * (`Launch.enhanced`). The game sets a buff's value when it puts it on: only
 * those given after it are doubled, in the order of the skill's list. Demiurge
 * Saeran's Ultimate puts it first, its DEF and CHD after it.
 *
 * The CHC buff alone also enters the sheet (`sheetBuffsOf`), as a team buff:
 * the bounds, the Score and the gems then aim for 100 % with it, so nothing is
 * spent past the cap. The CP doesn't count it.
 *
 * Pure.
 */
import type { TeamBuff } from "../composeBuild.js";
import type { NamedBucket } from "./gearEffects.js";
import type { TargetChoice } from "./target.js";

export interface GivenBuff {
  /** Key in `SolverFilters.buffs`. */
  key: string;
  /** Null: no stat of its own (`ENHANCE_BUFF`). */
  bucket: NamedBucket | null;
  /** The game's id of the effect, and its standard value, display units. */
  tooltipId: number;
  value: number;
  what: string;
  name: string;
  /** Shown only for a hero whose damage reads this stat. */
  reads?: "def" | "eff";
}

export const GIVEN_BUFFS: readonly GivenBuff[] = [
  { key: "buff:atk", bucket: "vsNamedAtk", tooltipId: 7, value: 30, what: "+30% ATK", name: "Increased Attack" },
  { key: "buff:pen", bucket: "vsNamedPen", tooltipId: 8, value: 30, what: "+30% PEN", name: "Increased Penetration" },
  { key: "buff:chc", bucket: "vsNamedChc", tooltipId: 11, value: 50, what: "+50% CHC", name: "Increased Critical Hit Chance" },
  { key: "buff:chd", bucket: "vsNamedChd", tooltipId: 12, value: 50, what: "+50% CHD", name: "Increased Critical Damage" },
  { key: "buff:spd", bucket: "vsNamedSpd", tooltipId: 15, value: 30, what: "+30% SPD", name: "Increased Speed" },
  { key: "buff:def", bucket: "vsNamedDef", tooltipId: 6, value: 50, what: "+50% DEF", name: "Increased Defense", reads: "def" },
  { key: "buff:eff", bucket: "vsNamedEff", tooltipId: 9, value: 100, what: "+100% EFF", name: "Increased Effectiveness", reads: "eff" },
  { key: "buff:bossDef", bucket: "vsTargetDef", tooltipId: 17, value: 50, what: "−50% boss DEF", name: "Decreased Defense on the boss" },
  { key: "buff:marked", bucket: "vsMarked", tooltipId: 36, value: 15, what: "+15% damage", name: "Boss Marked" },
  { key: "buff:enhance", bucket: null, tooltipId: 92, value: 100, what: "×2 stat buffs", name: "Buff Enhancement" },
];

/** The buffs declared, by `GivenBuff.key`: its value. Only the CHC's can differ
 *  from the game's: one typed for a team member before the buffs were here. */
export type DeclaredBuffs = Readonly<Record<string, number>>;

/** Of the CHC buff, the one the sheet counts. */
export const CHC_BUFF = "buff:chc";

/** Doubles the hero's stat buffs. */
export const ENHANCE_BUFF = "buff:enhance";
export const enhanced = (declared: DeclaredBuffs | undefined): boolean => (declared?.[ENHANCE_BUFF] ?? 0) > 0;

/** Whether the named effect of `bucket` is a stat buff of the hero: what Buff
 *  Enhancement doubles, never what is on the boss. */
export const isHeroBuff = (bucket: NamedBucket | null): boolean => bucket !== null && bucket !== "vsTargetDef" && bucket !== "vsMarked";

/** What `b` gives as declared, Buff Enhancement counted; 0 when it isn't on. */
export const valueInForce = (declared: DeclaredBuffs | undefined, b: GivenBuff): number =>
  (declared?.[b.key] ?? 0) * (isHeroBuff(b.bucket) && enhanced(declared) ? 2 : 1);

/** `declared` with `b` on (at the game's value) or off; undefined for none left. */
export function withBuff(declared: DeclaredBuffs | undefined, b: GivenBuff, on: boolean): DeclaredBuffs | undefined {
  const { [b.key]: _was, ...rest } = declared ?? {};
  const next = on ? { ...rest, [b.key]: b.value } : rest;
  return Object.keys(next).length > 0 ? next : undefined;
}

/** Stored buffs, the unknown and the malformed left out; undefined for none. */
export function readBuffs(v: unknown): DeclaredBuffs | undefined {
  const from = v && typeof v === "object" ? v as Record<string, unknown> : {};
  const out: Record<string, number> = {};
  for (const b of GIVEN_BUFFS) {
    const n = from[b.key];
    if (typeof n === "number" && n > 0) out[b.key] = b.key === CHC_BUFF ? Math.min(100, Math.max(1, Math.round(n))) : b.value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** `f` as stored, its buffs read (`readBuffs`), those a first version kept in
 *  the target (`TargetChoice.on`) included. */
export function withBuffsRead<F extends { target?: TargetChoice | null; buffs?: DeclaredBuffs }>(f: F): F {
  const on = f.target?.on ?? {};
  const old = GIVEN_BUFFS.filter((b) => on[b.key]);
  if (old.length === 0 && f.buffs === undefined) return f;
  const { buffs: _stored, ...rest } = f;
  const buffs = readBuffs({ ...Object.fromEntries(old.map((b) => [b.key, b.value])), ...f.buffs });
  const target = old.length > 0 ? { target: { ...f.target!, on: Object.fromEntries(Object.entries(on).filter(([k]) => !k.startsWith("buff:"))) } } : {};
  return { ...rest, ...target, ...(buffs ? { buffs } : {}) } as F;
}

/** What the declared buffs add to the sheet: the CHC. */
export function sheetBuffsOf(declared: DeclaredBuffs | undefined): TeamBuff[] {
  const value = (declared?.[CHC_BUFF] ?? 0) * (enhanced(declared) ? 2 : 1);
  return value > 0 ? [{ stat: "critRate", value, percent: true, fromBuff: true, stacks: true }] : [];
}

/** What a boss is immune to (`BossTarget`). */
export interface Immunity { immune?: readonly string[]; statImmune?: readonly string[] }

/** Whether a boss with `im` refuses the named effect of `bucket`. */
export const refuses = (im: Immunity, bucket: NamedBucket | null): boolean =>
  (bucket === "vsTargetDef" && !!im.statImmune?.includes("ST_DEF")) || (bucket === "vsMarked" && !!im.immune?.includes("BT_MARKING"));

/** `enhanced`: Buff Enhancement is on the hero, counted in the values already. */
export type GivenBuffs = Partial<Record<NamedBucket, number>> & { enhanced?: true };

/** The buffs declared that hold against a boss with `im`; undefined for none. */
export function givenBuffsOf(declared: DeclaredBuffs | undefined, im: Immunity = {}): GivenBuffs | undefined {
  const out: GivenBuffs = enhanced(declared) ? { enhanced: true } : {};
  for (const b of GIVEN_BUFFS) if (b.bucket && (declared?.[b.key] ?? 0) > 0 && !refuses(im, b.bucket)) out[b.bucket] = valueInForce(declared, b);
  return Object.keys(out).length > 0 ? out : undefined;
}
