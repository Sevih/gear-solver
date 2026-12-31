/**
 * Shapes of the distilled game-data tables (data/derived/*.json, produced by
 * outerpedia's datagen solver generator, mirrored in data/derived/). The app
 * loads these and hands them to the parser.
 */
import type { LineupContent } from "./lineups.js";

/** ItemOptionTemplet entry. Discriminated by shape (`buffId` present or not):
 *  - IOT_STAT: `{ st, ap, v }` — directly carries the stat encoding.
 *  - IOT_BUFF: `{ buffId }`    — defers to BuffsTable, indexed by enhancement level.
 *    Talisman (ooparts) main stats live here; EE mains too. An EE main row
 *    also carries `st` / `ap` / `f` / `max` (outerpedia A89, no `v`). */
export interface StatOption {
  st: string; // ST_ATK, ST_CRITICAL_RATE, ...
  ap: string; // OAT_ADD | OAT_RATE
  v: number;  // raw per-tick value
}
export interface BuffOption {
  buffId: string;
  /** EE main rows only (`ST_HIT_AP` / `ST_KILL_AP`, `OAT_ADD`): the stat of
   *  the line the client adds to an EE from +1 on (`m_ExclusiveStatOption`),
   *  worth `min(enhanceLevel × f, max)` — `OptionFactor` / `OptionMaxValue`.
   *  Absent on the other IOT_BUFF rows and from tables synced before A89. */
  st?: string;
  ap?: string;
  f?: number;
  max?: number;
}
export type OptionDef = StatOption | BuffOption;
export type OptionsTable = Record<string, OptionDef>;

/** Per-buff entry — extends a StatOption with the combat-only flag for
 *  EE conditional mains (e.g. `BID_CEQUIP_MAIN_DMG_WATER`: DMG +X% vs
 *  Water targets only). The flag flows into `RolledStat.combatOnly` so
 *  the stat aggregators skip them; UI still surfaces them as main
 *  stats. Unset / false = unconditional contribution.
 *
 *  `name` is the in-game label resolved at build time from TextSystem
 *  (e.g. "DMG Increase vs Water", "Gains AP when hit"). Forwarded to
 *  `RolledStat.name` so the UI renders the wording the player sees
 *  in-game instead of the synthesized short stat label. */
export interface BuffLevelEntry extends StatOption {
  combatOnly?: boolean;
  name?: string;
  /** Raw `CET_*` element of a buff under `BuffConditionType` TARGET_ELEMENT
   *  (EE mains, Chaos reactor ELEM lines): it only applies against a target
   *  of that element. Never deduce it from the buff id (the reactor's
   *  `…_DARK_…` buffs carry CET_LIGHT and vice versa). Absent from tables
   *  synced before the Chaos equipment. */
  targetElement?: string;
  /** Raw `BUFF_TYPE` when not BT_STAT_PREMIUM (the datagen omits that one):
   *  an Astral Prism's BT_STAT_SINGULARITY / BT_STAT_CHAOS_LIFT /
   *  BT_STAT_WORLD_BOSS applies in that content only (`CBuff`, dungeon mode). */
  type?: string;
}
/** Per-buff stat table: BuffID → [stat entry at enhance level 0..N]. Used
 *  to resolve IOT_BUFF main stats on talismans + EE. */
export type BuffsTable = Record<string, BuffLevelEntry[]>;

export interface EquipmentDef {
  slot: string;
  grade: string | null;
  star: number | null;
  classLimit: string | null;
  setId: string | null;
  /** Armor 4-piece set ID (1..21). Helmet/armor/gloves/boots carry this in
   *  `SetOptionID` — distinct from `setId` which holds the unique-option set
   *  for weapons/accessories. The displayed badge is `armorSetIcon` below
   *  (the setId-to-icon mapping is non-linear). */
  armorSetId: string | null;
  name: string | null;
  mainGroup: string | null;
  subGroup: string | null;
  /** Item art filename without extension, served at /img/equipment/<image>.webp. */
  image: string | null;
  /** Unique-option icon filename (ItemSpecialOptionTemplet.IconName), served at /img/ui/effect/<effectIcon>.webp. */
  effectIcon: string | null;
  /** Armor 4-piece set icon filename — resolved at build time by outerpedia's
   *  datagen from its equipment sets view (the setId-to-icon order is
   *  non-linear). Served at /img/ui/effect/<armorSetIcon>.webp. Null on
   *  non-armor pieces. */
  armorSetIcon: string | null;
  /** Class restriction display name (Striker/Mage/Ranger/Defender/Healer). null when unrestricted. */
  class: string | null;
  /** `ItemTemplet.ItemEnchantCostRate`, in ‰ of the Exp curve (outerpedia
   *  A89): every enhance threshold of the piece is scaled by it
   *  (`levelFromExp`). Omitted when 0 (raw curve), and from tables synced
   *  before A89. */
  enchantCostRate?: number;
  /** Scrap fields (outerpedia G73), absent from tables synced before them:
   *  `ItemTemplet.CanSell` / `SellPrice` (gold) and `CanDissolve` with the
   *  dissolve rewards — `assets` by asset type (`AT_GOLD` = gold), `items` by
   *  item id (`game.items`), each a min..max roll. Read by the Inventory's
   *  scrap-value line (`lib/inventory/scrapValue.ts`). */
  canSell?: boolean;
  sellPrice?: number;
  canDissolve?: boolean;
  dissolve?: EquipmentDissolve | null;
}
export type EquipmentTable = Record<string, EquipmentDef>;

/** The scrap fields an `EquipmentDef` carries, also on a Chaos reactor or
 *  module (`ChaosEquipmentData`), where they are optional the same way. */
export type ScrapFields = Pick<EquipmentDef, "canSell" | "sellPrice" | "canDissolve" | "dissolve">;

/** What dissolving one piece returns (`EquipmentDef.dissolve`). */
export interface EquipmentDissolve {
  assets: Array<{ type: string; min: number; max: number }>;
  items: Array<{ id: string; min: number; max: number }>;
}

/** Main-stat enhancement scaling tables (outerpedia's `datagen/generators/enhance.ts`). */
export interface EnhanceData {
  enhanceFactor: number;        // +40% per enhance level (stored as 0.4, applied as 1 + factor × lv, lv = 0..10 → ×5 at +10)
  tierFactor: number;           // +0.05 per breakthrough tier
  maxEnhanceLevel: number;      // 10
  singularity: { activation: number; steps: number[] };  // ascended (lv 11..15) extras
  /** `${slot}|${grade}|${star}` → cumulative Exp threshold at levels 0..maxEnhanceLevel. */
  expCurves: Record<string, number[]>;
  /** Gem slots of the gem-bearing pieces (outerpedia B62): the base count by
   *  grade, plus the slots each enhance tier unlocks per slot (`exclusive`,
   *  `ooparts`). Optional: a cache synced before B62 doesn't carry it — read
   *  through `gameRulesOf` (rules.ts), which falls back to `DEFAULT_RULES`. */
  gemSlots?: EnhanceGemSlots;
  /** Reforge budget (outerpedia B62): per-sub tick cap, reforge count by
   *  star, extra reforges of an ascended 6★. Optional, same fallback. */
  reforge?: EnhanceReforge;
}

/** `enhance.json › gemSlots`. */
export interface EnhanceGemSlots {
  baseByGrade: Record<string, number>;
  unlocks: Record<string, { enhanceLevel: number; slots: number }[]>;
}

/** `enhance.json › reforge`. `countByStar` is keyed by star ("1".."6"). */
export interface EnhanceReforge {
  maxTicksPerSub: number;
  countByStar: Record<string, number>;
  ascendedBonus: number;
}

export interface SetEffect {
  st: string;
  ap: string;
  v: number;
}
/** One `IOT_BUFF` effect of a set tier, in the game's raw enums (outerpedia B53).
 *  The client puts them in `m_ItemSetBuffTempletList`, off the stat sheet: for
 *  display only, never read by the sheet nor the CP. */
