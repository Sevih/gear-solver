/**
 * The unique effects of a weapon or an accessory against a target
 * (`gear-effects.json`, by the piece's `setId`, at its breakthrough): lines the
 * composer adds up, like a Chaos Module's. Counted against a target only.
 *
 * - Always on: counted (a bonus on some attacks gets their share of the hit and
 *   of the turn). Scaled on the boss's HP, ATK or Effectiveness: ⌊stat × value
 *   / 1000⌋ ‰, capped.
 * - A state, a named effect of the game (Increased ATK…, Marked) or a buff that
 *   builds up: what the Target says (`TargetChoice.on`, keys of `gearKeys`). A
 *   named effect doesn't add up with itself: the weapon's and the accessory's
 *   land in buckets of their own (`namedSlotOf`), the composer keeps the
 *   strongest, the one the player says is there anyway included (`givenBuffs.ts`).
 * - Given to the allies but the wearer (`to: others`): not counted.
 * - A field or a value this version doesn't know: the entry is left out.
 *
 * Pure.
 */
import type { CharacterDef, GameData, GearEffect, GearPiece } from "@gear-solver/core";
import { moduleShareOf } from "../dmgRate.js";
import { isHeroBuff, refuses, type Immunity } from "./givenBuffs.js";

/** What a fight against the target hands the composer, by bucket. */
export type GearLine = { stat: string; value: number };

/** The named effects of the game, each a family that doesn't add up with itself. */
export const NAMED_BUCKETS = ["vsNamedAtk", "vsNamedDef", "vsNamedEff", "vsNamedSpd", "vsNamedChc", "vsNamedChd", "vsNamedPen", "vsMarked", "vsTargetDef"] as const;
export type NamedBucket = (typeof NAMED_BUCKETS)[number];
/** The accessory's bucket of a family: `<bucket>Acc`. The weapon's is the family's own. */
export type NamedAccBucket = `${NamedBucket}Acc`;
export const namedSlotOf = (bucket: NamedBucket, slot: "weapon" | "accessory"): NamedBucket | NamedAccBucket => (slot === "weapon" ? bucket : `${bucket}Acc`);

/** Keys of `TargetChoice.on` the effects read. */
export const gearKeys = {
  named: (id: number) => `gear:tt${id}`,
  stacks: (effect: string) => `gear:${effect}`,
  state: (en: string) => `gear:state:${en}`,
  lostHp: "gear:lostHp",
  /** Shared with the kits' « per buff on the hero » (`countKeys`). */
  heroBuffs: "count:heroBuffs",
} as const;

/** Most buffs on a hero the Target asks for. */
export const MOST_BUFFS = 20;

const FIELDS = new Set(["buff", "effect", "apply", "values", "skills", "range", "to", "scale", "per", "notCritical", "target", "state", "trigger", "turns", "chances", "cooldowns", "stacks", "tooltipId"]);
const TRIGGERS = new Set(["before_attack", "after_action", "after_kill", "after_crit", "after_non_attack", "battle_start", "turn_start", "turn_start_debuffed", "when_hit", "when_hit_by_aoe"]);
const STAT: Readonly<Record<string, { bucket: string; named: NamedBucket; apply: GearEffect["apply"] }>> = {
  atk: { bucket: "vsAtkPct", named: "vsNamedAtk", apply: "rate" }, def: { bucket: "vsDefPct", named: "vsNamedDef", apply: "rate" },
  eff: { bucket: "vsEffPct", named: "vsNamedEff", apply: "rate" }, spd: { bucket: "vsSpdRate", named: "vsNamedSpd", apply: "rate" },
  chc: { bucket: "vsCritRate", named: "vsNamedChc", apply: "add" }, crit_dmg: { bucket: "vsCritDmg", named: "vsNamedChd", apply: "add" },
  pen: { bucket: "vsPen", named: "vsNamedPen", apply: "add" },
};

