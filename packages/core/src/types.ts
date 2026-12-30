/**
 * Domain model — the clean, engine-facing representation the solver and UI use.
 * Parsed from the wire types (raw.ts) + game data (gamedata.ts) via parse.ts.
 */
import type { LaunchSkill } from "./gamedata.js";

/** Canonical stat keys. Percent stats hold display values (e.g. 12 = 12%). */
export type StatType =
  | "atk" | "atkPct"
  | "hp" | "hpPct"
  | "def" | "defPct"
  | "critRate" | "critDmg"
  | "spd"
  | "eff" | "effRes"        // effectiveness (BUFF_CHANCE) / effect resist (BUFF_RESIST)
  | "dmgUp" | "dmgReduce"   // DMG_BOOST / DMG_REDUCE_RATE
  | "pen"                   // PIERCE_POWER_RATE
  | "critDmgReduce"         // E_CRI_DMG_REDUCE
  | "hitAp" | "killAp"      // chain-point gain
  // Set-bonus only stats (not rollable as gear subs):
  | "lifesteal"             // ST_VAMPIRIC — Lifesteal Set
  | "counter"               // ST_COUNTER_RATE — Counterattack Set
  | "enterAp"               // ST_ENTER_AP — Bursting Set (starting AP)
  // Combat-only EE main (never on the stat sheet):
  | "avoid";                // ST_AVOID — Accuracy vs <element>

export type GearSlot =
  | "weapon" | "helmet" | "armor" | "gloves" | "boots"
  | "accessory" | "exclusive" | "ooparts"
  | ChaosSlot;

/** The Chaos equipment of client 1.4.23 (`ITS_EQUIP_CHAOS_REACTOR` /
 *  `ITS_EQUIP_CHAOS_MODULE`), worn beside the 8 regular slots. */
export type ChaosSlot = "chaosReactor" | "chaosModule";

/** True for a Chaos reactor or module. */
export function isChaosSlot(slot: string | null | undefined): slot is ChaosSlot {
  return slot === "chaosReactor" || slot === "chaosModule";
}

/** Game grades: normal < magic < rare < unique. */
export type Rarity = "normal" | "magic" | "rare" | "unique";

/** A single rolled stat (main or sub) with its resolved numeric value. */
export interface RolledStat {
  stat: StatType;
  /** Resolved display value (e.g. 61.8 for 61.8%, or 240 for flat ATK). */
  value: number;
  percent: boolean;
  /** For substats: total ticks. Undefined for main. */
  ticks?: number;
  /** For substats: reforge (orange) ticks = total - initial. */
  reforgeTicks?: number;
  /** True when the option resolved through an IOT_BUFF entry (BT_STAT_PREMIUM
   *  via BuffsTable). Talisman / EE mains take this path. In CalcFinalStat
   *  these contributions feed `BuffValueRate` (outermost amplifier) instead
   *  of `ItemOptionValueRate` (sum_rate compound), because `SetItemOptionsValue`
   *  filters by IOT_STAT only — IOT_BUFF mains are aggregated via
   *  `SetBuffPremiumValue` in the in-game pipeline. */
  fromBuff?: boolean;
  /** Provenance tag — only set on `main[]` entries. Lets the adapter
   *  distinguish display buckets without coupling to push order:
   *    - "option"     → from `item.OptionList` (regular main slot, IOT_STAT
   *                     or IOT_BUFF — talisman/EE IOT_BUFF mains land here)
   *    - "singularity"→ Singularity-ascension roll (per-item-state extra)
   *    - "eePassive"  → EE level-gated permanent stat passive
   *    - "uniquePassive" → weapon / accessory unique-option passive that hits
   *                     the sheet (`equipmentPassives[id].statsByTier`)
   *    - "chaosModule" → a Chaos module's Unique Effect, when it lands on
   *                     the sheet (`BT_STAT_PREMIUM`)
   *  Substats don't carry this — they always come from the substat pool. */
  source?: "option" | "singularity" | "eePassive" | "uniquePassive" | "chaosModule";
  /** Regular mains only (`source: "option"`, non-buff), set by the parser: the
   *  raw +0 `OptionValue` from `options.json` (‰ for a percent stat) the value
   *  was scaled from. Lets `projectMainToCeiling` re-run the game's exact
   *  scaling for another enhance state instead of a lossy ratio. */
  rawBase?: number;
  /** True when the contribution is gated by an in-game combat condition
   *  (`BuffConditionType` ≠ `NONE`, e.g. `TARGET_HAS_BUFF` /
   *  `TARGET_ELEMENT`) or has a finite turn duration / `SKILL_START` trigger.
   *  Such effects are real rolled stats on the gear (and the player should
   *  SEE them in the inventory panel), but they don't show on the character
   *  stat sheet — stat aggregators (composer / score) skip these so we
   *  don't compound a combat-only DMG boost into the displayed ATK/HP/etc. */
  combatOnly?: boolean;
  /** Chaos reactor lines only: the line's rank, its `OptionGrade` (1 = SSS …
   *  10 = E, `SYS_SPECIAL_EQUIP_OPTION_GRADE_n`), from
   *  `chaos-equipment.json › reactorGroups`. */
  chaosGrade?: number;
  /** A line against one element (`CET_FIRE`…, a Chaos reactor ELEM line):
   *  the buff's `targetElement`. */
  targetElement?: string;
  /** Optional in-game narrative label (e.g. "DMG Increase to target") for
   *  buff-shaped rolls — currently set for Singularity options resolved at
   *  parse time. Lets the UI render the game's wording instead of a synthesized
   *  short stat label. Undefined when the source has no narrative (raw
   *  IOT_STAT main rolls / substats). */
  name?: string | null;
  /** Optional rich-text description with `<color=#hex>…</color>` tags
   *  preserved — same source as `name` but the longer per-option narrative
   *  (e.g. "<color=#b266ff>S</color> DMG dealt within … <color=#0D99DA>138%</color>").
   *  UI renders via `GameText`. */
  desc?: string | null;
}