export interface SetCombatEffect {
  buffId: string;
  /** `BuffTemplet.Type` (`BT_DMG_REDUCE`, `BT_STAT_OWNER_LOST_HP_RATE`, …). */
  type: string;
  /** Stat of a stat-shaped buff (`ST_ATK`, `ST_SPEED`, …). */
  st?: string;
  ap?: string;
  /** Raw and signed (‰ for a rate); absent on a valueless buff (`BT_IMMUNE`). */
  v?: number;
  /** `ME`, `ENEMY_TEAM`, … */
  target: string;
  /** Trigger condition (`OWNER_HAS_BUFF`, …); the prose words it. */
  cond?: string;
}
export interface SetLevel {
  level: number;
  /** Engine-facing resolved stat (kept for solver scoring). Null when the
   *  set has no stat at this tier — e.g. Revenge has no 2-pc effect. */
  p2: SetEffect | null;
  p4: SetEffect | null;
  /** UI-facing localized prose pulled by outerpedia's datagen from its
   *  equipment sets view — canonical wording per tier (e.g.
   *  "Attack +30%", "Increases damage dealt against targets inflicted with
   *  Break by 35%"). Null when no curated string exists. */
  p2_desc: string | null;
  p4_desc: string | null;
  /** Breakthroughs that put a piece at this level (`ItemSpecialOptionTemplet
   *  .BreakLimitCount`; today level 1 = [0,1,2,3], level 2 = [4]). Optional:
   *  a cache synced before outerpedia added it has none (see `set-level.ts`). */
  breakLimitCounts?: number[];
  /** When this row is the 4-pc one, the 2-pc bonus is dropped (`IgnoreLowSet`;
   *  today Penetration, Speed and Bursting at level 1, Fortification at
   *  level 2). Optional, same as `breakLimitCounts`. */
  ignoreLowSet?: boolean;
  /** The tier's combat effects (`IOT_BUFF`), `null` for a 2-pc / 4-pc without
   *  one. Display only. Optional: a cache synced before outerpedia B53 has none. */
  combatEffects?: { p2: SetCombatEffect[] | null; p4: SetCombatEffect[] | null };
}
export interface SetDef {
  name: string | null;
  /** Narrative description from the game's locale (TextItem) - text like
   *  "Increases Attack. Requires at least 2 pieces to activate.". Null if
   *  the build pipeline didn't see a DescID for this set. */
  desc: string | null;
  levels: SetLevel[];
}
export type SetsTable = Record<string, SetDef>;

/** Per-item base unique-option passive — the "Destruction" / "Aurora" /
 *  etc. effect on a weapon or accessory. Resolved from `ItemTemplet
 *  .UniqueOptionID` → `ItemSpecialOptionTemplet[uoID]` (gives the
 *  DescID + BuffID) → `TextSkill[DescID]` (the localized template with
 *  `[Value]`, `[Rate]`, `[Turn]` placeholders) and `BuffTemplet[BuffID]`
 *  rows (one row per Level, Level = breakthrough tier + 1).
 *
 *  `name` is the canonical effect title ("Destruction"). `textByTier[bt]`
 *  is the fully resolved English description for breakthrough tier `bt`
 *  (0..4). The build pipeline fills the placeholders at build time so
 *  the UI consumes plain text — no per-render templating needed. */
export interface EquipmentPassive {
  name: string | null;
  /** Index 0 = T0 (BuffTemplet Level 1) … index 4 = T4 (Level 5).
   *  Length matches the BuffTemplet level count (5 for the standard
   *  weapon / accessory unique options). */
  textByTier: string[];
  /** Sheet stats of the passive, indexed like `textByTier` (breakthrough 0..4,
   *  BuffTemplet Level = bt + 1). Present only when one of the passive's buffs
   *  lands on the character sheet (hidden buffs included); raw values, `v` in
   *  ‰ for `OAT_RATE`, sign kept (Phantasm Necrosis: `ST_SPEED OAT_RATE −300`).
   *  The parser pushes them as `fromBuff` mains (`source: "uniquePassive"`),
   *  so they feed the stat's buff rate like the core passive. Absent → the
   *  passive is combat-only text. */
  statsByTier?: Array<Array<{ st: string; ap?: string; v: number }>>;
}
/** Keyed by `ItemID` (the equipment item's ID) — every weapon and
 *  accessory has a row (most other slots don't carry a unique-option
 *  passive). Missing key means the build pipeline saw no resolvable
 *  passive (no UniqueOptionID, no DescID, no BuffID, …). */
export type EquipmentPassivesTable = Record<string, EquipmentPassive>;

/** Talisman / EE passive — fundamentally different from equipment
 *  passives: instead of one passive that scales across breakthrough
 *  tiers (T0..T4), talismans and EE expose a SHORT LIST of tiers
 *  (typically 1 base + 1 optional `+10 unlock` upgrade). Each tier:
 *    - `unlockLevel`: enhance level needed to activate (1 = always
 *      active when equipped; 10 = unlocks at +10).
 *    - `isAdd`: when true, the tier ADDS to the base (both effects
 *      active together when unlocked). When false, it UPGRADES the
 *      base (same effect, stronger value — the base is hidden once
 *      the upgrade activates).
 *    - `desc`: fully resolved English description with
 *      `<color=#hex>…</color>` tags + substituted `[Value]/[Rate]/…`
 *      placeholders. UI renders via GameText.
 *  Source: `ItemTemplet.UniqueOptionID` is comma-separated (`base[, lv10]`);
 *  each fragment resolves to an ItemSpecialOptionTemplet row whose
 *  Level / IsAdd populate this tier's metadata. */
export interface MultiTierPassiveTier {
  unlockLevel: number;
  isAdd: boolean;
  desc: string;
}
export interface MultiTierPassive {
  name: string | null;
  tiers: MultiTierPassiveTier[];
}
/** Keyed by `ItemID` — present for talisman / exclusive-equipment items
 *  where UniqueOptionID resolves to one or more multi-tier rows. */
export type MultiTierPassivesTable = Record<string, MultiTierPassive>;

/** Talisman / EE gem — one of the 5 swappable stones the player slots in
 *  the substat positions. The in-game encoding (`OptionID` in the captured
 *  SubOptionList) packs all 9 stats × 6 levels into 54 consecutive IDs
 *  starting at 15001 (15001..15009 = lv1 ATK/DEF/HP/CRC/CHD/EFF/RES/DMG+/DMG-
 *  in that exact order; 15010..15018 = lv2; … 15046..15054 = lv6).
 *
 *  Extends `StatOption` so `resolveOption` consumes it directly to produce
 *  the displayed value. `type` is the image filename fragment served at
 *  `/img/items/TI_GEM_<type>_<level>.webp` (ATK / Def / Heal / CriRate /
 *  CriDmgRate / BuffChance / BuffResist / DMG_INCREASE / DMG_REDUCE).
 *  `level` is the gem tier 1..6. */
export interface GemDef extends StatOption {
  type: string;
  level: number;
}
/** Keyed by the gem's OptionID (15001..15054). */
export type GemsTable = Record<string, GemDef>;

/** Singularity Equip unique options — every BuffID that an ascended (+15)
 *  piece can roll, regardless of whether the contribution applies to the
 *  character stat sheet. Two families today:
 *   - Unconditional (`combatOnly: false`): `BT_STAT_PREMIUM` with no
 *     condition — DMG_BOOST / DMG_REDUCE_RATE that always apply, routed
 *     via `SetBuffPremiumValue` → `BuffValueRate` per CalcFinalStat.
 *   - Combat-only (`combatOnly: true`): conditional / turn-duration buffs
 *     (`TARGET_HAS_BUFF`, `TARGET_ELEMENT`, `SKILL_START`, …) that don't
 *     show on the character sheet but DO appear as the rolled effect on
 *     the gear — collected here so the inventory UI can display them.
 *
 *  Math-side aggregators (`composeCharStats`, `aggregateGearBuckets`)
 *  MUST skip `combatOnly: true` entries; the engine forwards the flag
 *  through `RolledStat.combatOnly` from `parse.ts`.
 *
 *  Shape extends `StatOption` so `resolveOption` consumes it directly.
 *  `name` carries the in-game narrative label (e.g. "DMG Increase to
 *  target") resolved at build time via TextSkill[NameID]; null when
 *  TextSkill isn't available. */