/** Whether this version reads every field and value of `e`. */
export function knownGearEffect(e: GearEffect): boolean {
  const ok = Object.keys(e).every((k) => FIELDS.has(k)) && Array.isArray(e.values) && e.values.length > 0
    && (e.trigger === undefined || TRIGGERS.has(e.trigger)) && (e.per === undefined || e.per === "lost_hp" || e.per === "hero_buffs")
    && (e.to === undefined || e.to === "team" || e.to === "others" || e.to === "target")
    && Object.keys(e.target ?? {}).every((k) => k === "boss" || k === "broken" || k === "irregular")
    && (e.scale === undefined || (["target", "wearer"].includes(e.scale.of) && ["hp", "atk", "def", "eff"].includes(e.scale.stat)));
  if (!ok) return false;
  if (e.effect === "dmg") return e.apply === "rate";
  if (e.effect === "dmg_red") return e.apply === "add" && e.to === "target";
  if (e.effect === "marked") return e.apply === "mult" && e.to === "target";
  if (e.effect === "def" && e.to === "target") return e.apply === "rate" && e.tooltipId !== undefined;
  return STAT[e.effect]?.apply === e.apply && e.to !== "target";
}

/** Whether the entry is ever counted for its wearer. */
const forWearer = (e: GearEffect): boolean => e.to !== "others" && !e.target?.irregular && e.scale?.of !== "wearer";

/** The bucket a named effect lands in, null when it has none. */
function namedBucketOf(e: GearEffect): NamedBucket | null {
  if (e.tooltipId === undefined) return null;
  if (e.effect === "marked") return "vsMarked";
  if (e.effect === "def" && e.to === "target") return "vsTargetDef";
  return STAT[e.effect]?.named ?? null;
}

/** The value of a named effect in its bucket, display units. */
const namedValue = (e: GearEffect, v: number): number => (e.effect === "marked" ? (v - 1000) / 10 : Math.abs(v) / 10);

/** What the effects need of the fight. */
export interface GearFight {
  table: NonNullable<GameData["gearEffects"]>;
  on: Readonly<Record<string, number>>;
  kit: Pick<CharacterDef, "bestSkill" | "rotation" | "attackRange">;
  broken: boolean;
  hp?: number; atk?: number; eff?: number;
  /** The boss's. */
  immunity?: Immunity;
  /** Buff Enhancement is on the hero (`givenBuffs.ts`). */
  enhanced?: boolean;
}

/** How many times `e` counts in `fight`: 0 when it doesn't. */
function timesOf(e: GearEffect, effect: string, fight: GearFight): number {
  const { on } = fight;
  if (e.target?.broken && !fight.broken) return 0;
  if (e.state && !(on[gearKeys.state(e.state.en)] ?? 0)) return 0;
  if (e.tooltipId !== undefined) return (on[gearKeys.named(e.tooltipId)] ?? 0) > 0 ? 1 : 0;
  if (e.stacks) return Math.max(0, Math.min(e.stacks, Math.floor(on[gearKeys.stacks(effect)] ?? 0)));
  if (e.trigger) return (on[gearKeys.stacks(effect)] ?? 0) > 0 ? 1 : 0;
  if (e.per === "hero_buffs") return Math.max(0, Math.min(MOST_BUFFS, Math.floor(on[gearKeys.heroBuffs] ?? 0)));
  return 1;
}

/** The lines of `piece`'s unique effect in `fight`. */
export function gearEffectLines(piece: Pick<GearPiece, "slot" | "setId" | "breakthrough">, fight: GearFight): GearLine[] {
  if ((piece.slot !== "weapon" && piece.slot !== "accessory") || !piece.setId) return [];
  const list = fight.table[piece.setId];
  if (!list) return [];
  const tier = Math.max(0, Math.min(Math.floor(piece.breakthrough ?? 0), 4));
  const out: GearLine[] = [];
  for (const e of list) {
    if (!knownGearEffect(e) || !forWearer(e)) continue;
    const n = timesOf(e, piece.setId, fight);
    let v = (e.values[Math.min(tier, e.values.length - 1)] ?? 0) * n;
    if (!v) continue;
    const named = namedBucketOf(e);
    if (named) {
      if (refuses(fight.immunity ?? {}, named)) continue;
      // Twice on one piece: the strongest.
      const stat = namedSlotOf(named, piece.slot), value = namedValue(e, v) * (fight.enhanced && isHeroBuff(named) ? 2 : 1), had = out.find((l) => l.stat === stat);
      if (!had) out.push({ stat, value }); else had.value = Math.max(had.value, value);
      continue;
    }
    if (e.per === "lost_hp") v = Math.floor(v * Math.max(0, Math.min(100, fight.on[gearKeys.lostHp] ?? 0)) / 100);
    if (e.scale) {
      const stat = fight[e.scale.stat as "hp" | "atk" | "eff"];
      if (stat == null) continue;
      v = Math.min(Math.floor(stat * v / 1000), e.scale.cap);
    }
    if (!v) continue;
    if (e.effect === "dmg_red") { out.push({ stat: "vsDmg", value: -v / 10 }); continue; }
    if (e.effect !== "dmg") { out.push({ stat: STAT[e.effect]!.bucket, value: v / 10 }); continue; }
    const share = e.skills || e.range
      ? moduleShareOf({ value: v, ...(e.skills ? { skills: e.skills as never } : {}), ...(e.range ? { range: e.range === "all" ? "ALL" : "SINGLE" } : {}) }, fight.kit)
      : { hit: 1, turn: 1 };
    const [hit, turn] = e.notCritical ? ["vsNoCritHit", "vsNoCritTurn"] : ["vsHitDmg", "vsTurnDmg"];
    if (share.hit) out.push({ stat: hit!, value: (v / 10) * share.hit });
    if (share.turn) out.push({ stat: turn!, value: (v / 10) * share.turn });
  }
  return out;
}

