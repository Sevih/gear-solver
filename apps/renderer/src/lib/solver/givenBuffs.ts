/**
 * The buffs the player says are on the hero in this fight, and the Decreased
 * Defense and Marked on the boss (the Target's « Buffs in force »): counted for
 * every build, whatever puts them on (an ally, the hero's own skills).
 *
 * At the game's standard values, the same on every such buff of its tables
 * (named effects, `GearEffect.tooltipId`). A named effect doesn't add up with
 * itself: the composer keeps the strongest of this one, the weapon's and the
 * accessory's; the Increased Penetration an attack carries is held to the same
 * (`FinalStats.vsSharedPen`).
 *
 * Pure.
 */
import type { NamedBucket } from "./gearEffects.js";

export interface GivenBuff {
  /** Key in `TargetChoice.on`. */
  key: string;
  bucket: NamedBucket;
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
];

/** What a boss is immune to (`BossTarget`). */
export interface Immunity { immune?: readonly string[]; statImmune?: readonly string[] }

/** Whether a boss with `im` refuses the named effect of `bucket`. */
export const refuses = (im: Immunity, bucket: NamedBucket | null): boolean =>
  (bucket === "vsTargetDef" && !!im.statImmune?.includes("ST_DEF")) || (bucket === "vsMarked" && !!im.immune?.includes("BT_MARKING"));

export type GivenBuffs = Partial<Record<NamedBucket, number>>;

/** The buffs ticked in `on` that hold against a boss with `im`; undefined for none. */
export function givenBuffsOf(on: Readonly<Record<string, number>> | undefined, im: Immunity): GivenBuffs | undefined {
  const out: GivenBuffs = {};
  for (const b of GIVEN_BUFFS) if ((on?.[b.key] ?? 0) > 0 && !refuses(im, b.bucket)) out[b.bucket] = b.value;
  return Object.keys(out).length > 0 ? out : undefined;
}