export interface SingularityOption extends StatOption {
  name: string | null;
  /** Rich in-game description from TextSkill[DescID] — keeps the original
   *  `<color=#hex>…</color>` tags (e.g. the grade letter wrap and the
   *  per-mille value already baked into the string). UI renders these via
   *  the `GameText` component. Null when the checkout is missing. */
  desc: string | null;
  combatOnly: boolean;
}
export type SingularityOptionsTable = Record<string, SingularityOption>;

/** Chaos equipment (client 1.4.23, `chaos-equipment.json`). A reactor rolls
 *  one line per `slots` entry (`MainOptionGroupID`, one group per slot) from
 *  `reactorGroups`; the line ids are `WSItemData.OptionList` and their values
 *  live in `options.json` (stat lines) / `buffs.json` (ELEM lines). A module
 *  carries one Unique Effect (`WSItemData.SpecialOptionID`), described in
 *  `chaos-module-options.json`. Neither has an enhance curve: a line is worth
 *  its table value. Reactors and modules may carry the scrap fields
 *  (`ScrapFields`, R-130): they are not in `equipment.json`. */
export interface ChaosEquipmentData {
  reactors: Record<string, { grade: string; slots: string[] } & ScrapFields>;
  /** Group id → its lines; `grade` = `OptionGrade` (1 = the strongest). */
  reactorGroups: Record<string, Array<{ id: string; grade: number; weight: number }>>;
  modules: Record<string, { grade: string; classLimit: string; group: string } & ScrapFields>;
  /** Astral Prisms by sub-option id (a Chaos piece's `SubOptionList`). Not
   *  modelled yet: their buffs only apply in one content each
   *  (`BT_STAT_SINGULARITY`, `BT_STAT_CHAOS_LIFT`, `BT_STAT_WORLD_BOSS`). */
  prisms?: Record<string, { item: string; element: string; buffId: string }>;
}

/** One effect of a Chaos module's Unique Effect (`BuffTemplet` row). */
export interface ChaosModuleEffect {
  buffId: string;
  /** `BuffTemplet.Type`: `BT_STAT_PREMIUM` lands on the stat sheet, the rest
   *  is combat-only. */
  type: string;
  st?: string;
  ap?: string;
  v?: number;
  target: string;
  cond?: string;
  /** The attacks it works on; absent = all, or a table older than the field. */
  skills?: LaunchSkill[];
  /** Works on the Dual Attack alone. */
  dualOnly?: boolean;
  /** The stat `cond` compares with the target's (`ST_ATK`, `ST_BUFF_CHANCE`…). */
  condStat?: string;
}

/** A module Unique Effect line, keyed by its `SpecialOptionID`. `effect` is
 *  the game's effect id without the level (`UO_MODULE_ATTACKER_01`, the
 *  DEFFENDER / PREIST typos kept), the key a reco's `Module` names; `level`
 *  1 is the strongest. */
export interface ChaosModuleOption {
  group: string;
  classLimit: string;
  effect: string;
  level: number;
  /** `OptionGrade` (1 = SSS … 10 = E); optional, a table synced before it
   *  existed doesn't carry it. */
  grade?: number;
  weight: number;
  buffId: string;
  name: string | null;
  desc: string | null;
  combatOnly: boolean;
  combatEffects: ChaosModuleEffect[];
}
export type ChaosModuleOptionsTable = Record<string, ChaosModuleOption>;

/** EE level-gated permanent passive — `StatOption` plus an enhance-level
 *  unlock threshold. Two observed thresholds: `1` (always-on once equipped —
 *  e.g. some healers' +100% EFF) and `10` (unlocks at +10 — e.g. Caren's
 *  `BID_CEQUIP_2000089_ADD` +20% DEF). Combat-only base effects (`BT_STAT`,
 *  `SKILL_START`, `TurnDuration ≥ 0`) are filtered out at build time. */
export interface EePassiveDef extends StatOption {
  /** EE enhance level needed to activate. `1` means always on when equipped. */
  levelThreshold: number;
}
/** Keyed by the EE's GroupID, which matches the item's `ItemID` (and the first
 *  fragment of its `UniqueOptionID`) per the observed EE data shape. */
export type EePassivesTable = Record<string, EePassiveDef[]>;

/** A 16-field stat delta — every contribution to a character's no-gear sheet
 *  flows through this shape. `*Pct` are %-multipliers on the relevant base
 *  stat (folded into the compound formula by `composeCharStats`). EFF/RES are
 *  integer points matching the in-game display.
 *
 *  `effRate` / `resRate` carry **OAT_RATE** buff contributions on EFF/RES in
 *  display % units (50 = +50%). They route through the in-game
 *  `BuffValueRate` channel — multiplicative on `combined` per `CalcFinalStat`
 *  — so they CANNOT be pre-baked to a flat `eff` add without diverging
 *  whenever `combined` ≠ `baseForRate.eff`. Example: Notia core
 *  `core_passive_buff_chance` +50% EFF on baseline 170 → in-game 255, baked
 *  approximation gives 240 (off by 15). */
export interface StatBlock {
  atk: number; def: number; hp: number; spd: number;
  chc: number; chd: number; pen: number;
  dmgInc: number; dmgRed: number;
  eff: number; res: number;
  effRate: number; resRate: number;
  atkPct: number; defPct: number; hpPct: number;
}

/** Codex (Hero Archive) %-multiplier curve indexed by codex level (0..11).
 *  Lv 0 = no codex, Lv 11 = max. Account-wide — same for every char. */
export type CodexCurve = Array<{ atkPct: number; defPct: number; hpPct: number }>;

/** A per-stat lv 1 / lv 100 anchor pair. Min and max are extracted from
 *  CharacterTemplet *_Min / *_Max — the composer interpolates linearly to
 *  the captured level (and scales past lv 100 with the LB modifier). */
export interface StatBracket { min: number; max: number }

/** Raw ingredients extracted per character — the web layer composes them
 *  with the captured user progression (level, TransStar, …). All systems
 *  (codex / Geas / Skill_8) are always-on per the in-game stat sheet. */