/** What the Target asks the player about the effects `ids`, one row per key. */
export interface GearCondition {
  key: string;
  /** 1: a box; more: a count up to it. */
  max: number;
  /** What each effect that asks it gives, display units, with the pieces' names. */
  gives: Array<{ what: string; names: string[] }>;
  /** What the player is asked. */
  when: string;
  /** The named effect it is about, if any. */
  bucket?: NamedBucket;
}

const EFFECT_LABEL: Readonly<Record<string, string>> = { dmg: "DMG", atk: "ATK", def: "DEF", eff: "EFF", spd: "SPD", chc: "CHC", crit_dmg: "CHD", pen: "PEN" };
const NAMED_TEXT: Readonly<Record<NamedBucket, string>> = {
  vsNamedAtk: "its Increased Attack is active", vsNamedDef: "its Increased Defense is active", vsNamedEff: "its Increased Effectiveness is active",
  vsNamedSpd: "its Increased Speed is active", vsNamedChc: "its Increased Critical Hit Chance is active", vsNamedChd: "its Increased Critical Damage is active",
  vsNamedPen: "its Increased Penetration is active", vsMarked: "the boss is Marked by it", vsTargetDef: "its Decreased Defense is on the boss",
};

/** The questions the effects `ids` (setIds, with a name each) ask, in order. */
export function gearConditionsOf(table: GameData["gearEffects"], ids: ReadonlyMap<string, string>): GearCondition[] {
  const rows = new Map<string, GearCondition>();
  const add = (key: string, max: number, what: string, when: string, name: string, bucket?: NamedBucket) => {
    const row = rows.get(key) ?? { key, max, gives: [], when, ...(bucket ? { bucket } : {}) };
    const same = row.gives.find((g) => g.what === what);
    if (!same) row.gives.push({ what, names: [name] }); else if (!same.names.includes(name)) same.names.push(name);
    rows.set(key, row);
  };
  for (const [id, name] of ids) for (const e of table?.[id] ?? []) {
    if (!knownGearEffect(e) || !forWearer(e)) continue;
    const top = e.values[e.values.length - 1] ?? 0;
    const named = namedBucketOf(e);
    const what = `${top > 0 ? "+" : ""}${top / 10}% ${EFFECT_LABEL[e.effect] ?? e.effect}`;
    if (e.state) add(gearKeys.state(e.state.en), 1, what, e.state.en, name);
    else if (named && e.tooltipId !== undefined) add(gearKeys.named(e.tooltipId), 1, `${named === "vsTargetDef" ? "−" : "+"}${namedValue(e, top)}% ${named === "vsMarked" ? "damage" : named === "vsTargetDef" ? "boss DEF" : EFFECT_LABEL[e.effect] ?? ""}`, NAMED_TEXT[named], name, named);
    else if (e.stacks) add(gearKeys.stacks(id), e.stacks, `${what} each`, "its stacks", name);
    else if (e.trigger) add(gearKeys.stacks(id), 1, what, "its effect is active", name);
    else if (e.per === "lost_hp") add(gearKeys.lostHp, 100, `up to ${what}`, "% of Health the hero is missing", name);
    else if (e.per === "hero_buffs") add(gearKeys.heroBuffs, MOST_BUFFS, `${what} each`, "buffs on the hero", name);
  }
  return [...rows.values()];
}

/** The effects `ids` give the allies but not their wearer: never counted. */
export function gearForOthers(table: GameData["gearEffects"], ids: ReadonlyMap<string, string>): string[] {
  return [...ids].filter(([id]) => (table?.[id] ?? []).some((e) => e.to === "others")).map(([, name]) => name);
}
