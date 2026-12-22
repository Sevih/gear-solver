/**
 * Wire types — the JSON shapes returned by the Outerplane game server
 * (glb-game...:38001) after XOR-decoding the {"msg":"<hex>"} envelope.
 * These mirror the captured payloads 1:1; do not "clean them up" here, the
 * cleanup happens in parse.ts when mapping to the domain model in types.ts.
 *
 * Source: the Steam capture plugin, tools/capture-steam (see docs/data-schema.md).
 */

/** One substat line on a gear piece. */
export interface RawSubOption {
  /** Stat type id, observed 160001–160013. See stats.ts OPTION_STATS. */
  OptionID: number;
  /** Procs ABOVE the initial rolled tick — total ticks = Level + 1 (in-game
   *  shows `LV (Level + 1)`). See parse.ts for the validated derivation. */
  Level: number;
  /** Initial (yellow) ticks at roll time. Reforge ticks = Level - BaseLevel. */
  BaseLevel: number;
}

/** One entry of /user/item -> ItemList. Covers gear and stackable items alike. */
export interface RawItem {
  ItemUID: string;
  /** Equipped character UID, "0" when unequipped. */
  CharUID: string;
  /** Equipment/template id -> Outerpedia equipment DB (set, slot, rarity, base main stat). */
  ItemID: number;
  Exp: number;
  /** Breakthrough tier T0–T4. */
  BreakLimitLevel: number;
  Quantity: number;
  SmeltingCount: number;
  IsLock: number;
  SelectSubOptionNum: number;
  /** Client 1.4.23+: main-option slot picked for a Chaos option change (99 =
   *  all). Not read. */
  SelectOptionNum?: number;
  /** The piece's special option, client 1.4.23+ (the old name is
   *  `SingularityOptionID`, which older captures keep). On a regular piece it
   *  is the singularity unique option; on a Chaos module
   *  (`ITS_EQUIP_CHAOS_MODULE`) it is the module's Unique Effect
   *  (`m_ChaosModuleOption`), never a singularity option. */
  SpecialOptionID?: number;
  /** Captures before client 1.4.23: the singularity unique option (renamed
   *  `SpecialOptionID` since). */
  SingularityOptionID?: number;
  SingularityStep: number;
  SingularityLevel: number;
  /** Client 1.4.23+: durability spent on a Chaos piece. Not read. */
  DurabilityUseCount?: number;
  /** Main stat option id(s). */
  OptionList: number[];
  SubOptionList: RawSubOption[];
}

/** One saved equipment preset (PresetList entry in /user/item). `Name` is
 *  base64-encoded UTF-8; `ItemUIDList` covers every gear slot incl. the EE
 *  (Exclusive), in the order Weapon, Accessory, Helmet, Armor, Gloves, Boots,
 *  EE, Talisman — 8 entries before client 1.4.23, then 10 with the Chaos
 *  reactor and the Chaos module after them (`CCharacterData.EquipSlotOrder`).
 *  The parser keeps the first 8 (`PRESET_GEAR_SLOTS`). */
export interface RawPreset {
  PresetType: number;
  Num: number;
  Name: string;
  ItemUIDList: number[];
  Favorites: number;
}

/** One entry of `PresetOrderList` in /user/item — the order the player gave
 *  one preset type's list in the in-game editor (client `WSItemPresetOrderData`
 *  holding `WSItemPresetSortData`). Shape read from the decompiled client, not
 *  from a capture: every field is optional, a missing one reads as order 0. */
export interface RawPresetOrder {
  PresetType?: number;
  SortOrder?: Array<{ Num?: number; SortOrder?: number }> | null;
}

export interface RawUserItem {
  ItemList: RawItem[];
  PresetList?: RawPreset[];
  PresetOrderList?: RawPresetOrder[] | null;
  ItemConvertOptionInfo?: unknown;
  /** Written by the app, never by the game: this copy was edited here ("Apply
   *  to snapshot"…). The next capture rewrites the file, mark included. */
  EditedInApp?: boolean;
}

/** /user/asset — the account's currencies. Read: gold only (`stock.ts`). */
export interface RawUserAsset {
  AssetList?: Array<{ AssetType: number; Quantity: number }> | null;
}

/** One entry of /user/character -> CharList. */
export interface RawCharacter {
  CharUID: string;
  CharID: number;
  CostumeID: number;
  Exp: number;
  TransStar: number;
  Quantity: number;
  TrustExp: number;
  ResetTrustLevel: number;
  First: number;
  Second: number;
  Ultimate: number;
  ChainPassive: number;
  LevelMaxStep: number;
  IsLock: number;
  /** Core-fusion variant id (`27xxxxx`) when this hero has been fused, else 0.
   *  The CharList entry itself always stays keyed by the BASE `CharID`. */
  FusionCharID?: number;
  /** Core-fusion tier 1..5 (0 when not fused). */
  FusionLevel?: number;
  [k: string]: unknown;
}

export interface RawUserCharacter {
  CharList: RawCharacter[];
  /** Equipment slot assignments per character. Shape TBD — datamine. */
  SlotList?: unknown[];
  CharPieceList?: unknown[];
  /** The preparation screen's teams (`parseGameTeams`). */
  DeckList?: unknown[];
  /** The hero given today's Quirk Infusion, empty until then. */
  DailyGiftCharUIDList?: unknown[];
  [k: string]: unknown;
}