export interface CharacterIngredients {
  /** lv 1 / lv 100 anchors for every base stat. Stats where min == max
   *  (typically SPD / CHC / CHD / EFF for most chars) don't grow with level. */
  base: {
    atk: StatBracket; def: StatBracket; hp: StatBracket; spd: StatBracket;
    chc: StatBracket; chd: StatBracket; eff: StatBracket; res: StatBracket;
  };
  /** Per-EvolutionLevel cumulative stat row. The key matches `TransStar` in
   *  the in-game tree — at TransStar N the character has unlocked every row
   *  with EvolutionLevel ≤ N. */
  evoByLevel: Record<string, StatBlock>;
  /** Per-TransStar transcend %-bonuses + the Skill_8 level + UI star fields.
   *  `showUIStar` / `starPlus` are sourced from CharacterTranscendentTemplet
   *  and feed the CalcBattlePower formula (star_bonus = showUIStar×500 +
   *  starPlus×120). Keys are TransStar (2..9 / 3..9 depending on BasicStar). */
  transcendByStar: Record<string, {
    atkPct: number; defPct: number; hpPct: number;
    skillLevel: number;
    showUIStar: number;
    starPlus: number;
  }>;
  /** Skill_22 always-on class passive stats (already at max level). */
  classPassive: StatBlock;
  /** Skill_8 transcendent-skill stats keyed by SkillLevel. Always applied —
   *  matches the in-game character sheet (e.g. D.Luna's CRC 21 / CHD 230 /
   *  PEN 30 only reproduce with the Skill_8 lv4 contributions included). */
  skill8ByLevel: Record<string, StatBlock>;
  /** User-leveled skill passives. S1 / S2 / S3 map to the captured
   *  `First` / `Second` / `Ultimate` skill levels. Each entry is the
   *  cumulative buff at that SkillLevel (buff progression follows the
   *  floor convention: at SkillLv L we use the highest BuffLevel ≤ L —
   *  Ame S2 Lv5 = BuffLv4 = +25% CHC since no BuffLv5 exists). Empty
   *  object when the skill has no permanent self-stat passive. */
  s1ByLevel: Record<string, StatBlock>;
  s2ByLevel: Record<string, StatBlock>;
  s3ByLevel: Record<string, StatBlock>;
  /** Legacy encoding of the Core Fusion passive (Skill_23, only present on
   *  `27xxxxx` char IDs): a single block at max SkillLevel whatever the
   *  fusion tier, its OAT_RATE speed pre-baked as flat `spd`. Read only as a
   *  fallback when `corePassiveByFusion` is absent (cache synced before
   *  outerpedia emitted it). Null for non-core chars or when the Skill_23
   *  buffs are combat-only; absent from contract format 2 on. */
  corePassive?: StatBlock | null;
  /** Core Fusion passive (Skill_23) per fusion tier: keys "1".."5", all five
   *  always present on a fused char; a ZERO block when the tier carries no
   *  sheet buff. `spdPct` is the OAT_RATE speed in raw display % (4.3 =
   *  +4.3 %), applied as a buff rate on the whole speed; `spd` stays flat
   *  only. Optional: absent on non-fused chars and in a cache synced before
   *  the field existed — `composeCharStats` then falls back to
   *  `corePassive`. */
  corePassiveByFusion?: Record<string, StatBlock & { spdPct: number }>;
  /** Geas — per-node table of awakening contributions that apply to this
   *  char (element/class/subclass scope). Outer key = NodeID matching the
   *  GiftID in the captured `/gift/info` GiftList. Each entry carries:
   *   - `source`: "stat" when the underlying rows are IOT_STAT (direct stat
   *     adds, in-game shown in the WHITE portion of each stat), or "buff"
   *     when they're IOT_BUFF (BT_STAT_PREMIUM buffs, in-game bundled into
   *     the YELLOW investment delta).
   *   - `levels`: per-level cumulative StatBlock (not delta — at level N the
   *     value IS the total bonus, not adds-to-prior).
   *  When no capture is available the runtime composer falls back to the
   *  per-node max level. */
  geasByNode: Record<string, AwakeningNode>;
}

/** One awakening node (Geas or Personal Gift): `source` "stat" for IOT_STAT
 *  rows (WHITE part of the sheet), "buff" for BT_STAT_PREMIUM IOT_BUFF rows
 *  (YELLOW delta); `levels` the CUMULATIVE block at each node level. */
export interface AwakeningNode { source: "stat" | "buff"; levels: Record<string, StatBlock> }

/** Personal Gift (client 1.4.23, `personal-gift.json`): the per-character
 *  awakening trees (AwakeningType PERSONAL). The nodes are shared by every
 *  character, their LEVELS are per character (`Character.personalGift`).
 *  The client sums them with the Geas (`GetApplicableAwakeningNodes`), out
 *  of PvP / RTA (`IsChaosGrowthExcludedContent`, a context the tool lacks).
 *  Only the nodes with a sheet effect are listed: the main nodes (a level
 *  cap) and the combat-only buffs are left out, as in `geasByNode`. */
export interface PersonalGiftTable { byNode: Record<string, AwakeningNode> }

/** Per-node Geas levels owned by the user account — mirrors `GiftList` from
 *  the captured `/gift/info` payload (`GiftID` == `NodeID`). Account-wide,
 *  shared by every character; the per-char applicability is already baked
 *  into each `geasByNode`. */
export type UserGeasLevels = Record<string, number>;

/** A permanent passive a hero gives their team (`characters.json`
 *  `teamPassives`). Two lines of a hero that differ by their tier only
 *  (`minStars`, `level`, `eeLevel`) replace each other, the highest reached
 *  counts; all the others add up, between heroes too. */
export interface TeamPassive {
  from: "transcend" | "skill" | "ee";
  /** `transcend`: the stars it needs, a `transcendByStar` key; absent = always on. */
  minStars?: number;
  /** `skill`: the skill, with the level it needs (`fusion`: the Core Fusion
   *  tier; absent = always on). */
  skill?: "S1" | "S2" | "S3" | "class" | "fusion";
  level?: number;
  /** `ee`: the enhancement it needs. */
  eeLevel?: number;
  /** A stat, `dmg` (damage dealt), `dmg_boss` (to bosses) or `dmg_taken`
   *  (positive = LESS damage taken). An effect the app doesn't know is ignored. */
  effect: string;
  /** `add` adds to the stat, `rate` multiplies it. */
  ap: "add" | "rate";
  /** Raw: ‰, but points for SPD, EFF and RES in `add`. */
  value: number;
  /** `team` = the bearer too, `others` = all but them. */
  to: "team" | "others";
  /** The members it serves, as `cls` / `element`; absent = all. */
  class?: string;
  element?: string;
  /** The condition it needs; absent = none. */
  when?: string;
  /** Counted once per this: `value` for each debuff on the target. */
  per?: "target_debuffs";
  /** Dual Attacks only. */
  dualOnly?: true;
  /** Already on the bearer's own sheet (never on the others'). */
  inSheet?: true;
  /** Lost when the bearer dies; absent = stays. */
  endsOnDeath?: true;
}

/** A skill a damage bonus can be limited to: the base skill without its burst
 *  states, or the three burst states. */
export type DamageSkill = "S1" | "S2" | "S3" | "burst";

/** One buff that adds min(stat × ratio, 1000) ‰ to the hero's damage rate. */
export interface StatDamageBonus {
  stat: "atk" | "def" | "hp" | "spd" | "eff" | "crc";
  ratio: number;
  /** The skills it applies to; absent = all. */
  skills?: DamageSkill[];
  /** The stars it needs, a `transcendByStar` key; absent = always on. */
  minStars?: number;
}

/** An attack, each burst apart. */
export type LaunchSkill = "S1" | "S2" | "S3" | "B1" | "B2" | "B3";

/** One buff that gives PEN, or damage, to the attack being launched
 *  (`lib/launchBonus.ts`). */
export interface LaunchBonus {
  /** Two entries of one `id` don't add up. */
  id: string;
  /** ‰ added to the sheet's PEN (1000 at most in all) or to the damage rate;
   *  skills at max level. */
  value: number;
  /** The attacks it applies to; absent = all. */
  skills?: LaunchSkill[];
  /** It is the game's Increased Penetration effect: two of them don't add up. */
  shared?: boolean;
  /** What the enemy must be. `weak`: the hero has the element advantage. */
  target?: { boss?: boolean; element?: string; class?: string; weak?: boolean; singularity?: boolean; irregular?: boolean; broken?: boolean };
  /** A state of the fight the player would have to say. */
  state?: { en: string };
  /** `value` counts once per: ally missing from the team of four, empty places
   *  included (0 to 3, given by the player); enemy missing from the four, on
   *  the attacks that hit them all, added past the rate's floor (4 − the
   *  boss's `enemies`); stack of the hero's own resource (given, `max`); buff
   *  or debuff on the hero, buff on the team, buff or debuff on the target
   *  (given; the target's buffs it always has and the debuffs the attack
   *  puts on before it hits are added: `BossTarget.buffs`, `ownDebuffs`). */
  per?: "missing_ally" | "missing_enemy" | "own_stack" | "hero_buffs" | "hero_debuffs" | "team_buffs" | "target_buffs" | "target_debuffs";
  /** The most stacks, for `own_stack`. */
  max?: number;
  /** The most it adds in all, ‰ (the game's limited families). */
  cap?: number;
}

/** One DoT an attack puts on the enemy, at the skill's max level
 *  (`lib/dots.ts`). Two entries of one `id` are two DoTs that tick apart. */