export interface GearPiece {
  uid: string;
  itemId: number;
  slot: GearSlot | null;
  /** Set group id (from equipment.setId); resolve name/effects via GameData.sets. */
  setId: string | null;
  /** Armor 4-piece set id (1..21) for helmet/armor/gloves/boots — resolves
   *  to the 2pc/4pc bonus in GameData.sets. Null on non-armor pieces. */
  armorSetId: string | null;
  rarity: Rarity | null;
  /** Base star tier from ItemTemplet.BasicStar (1..6). Determines the stars row below
   *  the icon in-game and gates progression caps (max enhance Exp, breakthrough, …). */
  star: number | null;
  name: string | null;
  classLimit: string | null;
  breakthrough: number;
  reforgeCount: number;
  /** Effective enhancement level applied to main stats (0..10 normal, 10..15 once ascended). */
  enhanceLevel: number;
  /** Singularity ascension step count (0..5). Display as `+${10+singularityLevel}` when ascended. */
  singularityLevel: number;
  /** True once Singularity has been activated in-game (SingularityStep > 0). */
  ascended: boolean;
  locked: boolean;
  /** At +0 with some enhancement experience: the game doesn't sell it. */
  fed?: true;
  equippedBy: string | null;
  main: RolledStat[];
  subs: RolledStat[];
  /** Talisman / EE gem slots — raw OptionIDs from `SubOptionList`, length
   *  always 5 (one per slot), `0` = empty. The 5th slot is gated behind
   *  enhance level ≥ 5 in-game (parse.ts doesn't enforce this — the UI
   *  greys it out based on `enhanceLevel`). Undefined on other gear
   *  slots (their `subs` carry rolled stats instead of gem references). */
  gemSlots?: number[];
  /** Chaos module only: its Unique Effect (`SpecialOptionID` →
   *  `chaos-module-options.json`). Its sheet part, if any, is also in
   *  `main` (`source: "chaosModule"`); a combat-only effect is described
   *  here alone. */
  chaosEffect?: ChaosEffect;
  /** Chaos piece only: its Astral Prisms (`SubOptionList`), as they are —
   *  never counted on the sheet (each applies in one content only) and never
   *  touched by the solver; they follow their piece. */
  prisms?: ChaosPrism[];
}

/** One Astral Prism on a Chaos piece (client 1.4.23). Its buff level is the
 *  number of prisms of its element on the piece, at least 1
 *  (`CItem.GetPrismBuffLevel`); the buff applies only in `content`
 *  (`CBuff`: BT_STAT_SINGULARITY → Singularity, BT_STAT_CHAOS_LIFT → Chaos
 *  Rift, BT_STAT_WORLD_BOSS → World Boss). */
export interface ChaosPrism {
  /** The prism's item id (`items.json`: name, icon). */
  itemId: number;
  /** Raw `CET_*`. */
  element: string;
  level: number;
  /** Raw buff type (`BT_STAT_SINGULARITY`…), null when the table lacks it. */
  content: string | null;
  stat: string;
  value: number;
  percent: boolean;
}

/** A Chaos module's Unique Effect as the UI shows it. */
export interface ChaosEffect {
  /** Effect id without the level (`UO_MODULE_ATTACKER_01`). */
  effect: string;
  /** 1 = the strongest. */
  level: number;
  /** The effect's rank, its `OptionGrade` (1 = SSS … 10 = E); not always its
   *  level (335001: level 1, rank 6). Absent while `chaos-module-options.json`
   *  doesn't carry it. */
  grade?: number;
  name: string | null;
  /** Rich text with `<color=#hex>…</color>` tags, as the game words it. */
  desc: string | null;
  /** True when no part of it lands on the stat sheet. */
  combatOnly: boolean;
  /** The damage it adds to the rate of the attacks it names. Absent when it adds
   *  none, or when the table doesn't say on which. */
  dmg?: ChaosDamage[];
}