export interface SkillDot {
  id: string;
  /** `BT_DOT_*`. */
  type: string;
  /** The hero's stat a tick reads (`atk`, `hp`, `eff`), or `targetHp`: the enemy's Max HP. */
  stat: string;
  /** Damage of a tick, ‰ of `stat`. */
  rate: number;
  /** Ticks; −1 = no end. */
  turns: number;
  /** ‰, before the enemy's resistance. */
  chance: number;
  stacks?: number;
  /** Neither DEF nor PEN nor damage reduction. */
  ignoresDef?: boolean;
  ignoreResist?: boolean;
  /** One at a time on the enemy. */
  unique?: boolean;
  /** What the enemy must be: a boss, the only one left. */
  target?: { boss?: boolean; alone?: boolean };
  /** The hero has the element advantage. */
  when?: "advantage";
  /** A state of the fight the player would have to say. */
  state?: { en: string };
  /** From, or below, this enhancement of the EE worn; 1 = from +0. */
  eeFrom?: number;
  eeBelow?: number;
}

/** ‰ added to the ticks of the DoTs of `types`; they add up. */
export interface DotBoost {
  id: string;
  value: number;
  types: string[];
  from: "kit" | "transcend" | "fusion" | "ee";
  minStars?: number;
  minFusion?: number;
  levelThreshold?: number;
  target?: { boss?: boolean };
  state?: { en: string };
}

/** What a combat form brings in place of the hero's own (`CharacterDef.form`). */
export const FORM_FIELDS = ["dmgSec", "kitDmgSec", "kitPen", "kitDmg", "advantage", "bestSkill", "rotation", "attackRange", "ownDebuffs", "dots", "dotBoost"] as const;
type FormField = (typeof FORM_FIELDS)[number];

export interface CharacterDef {
  name: string | null;
  /** In-game display prefix for limited/alt-class variants (e.g. "Gnosis"
   *  for Gnosis Dahlia, "Mystic Sage" for M.S.Ame, "Midnight Rush" for
   *  Mr.Skadi). Resolved from CharacterTemplet.NickNameID, gated by
   *  CharacterExtraTemplet.ShowNickName=True. Null when the char doesn't
   *  display a prefix in-game (e.g. Aer's nickname "Slacker Surfer Knight"
   *  exists in TextCharacter but ShowNickName is false). */
  nickname: string | null;
  cls: string | null;
  element: string | null;
  star: number | null;
  /** Favourite present type (`present_01`…), the key into `HeroGrowthTable.gifts`.
   *  Absent from a cache synced before the field existed. */
  gift?: string;
  recommendSetId: string | null;
  /** Stat this character's skill damage scales off, when it's NOT ATK — the
   *  solver's offensive ratings (`dmg`/`dmgs`/`mcd`) score against it instead.
   *  e.g. Caren → "def", HP-scalers → "hp". Omitted (→ "atk") for the ~106
   *  ATK-scaling majority. Sourced from outerpedia's damage-calc per-char buffs
   *  (`scaling_swap`). The swap's constant ratio is intentionally dropped — it
   *  doesn't change same-hero build ranking. */
  dmgStat?: "def" | "hp";
  /** The kit's buffs that turn a stat into damage, one entry per buff: each
   *  adds min(stat × ratio, 1000) ‰ to the damage rate (e.g. D.Stella →
   *  [{stat:"hp", ratio:0.03}], Ryu Lion → [{stat:"spd", ratio:2.5}]). Unlike
   *  the main swap, these DO shift ranking (they value a second stat). Read
   *  through `lib/dmgRate.ts`. */
  kitDmgSec?: StatDamageBonus[];
  /** `kitDmgSec` as the app read it up to 2.7.0: the highest ratio per stat,
   *  without the skills nor the stars. Read when `kitDmgSec` is absent (older
   *  cache), never with it. */
  dmgSec?: Array<Pick<StatDamageBonus, "stat" | "ratio">>;
  /** The same, carried by the hero's EE: counted when it is worn, from
   *  enhancement `levelThreshold` on (1 = from +0), as in `ee-passives.json`.
   *  e.g. K.Tamamo → [{stat:"eff", ratio:1.2, levelThreshold:1}]. */
  eeDmgSec?: Array<StatDamageBonus & { levelThreshold: number }>;
  /** Affinity: the stat it raises in a fight, never on the sheet, and by how
   *  much at each affinity level of `steps` (they add up). */
  trust?: { stat: "atk" | "def" | "hp"; steps: Array<[level: number, value: number]> };
  /** Damage the day's Quirk Infusion adds to the rate, ‰, for the one hero given
   *  it; absent for a hero whose infusion does something else. */
  giftInfusion?: number;
  /** PEN the hero's attacks have on their own, the sheet's apart; `minStars` as
   *  in `kitDmgSec`, `minFusion` the Core Fusion level it needs. Absent = none, or a cache older than the field. */
  kitPen?: Array<LaunchBonus & { minStars?: number; minFusion?: number }>;
  /** The same, from the EE worn (`levelThreshold` as in `eeDmgSec`). */
  eePen?: Array<LaunchBonus & { levelThreshold: number }>;
  /** Damage the hero's attacks add to their own rate, beside DMG+, and the same
   *  from their EE. What the stats decide is in `kitDmgSec`, what the team gets in
   *  `teamPassives`. */
  kitDmg?: Array<LaunchBonus & { minStars?: number; minFusion?: number }>;
  eeDmg?: Array<LaunchBonus & { levelThreshold: number }>;
  /** How many enemies each damaging attack hits: `ALL`, `SINGLE`, or a `DOUBLE…`
   *  (two) that is neither for a Chaos Module. */
  attackRange?: Partial<Record<LaunchSkill, string>>;
  /** The debuffs each attack puts on the enemy before it hits, by type (one
   *  per debuff), that count for its own « per debuff on the target »
   *  (`LaunchBonus.per`) unless the boss is immune (`BossTarget.immune`). */
  ownDebuffs?: Partial<Record<LaunchSkill, string[]>>;
  /** The damage over time each attack puts on the enemy, and what raises it
   *  (kit, transcendence, EE); absent = none, or a cache older than the field. */
  dots?: Partial<Record<LaunchSkill, SkillDot[]>>;
  dotBoost?: DotBoost[];
  /** The hero transformed in a fight: their kit then. It replaces the hero's own,
   *  a field it lacks counting as none; stats, element, class, affinity and EE
   *  stay the hero's. */
  form?: { id: string } & Partial<Pick<CharacterDef, FormField>>;
  /** The attacks that count as having the element advantage whatever the
   *  enemy's element, from the kit and from the EE. */
  advantage?: Array<Omit<LaunchBonus, "value" | "shared"> & { minStars?: number; minFusion?: number }>;
  eeAdvantage?: Array<Omit<LaunchBonus, "value" | "shared"> & { levelThreshold: number }>;
  /** What the hero gives their team for the whole fight (`lib/teams/teamPassives.ts`);
   *  absent = nothing, or a cache older than the field. */
  teamPassives?: TeamPassive[];
  /** True when the hero's passive permanently zeroes crit (`crit_rate -100
   *  always` — Rhona / K.Tamamo / G.Nella): they can never crit, so CHD is dead
   *  and the dmg model must NOT assume the crit cap. */
  noCrit?: boolean;
  /** The hero's STRONGEST skill hit (S1/S2/S3 at max level, burst states
   *  included when they replace the base skill): `factor` is the total skill
   *  factor in ‰ of the damage stat (1670 = ×1.67 — SkillLevelTemplet
   *  DamageFactor × the per-clip hit total of the strongest state, per
   *  outerpedia's damage engine). Multi-hit skills are the SUM of their hits.
   *  The solver's per-hit ratings (`dmg`/`mcd`) multiply their 100%-factor
   *  base by it (the per-turn `dmgs`/`mcds` use `rotation`, falling back to
   *  it) — a per-hero constant, so single-hero
   *  ranking never moves; it makes the numbers comparable across heroes.
   *  `unresolvedHits`: the winner's hit chain is unknown in the data, the
   *  factor is the skill's full value (approximation). Omitted when the
   *  generator has no offensive skill data for the hero → the app falls back
   *  to ×1.00 and says so. DoTs are apart (`dots`). */
  bestSkill?: { slot: "S1" | "S2" | "S3"; burst?: 1 | 2 | 3; factor: number; unresolvedHits?: true };
  /** The hero's cooldown ROTATION: the hero casts, every turn, the strongest
   *  skill that is ready (S3 > S2 > S1, game cooldowns `Cool` / `StartCool`);
   *  `factorPerTurn` is the average skill factor per turn over the repeating
   *  `cycle` (in turns), in ‰ of the damage stat like `bestSkill.factor`;
   *  `uses` counts each skill's casts in one cycle. Bursts and AP are not
   *  modeled, DoTs are apart (`dots`). `factors`: each skill's own factor, in ‰ (optional). `approx`: a cast's hit chain is unresolved in the data (its
   *  factor is the skill's full value). Emitted by outerpedia's solver
   *  generator next to `bestSkill`. The per-TURN ratings (`dmgs`/`mcds`) use
   *  it; the per-HIT ones (`dmg`/`mcd`) keep `bestSkill`. Optional: absent in
   *  a cache synced before the field existed → the app falls back to
   *  `bestSkill`, never an error. */
  rotation?: { factorPerTurn: number; cycle: number; uses: { S1: number; S2: number; S3: number }; factors?: { S1: number; S2: number; S3: number }; approx?: true };
  /** Null only if calc-stats couldn't find a row (defensive fallback). */
  ingredients: CharacterIngredients | null;
}
export type CharactersTable = Record<string, CharacterDef>;

/** Cumulative XP threshold to reach each level (ExpCharacterTemplet). Index = level;
 *  slot 0 is unused. Cap is element 120 (game max level). */
export type ExpCharacterCurve = number[];

/** CharacterMaxLevelTemplet keyed by `${BasicStar}|${Step}`. Step 0 is implicit
 *  (no break, MaxLevel=100). `statModifierAfter100` feeds the per-level growth
 *  formula for stats unlocked above level 100. */
export interface LevelBreakRow {
  requireLevel: number;
  maxLevel: number;
  statModifierAfter100: number;
}
export type CharLevelMaxTable = Record<string, LevelBreakRow>;

/** Sorted (ascending by `requiredCount`) thresholds from `ArchiveBonusTemplet`.
 *  Maps a user's total `ArchiveCharacterRewardInfo` reward count to a codex
 *  level 1..11 (the row from `CharacterArchiveStatTemplet`). Account-wide. */
export type ArchiveBonusCurve = Array<{ requiredCount: number; level: number }>;

/** Cumulative `TrustExp` needed to reach each Trust level. Index = Trust level
 *  (slot 0 unused, caps at index 100); value = the `TrustExp` threshold. The
 *  in-game Trust system caps at level 100 (850 000 TrustExp). */
export type TrustExpCurve = number[];

/** Per-tier Trust buff — flat add to ATK / DEF / HP. `TrustBuffTemplet` emits
 *  these in declared order (5×ATK, 5×DEF, 5×HP); the game rule for which tier
 *  unlocks at which Trust level is "every 20 levels = +1 tier" (max 5 at Lv
 *  100). Not read: in-game Trust never shows on the character sheet, and a
 *  hero only gets the one stat of `CharacterDef.trust`, counted in a fight. */
export interface TrustBuffEntry {
  tier: number;
  buffId: string;
  stat: string;
  apply: string;
  value: number;
}
export type TrustBuffTable = TrustBuffEntry[];

/** Resolve a captured `TrustExp` to a Trust level using the per-level
 *  cumulative TrustExp curve. Same pattern as `expToLevel`: returns the
 *  highest level whose threshold is ≤ exp; clamps to 1..(curve.length-1). */
export function trustExpToLevel(curve: TrustExpCurve, trustExp: number): number {
  let lv = 1;
  for (let i = 1; i < curve.length; i++) {
    if (curve[i]! <= trustExp) lv = i;
    else break;
  }
  return lv;
}

/** Resolve the user's account-wide codex level from the captured
 *  `/archive/info` total reward count. Returns 0 when below the first
 *  threshold (no codex bonus unlocked yet). */
export function resolveCodexLevel(curve: ArchiveBonusCurve, totalRewardCount: number): number {
  let level = 0;
  for (const row of curve) {
    if (row.requiredCount > totalRewardCount) break;
    level = row.level;
  }
  return level;
}

/** Everything the parser/solver may need from static game data. */
export interface GameData {
  options: OptionsTable;
  equipment: EquipmentTable;
  sets: SetsTable;
  equipmentPassives: EquipmentPassivesTable;
  multiTierPassives: MultiTierPassivesTable;
  gems: GemsTable;
  singularityOptions: SingularityOptionsTable;
  eePassives: EePassivesTable;
  characters: CharactersTable;
  enhance: EnhanceData;
  buffs: BuffsTable;
  expCharacter: ExpCharacterCurve;
  charLevelMax: CharLevelMaxTable;
  codexCurve: CodexCurve;
  archiveBonus: ArchiveBonusCurve;
  trustCharacter: TrustExpCurve;
  /** Synced with the solver contract, never loaded: combat buffs, which the
   *  stat sheet does not apply. Test fixtures may still carry it. */
  trustBuffs?: TrustBuffTable;
  /** Per-tick substat values by gear star (keys "5"/"6"), for the flat-vs-%
   *  rentability panel. Only the ATK/DEF/HP flat+% duals. Possibly empty when
   *  the source table wasn't synced. */
  subTicks: SubTickTable;
  /** Character progression rules (`progression.json`, outerpedia B62): the
   *  character level each EvolutionLevel row unlocks at. Optional — a cache
   *  synced before the table existed doesn't have it yet; `gameRulesOf`
   *  (rules.ts) falls back to `DEFAULT_RULES`. */
  progression?: { evoUnlockLevel: Record<string, number> };
  /** Non-gear items (`items.json`, outerpedia A83): materials, currencies,
   *  consumables… by item id, to name them in the UI. Empty until the table
   *  is published and synced (it is an optional artifact of the contract). */
  items: ItemsTable;
  /** Chaos reactors and modules (`chaos-equipment.json`). Optional: absent
   *  from a cache synced before the table existed — the Chaos pieces are then
   *  left out of the inventory, as before. */
  chaosEquipment?: ChaosEquipmentData;
  /** Module Unique Effects by `SpecialOptionID` (`chaos-module-options.json`),
   *  optional like `chaosEquipment`. */
  chaosModuleOptions?: ChaosModuleOptionsTable;
  /** Personal Gift nodes (`personal-gift.json`), optional like
   *  `chaosEquipment`: absent, no Personal Gift is counted. */
  personalGift?: PersonalGiftTable;
  /** The bosses of each game mode (`team-bosses.json`), the Teams tab's
   *  mode › boss › teams. Optional: absent, the tab shows the custom modes
   *  and the unsorted teams only. */
  teamBosses?: TeamBossesTable;
  /** What Chaos Rift can draw (`chaos-rift.json`), the Teams tab's Rift plan.
   *  Optional: absent, there is no plan. */
  chaosRift?: ChaosRiftTable;
  /** The bosses as damage targets (`boss-targets.json`), the Optimizer's
   *  Target. Optional: absent, no target can be picked. */
  bossTargets?: BossTargetsTable;
  /** The Geas and Personal Gift damage nodes (`damage-nodes.json`), read
   *  against a target. Optional: without it, they aren't counted. */
  damageNodes?: DamageNodesTable;
  /** The unique effects of the weapons and accessories (`gear-effects.json`),
   *  read against a target. Optional: without it, they aren't counted. */
  gearEffects?: GearEffectsTable;
  /** What raising a hero costs (`hero-growth.json`) and what the inventory
   *  chests hold (`chests.json`), for Heroes › Progress. Optional: without the
   *  first, no cost is shown; without the second, no chest is counted. */
  heroGrowth?: HeroGrowthTable;
  chests?: ChestsTable;
}

/** A step paid in gold and items to REACH `level`. */
export interface GrowthStep { level: number; gold?: number; items: Array<{ id: string; count: number }> }