/** `value` ‰, on the attacks of `skills`, on those that hit all enemies or one
 *  (`range`), or on a target whose stat is at most the hero's (`atLeast`). */
export interface ChaosDamage {
  value: number;
  skills?: LaunchSkill[];
  range?: "ALL" | "SINGLE";
  atLeast?: "atk" | "eff";
}

export interface Character {
  uid: string;
  charId: number;
  name: string | null;
  /** Captured TransStar (0..9) — the real per-char transcend, NOT max-assumed. */
  stars: number;
  locked: boolean;
  /** Cumulative character XP — resolves to a level via ExpCharacterTemplet. */
  exp: number;
  /** Limit-break step (0..3) — gates levels above 100 via CharacterMaxLevelTemplet
   *  (step 1 → lv105, step 2 → lv110, step 3 → lv120 for BasicStar 3). */
  levelMaxStep: number;
  /** Trust (affection) XP — high values unlock Trust-level stat bonuses. */
  trustExp: number;
  /** Per-skill user-leveled values (skills 1..4 in CharacterTemplet). The
   *  transcend passive Skill_8 isn't user-leveled — its level is derived
   *  from TransStar via CharacterTranscendentTemplet. */
  skills: { first: number; second: number; ultimate: number; chainPassive: number };
  /** A fused hero: the levels of the hero underneath, as captured — `skills`
   *  then holds the Core Fusion tier's, the ones the fight and the CP read. */
  ownSkills?: { first: number; second: number; ultimate: number; chainPassive: number };
  /** Non-zero when the char was created by fusing a lower-star instance. Drives
   *  the +5000 BP bonus in CalcBattlePower. */
  fusionCharId: number;
  /** Core-fusion tier 1..5; 0 when the hero isn't fused. Owning the fused
   *  variant means tier 1 is already paid — there is no tier 0 in-game. */
  fusionLevel: number;
  /** Waves won with the hero in the Rift in progress, at the capture
   *  (`ChaosRiftPlayCount`); absent for 0. */
  riftUses?: number;
  /** Personal Gift node levels (NodeID → level) from the captured
   *  `/gift/info` PersonalGiftList (`withPersonalGift`). Absent when the
   *  capture has none for this hero: no Personal Gift is counted. */
  personalGift?: Record<string, number>;
  /** The game day (UTC, `2026-12-20`) the capture shows this hero's Gift
   *  Infusion for: it ends at that day's reset (`withDailyGift`). */
  giftDay?: string;
}

/** Saved equipment preset (PresetList from /user/item). Name is decoded from
 *  the base64-encoded wire format; `itemUids` keeps the raw 8-slot order from
 *  the game so consumers can match against equipped gear without re-sorting
 *  (the Chaos reactor / module slots client 1.4.23 appends are dropped). */
export interface Preset {
  num: number;
  name: string;
  itemUids: string[];
  /** The Chaos reactor and module the preset holds (wire entries 8 and 9,
   *  `CHAOS_WIRE_SLOTS` order), "0" = empty. Absent on a preset built
   *  elsewhere than the parser. */
  chaosUids?: string[];
  /** Starred in the in-game preset list (`Favorites` ≠ 0 on the wire). */
  favorite: boolean;
  /** `PRESET_TYPE` — 0 the regular list, 1 Master League. */
  presetType: number;
  /** The player's order in the in-game editor (`PresetOrderList`), higher
   *  first; 0 when the preset has no entry there. See `comparePresets`. */
  sortOrder: number;
}

/** One team of the game's preparation screen. */
export interface GameTeam {
  /** Its place in the list, from 0. */
  num: number;
  /** The name the player gave it, "" when none. */
  name: string;
  /** The CP the game last sent, 0 when unknown. */
  cp: number;
  /** Hero uid per position, null where it is empty. */
  heroes: Array<string | null>;
}

export interface Inventory {
  gear: GearPiece[];
  characters: Character[];
  presets: Preset[];
  /** The capture carries no preset list: `presets` is empty without meaning "none". */
  presetsUnread?: boolean;
  /** The teams of the game's preparation screen (`user_character.json`). */
  gameTeams?: GameTeam[];
  /** The snapshot was edited in the app since the last capture: the pieces may
   *  not be where the game has them. */
  editedInApp?: boolean;
  /** The gems free in the bag: OptionID → copies. Absent: not read, only the
   *  socketed ones count. */
  looseGems?: Readonly<Record<string, number>>;
  /** Gems of every level are proposed (« Level 6 gems only » off): the setting
   *  travels with the inventory, so that every gem pool follows it. */
  gemsAnyLevel?: true;
  /** Items left out because the game data doesn't know them at all, though they
   *  carry stats: gear newer than the data. */
  unknownGear?: number;
}