/** `hero-growth.json` (outerpedia `datagen/generators/solver-hero-growth.ts`). */
export interface HeroGrowthTable {
  /** Limit breaks past level 100, by `<star>_<element>` of `CharacterDef`
   *  (`3_CET_FIRE`); `step` compares to `Character.levelMaxStep`. */
  limitBreak: Record<string, Array<{ step: number; fromLevel: number; maxLevel: number; itemId: string; count: number; gold: number }>>;
  /** By base star: the cost of ONE skill. A fused hero goes by `fusion`. */
  skillUpgrade: Record<string, GrowthStep[]>;
  ee: GrowthStep[];
  /** `overrides[charId] ?? byStar[star]`; the first step is the recruitment. */
  transcend: Record<"byStar" | "overrides", Record<string, Array<{ star: number; pieces: number; gold: number }>>>;
  fusion: Array<{ baseId: string; fusionId: string; requiredStar: number; levels: GrowthStep[] }>;
  xpFood: Array<{ id: string; xp: number }>;
  /** `characterId`: a present reserved to that hero. */
  gifts: Array<{ id: string; points: number; presentType: string; characterId?: string }>;
  /** 0.5 = +50 % when `presentType` is the hero's `gift`, truncated. */
  preferredGiftBonus: number;
  /** Personal Gift nodes, the same for every hero: by tree (`attack`,
   *  `defense`, `assistance`), the main node first. Optional in the contract. */
  personalGift?: { nodes: PersonalGiftNodeCost[] };
}

/** One Personal Gift node: `limitedBy` = the main node whose level bounds this
 *  one (absent on a main node); each level the cost of REACHING it
 *  (`personalAsset`: the hero's own currency, 0 today). */
export interface PersonalGiftNodeCost {
  id: string;
  name: string;
  tree: string;
  main: boolean;
  limitedBy?: string;
  requireMainLevel: number;
  levels: Array<GrowthStep & { personalAsset: number }>;
}

export interface ChestLine { id: string; min: number; max: number }
/** One chest of `chests.json`: `choice` = the player picks ONE line, `all` =
 *  every line is given, `random` = one line drawn (no rate known). `gold` is
 *  always given; `draws` are the draws an `all` chest adds. */
export interface ChestDef {
  mode: "choice" | "all" | "random";
  gold?: { min: number; max: number };
  items: ChestLine[];
  assets?: Array<{ type: string; min: number; max: number }>;
  draws?: Array<{ items: ChestLine[]; assets?: Array<{ type: string; min: number; max: number }> }>;
}
export type ChestsTable = Record<string, ChestDef>;

/** What a boss, or the fight against it, changes in the damage a hero deals. */
export interface TargetPassive {
  id: string;
  /** `dmg`: added to the damage rate · `crit_dmg`: to a critical hit's only ·
   *  `chc`: to the hero's CHC · `chc_rate`: ‰ OF that CHC · `def`: to the boss's DEF, in ‰ of it. */
  effect: "dmg" | "crit_dmg" | "chc" | "chc_rate" | "def" | "pen" | "atk" | "hp" | "hero_def" | "eff" | "eff_flat" | "advantage";
  /** ‰, positive = the hero hits harder (a stack's, with `stacks`). `pen` adds
   *  to the hero's; `atk`, `hp`, `hero_def` and `eff` are ‰ of their stat, like
   *  a buff; `eff_flat`, points. Absent on `advantage`: every hit has the element
   *  advantage. */
  value?: number;
  /** The only heroes it applies to. */
  class?: string;
  element?: string;
  /** In force when EXACTLY `count` members of the team are of it. */
  team?: { element?: string; class?: string; count: number };
  /** A state of the fight only the player knows. */
  state?: { en: string };
  /** It builds up in battle: the most stacks. */
  stacks?: number;
  /** `value` for each buff (debuff) on the hero, debuff on the boss, without a
   *  known maximum. */
  per?: "hero_buffs" | "hero_debuffs" | "target_debuffs";
  /** `value` once per member of it, the hero included, `max` at most — for every
   *  hero of the team. */
  each?: { element?: string; class?: string; max: number };
  /** The attacks it applies to, or those that hit every enemy, or one. */
  skills?: LaunchSkill[];
  range?: "all" | "single";
  /** How the hero's element stands against the boss's. */
  when?: "advantage" | "equal" | "disadvantage";
  /** The state only happens with a member of it in the team. */
  needs?: { element?: string; class?: string };
  /** Turns the state lasts. */
  turns?: number;
  /** The passive that replaces this one while in force. */
  unless?: string;
}

/** A boss at one rank. */
export interface BossTargetTier {
  def: number;
  /** Its Max HP in the fight, for the effects that read it. */
  hp?: number;
  /** Its ATK and Effectiveness, for the Chaos Modules that compare them. */
  atk?: number;
  eff?: number;
  /** Damage reduction, ‰: its own and its rank's. */
  dmgRed: number;
  /** ‰ taken off the final damage without the element advantage. */
  offElement?: number;
  /** The EX Buff it is fought with, a key of `exBuffs`. */
  exBuff?: string;
}

export interface BossTarget {
  /** `CET_*`. */
  element: string;
  /** What it does to the damage of some heroes that `passives` can't say: shown
   *  to the player, never counted. */
  uncounted?: Array<{ element?: string; class?: string; what: { en: string } }>;
  /** World Boss and Guild Raid, where one boss of `team-bosses.json` (`place`)
   *  is several fights: this one's boss, its league and phase, its part in the raid. */
  place?: string;
  name?: string;
  league?: string;
  phase?: number;
  role?: "main" | "sub";
  /** The Geas a team can take against it, that change a hero's damage. */
  geas?: Array<{ id: string; desc: { en: string }; passives: TargetPassive[] }>;
  /** Dimensional Singularity: `SSS`, `EX`. Else by rank or stage, the last one
   *  the hardest. */
  tiers: Record<string, BossTargetTier>;
  passives?: TargetPassive[];
  /** Enemies of its wave, itself included. */
  enemies?: number;
  /** The buffs it always has that the game counts, hidden ones included. */
  buffs?: number;
  /** The types of buffs and debuffs it is immune to. */
  immune?: string[];
  /** The stats no debuff lowers on it (`ST_DEF`…); absent = none, or a table
   *  older than the field. */
  statImmune?: string[];
  /** Its passives (ids) that lower its DEF and that the game doesn't add to
   *  Decreased Defense: one of the two is kept. Absent = none, or an older table. */
  defDownOnce?: string[];
}

export interface BossTargetMode {
  /** `value` ‰ on the damage rate of the heroes of `element` or `class`. */
  exBuffs?: Record<string, { value: number; element?: string; class?: string }>;
  bosses: Record<string, BossTarget>;
}

/** `boss-targets.json`: the same values as the site's damage calculator, by
 *  the mode ids of `team-bosses.json`, and its boss ids or `BossTarget.place`. */
export interface BossTargetsTable { modes: Record<string, BossTargetMode> }

/** A Geas or Personal Gift node that adds to the damage rate in a fight,
 *  apart from the sheet. */
export interface DamageNode {
  /** ‰ by node level, from 1. */
  values: number[];
  /** The heroes it applies to; absent = all. */
  hero?: { element?: string; class?: string };
  /** Only with the element advantage, against a boss, or while it is broken. */
  when?: "advantage" | "boss" | "break";
}

/** A Geas node that puts a buff on its hero when an attack starts: the game's
 *  « per buff on the team » counts it. */
export interface LaunchNode {
  /** The buff, without its level. Each node taken puts one on, the same buff too. */
  buff: string;
  /** The heroes it applies to; absent = all. */
  hero?: { element?: string; class?: string };
  /** Only with the element advantage. */
  when?: "advantage";
}

/** `damage-nodes.json`, by node id. */
export interface DamageNodesTable { geas: Record<string, DamageNode>; personalGift: Record<string, DamageNode>; launch?: Record<string, LaunchNode> }

/** One buff of a weapon's or accessory's unique effect (`gear-effects.json`). */
export interface GearEffect {
  buff: string;
  effect: "dmg" | "atk" | "def" | "spd" | "chc" | "crit_dmg" | "pen" | "eff" | "dmg_red" | "marked";
  apply: "add" | "rate" | "mult";
  /** By breakthrough, 0 to 4: ‰, or one stack's. */
  values: number[];
  /** The attacks it serves, or that set it off with a `trigger`. */
  skills?: string[];
  range?: "single" | "all";
  /** Absent: the wearer. `team`: every member, the wearer too; `others`: but the
   *  wearer; `target`: the enemy hit. */
  to?: "team" | "others" | "target";
  /** ⌊stat × value / 1000⌋ ‰, `cap` at most. */
  scale?: { of: "target" | "wearer"; stat: "hp" | "atk" | "def" | "eff"; cap: number };
  /** `value` × the share of Health lost, or per buff on the wearer. */
  per?: "lost_hp" | "hero_buffs";
  /** On the hits that don't crit only. */
  notCritical?: boolean;
  target?: { boss?: boolean; broken?: boolean; irregular?: boolean };
  state?: { en: string };
  /** What sets it off; absent: on every hit it serves. */
  trigger?: string;
  turns?: number;
  chances?: number[];
  cooldowns?: number[];
  /** The most stacks, `values` being one. */
  stacks?: number;
  /** The game's named effect: two of one id don't add up. */
  tooltipId?: number;
}

/** `gear-effects.json`: by effect id, the `setId` of the pieces. */
export type GearEffectsTable = Record<string, GearEffect[]>;

/** One fight window of a boss: `start` ≤ t < `end` (ISO 8601, UTC). */
export interface TeamBossWindow { start: string; end: string }

/** A boss of a game mode — `id` stable and unique within its mode. Image
 *  paths are under the image root, without extension (`<path>.webp`). */
export interface TeamBoss {
  id: string;
  name: string;
  /** Set when two bosses share a name (Dimensional Singularity's light and
   *  dark ones). */
  element?: string;
  image: string;
  /** Known fight windows (seasons, days); empty when the mode has no
   *  rotation (Chaos Rift). */
  windows: TeamBossWindow[];
}

/** `team-bosses.json`: the game modes in display order, each with its bosses. */
export interface TeamBossesTable {
  modes: Array<{ id: string; name: string; icon: string; bosses: TeamBoss[] }>;
  /** The boss number a lineup saved in the game carries (`Lineup.bossKey`) →
   *  its boss. Optional: absent, a lineup shows its number. */
  lineups?: Partial<Record<LineupContent, Record<string, LineupBoss>>>;
  /** World Boss seasons, by start. Optional: absent, no World Boss plan. */
  worldBossSeasons?: WorldBossSeason[];
}

/** A World Boss season: who fights is the league's matter. */
export interface WorldBossSeason {
  /** The number the game's own answer carries (`WorldBossDeck.season`). */
  season: number;
  /** A boss of the `world-boss` mode. */
  boss: string;
  /** The fights: `start` ≤ t < `end` (ISO 8601, UTC). */
  start: string;
  end: string;
  /** Easiest first. */
  leagues: WorldBossLeague[];
}

export interface WorldBossLeague {
  id: string;
  level: number;
  /** The boss number of its saved lineups (`Lineup.bossKey`). */
  dungeon: string;
  name: string;
  /** Teams that fight: 1 or 2. */
  teams: number;
  /** The four supporter positions; absent, the league has no supporters.
   *  `rate`: added Combat Power in ‰ for a hero of that class or element;
   *  an empty entry has no bonus. */
  supporters?: Array<{ class?: string; element?: string; rate?: number }>;
  /** K's damage per star owned, in 1/10000. */
  starRate: number;
  /** K's least damage; his whole damage without supporters. */
  minDamage: number;
}

/** One fight of a Chaos Rift draw. */
export interface ChaosRiftFight {
  wave: number;
  /** A boss of the `chaos-rift` mode of `team-bosses.json`. */
  boss: string;
  /** How many effects the server draws on it. */
  effects: number;
  /** What it always gives at 100% (`tiers`), the random rewards left out. */
  gold: number;
  items: Array<{ id: string; count: number }>;
  /** The game marks its drop rates as raised. */
  dropUp?: boolean;
}

/** `chaos-rift.json`: Chaos Rift's rules and its draws. */
export interface ChaosRiftTable {
  /** Waves a hero can play in one Rift. */
  heroUses: number;
  /** The gauge that opens the Depths (one point per wave cleared). */
  depthsGauge: number;
  entries: { daily: number; buy: number; price: number };
  /** Tier → its rewards in ‰. */
  tiers: Record<string, number>;
  effects: Record<string, { desc: { en: string }; icon?: string }>;
  /** Boss → the heroes a team must have to enter. */
  bosses: Record<string, { needs: Array<{ element: string; count: number }> }>;
  /** Draw number (`RiftDraw.group`) → its fights, in wave order. */
  draws: Record<string, ChaosRiftFight[]>;
}

/** A lineup's boss: `boss` one of the mode's bosses, the rest what that one
 *  doesn't say (a raid's own boss and grade, a World Boss league, a Pursuit
 *  Operation difficulty); `name`, `element` and `image` stand in without one. */
export interface LineupBoss {
  boss?: string;
  name?: string;
  league?: string;
  difficulty?: string;
  grade?: number;
  element?: string;
  image?: string;
}

/** `{ "<star>": { "<engine stat key>": { step, percent } } }` — `step` is the
 *  per-tick value, `percent` whether it's a %-stat (value already in display
 *  units, e.g. 4 = 4%). Derived from outerpedia's `subStatPools`. */
export type SubTickTable = Record<string, Record<string, { step: number; percent: boolean }>>;

/** One non-gear item of `items.json`. `name` / `icon` null when the game
 *  table has none; `itemType` / `itemSubType` / `grade` are the raw game
 *  enums (e.g. `IT_*`); `sellPrice` in gold, meaningful when `canSell`. */
export interface ItemInfo {
  name: string | null;
  icon: string | null;
  itemType: string;
  itemSubType: string;
  grade: string;
  canSell: boolean;
  sellPrice: number;
}

/** `{ "<item id>": ItemInfo }` — every item that is not equipment. */
export type ItemsTable = Record<string, ItemInfo>;

/** The character a captured hero actually IS in-game: the Core Fusion variant
 *  (`27xxxxx`) when `fusionCharId` is set, the origin otherwise. The fused
 *  variant has its own base/evolution stats, core passive, sometimes its own
 *  `dmgStat` (fused Veronica scales off HP) and best skill — every stat /
 *  solver lookup goes through here, so Builds, Builder, engine and Worklist
 *  agree. Display names stay on the origin (`displayNameOf` adds the
 *  "Core Fusion" prefix itself).
 *
 *  `charLevelMax` keys (`${star}|${step}`) are unaffected: the contract gives a
 *  fused variant its origin's `star` (the client reads transcend + limit break
 *  there), so both defs yield the same key. */
export function effectiveCharacter(
  c: { charId: number; fusionCharId: number },
  characters: CharactersTable | null | undefined,
): { charId: number; def: CharacterDef | null } {
  if (c.fusionCharId !== 0) {
    const fused = characters?.[String(c.fusionCharId)];
    if (fused) return { charId: c.fusionCharId, def: fused };
    // No table yet (data still loading): nothing to compose, keep the fused id
    // for the portrait.
    if (!characters) return { charId: c.fusionCharId, def: null };
    // Fused variant missing from the contract (capture newer than the synced
    // data): fall back to the origin so the hero still composes — without the
    // fusion's base stats / core passive until the next data sync.
  }
  return { charId: c.charId, def: characters?.[String(c.charId)] ?? null };
}

/** Resolve a character's cumulative XP to a level using the ExpCharacterTemplet
 *  curve. Returns `lv1` for any sub-threshold XP and clamps to the max level. */
export function expToLevel(curve: ExpCharacterCurve, exp: number): number {
  let lv = 1;
  for (let i = 1; i < curve.length; i++) {
    if (curve[i]! <= exp) lv = i;
    else break;
  }
  return lv;
}
