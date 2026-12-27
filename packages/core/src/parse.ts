/**
 * Map captured wire payloads (raw.ts) + static game data (gamedata.ts) into the
 * domain model (types.ts). Stat values are fully resolved here.
 */
import type { RawCharacter, RawItem, RawUserItem, RawUserCharacter } from "./raw.js";
import type { Character, ChaosDamage, ChaosEffect, ChaosPrism, ChaosSlot, GameTeam, GearPiece, Inventory, Preset, RolledStat, Rarity, GearSlot } from "./types.js";
import { isChaosSlot } from "./types.js";
import type { ChaosModuleEffect, EnhanceData, EquipmentDef, GameData } from "./gamedata.js";
import { resolveOption, resolveStat } from "./stats.js";

/** The 8 regular gear slots of `equipment.json`. The Chaos reactor / module
 *  (client 1.4.23) come from their own table (`chaos-equipment.json`,
 *  `chaosSlotOf`): one listed in `equipment.json` under any other slot is
 *  still left out. */
const GEAR_SLOTS: ReadonlySet<string> = new Set<GearSlot>([
  "weapon", "helmet", "armor", "gloves", "boots", "accessory", "exclusive", "ooparts",
]);

/** The two slots client 1.4.23 appends to a preset's `ItemUIDList`: Chaos
 *  reactor, then Chaos module. */
export const CHAOS_WIRE_SLOTS = ["chaosReactor", "chaosModule"] as const;

/** Entries of a preset's `ItemUIDList` that keep their meaning: Weapon,
 *  Accessory, Helmet, Armor, Gloves, Boots, EE, Talisman. Client 1.4.23 adds
 *  the Chaos reactor and module after them (10 entries), read apart
 *  (`Preset.chaosUids`). */
export const PRESET_GEAR_SLOTS = 8;

/** The Chaos slot of an item id: a reactor or a module of
 *  `chaos-equipment.json`, null otherwise (or without the table — a cache
 *  synced before it). */
export function chaosSlotOf(itemId: number, game: GameData | undefined): ChaosSlot | null {
  const chaos = game?.chaosEquipment;
  if (!chaos) return null;
  const id = String(itemId);
  if (chaos.reactors[id]) return "chaosReactor";
  if (chaos.modules[id]) return "chaosModule";
  return null;
}

/** True when a RawItem is an equippable gear piece: a template the contract
 *  lists under one of the 8 gear slots, or a Chaos reactor / module of
 *  `chaos-equipment.json`. Stackables and Astral Prisms are in neither, so
 *  they are left out, as is Chaos equipment without that table. Without game
 *  data the wire carries no item type: any item with a SubOptionList passes
 *  (a Chaos piece with prism slots included — every piece is then of unknown
 *  slot anyway). */
export function isGear(item: RawItem, game?: GameData): boolean {
  if (game) return GEAR_SLOTS.has(game.equipment[String(item.ItemID)]?.slot ?? "") || chaosSlotOf(item.ItemID, game) != null;
  return Array.isArray(item.SubOptionList) && item.SubOptionList.length > 0;
}

/** An item with stats that no table knows: gear newer than the game data. */
function isUnknownGear(item: RawItem, game: GameData | undefined): boolean {
  const id = String(item.ItemID);
  return !!game?.items && !isGear(item, game) && !game.equipment[id] && !game.items[id]
    && [...(item.SubOptionList ?? []).map((s) => s.OptionID), ...(item.OptionList ?? [])].some((o) => o !== 0);
}

/** `IG_UNIQUE` → `unique`; null for a grade outside the four rarities. */
function rarityOfGrade(grade: string | undefined): Rarity | null {
  const r = grade?.replace(/^IG_/, "").toLowerCase();
  return r === "normal" || r === "magic" || r === "rare" || r === "unique" ? r : null;
}

const RANGE_COND: Record<string, ChaosDamage["range"]> = { CASTER_SKILL_RANGE_ALL: "ALL", CASTER_SKILL_RANGE_SINGLE: "SINGLE" };
const COMPARED: Record<string, ChaosDamage["atLeast"]> = { ST_ATK: "atk", ST_BUFF_CHANCE: "eff" };

/** `ChaosEffect.dmg` of a module's effects. One whose attacks aren't known is
 *  left out (the Dual Attack one, or a table older than `skills`), never
 *  counted on all of them. */
export function chaosDamageOf(effects: readonly ChaosModuleEffect[]): { dmg?: ChaosDamage[] } {
  const dmg = effects.flatMap((e): ChaosDamage[] => {
    if (e.type !== "BT_DMG" || e.target !== "ME" || e.ap !== "OAT_RATE" || !e.v || e.dualOnly) return [];
    const range = RANGE_COND[e.cond ?? ""];
    const atLeast = e.cond === "TARGET_UNDER_COMPARE_TO_STAT_CASTER" ? COMPARED[e.condStat ?? ""] : undefined;
    if (e.cond ? !range && !atLeast : !e.skills?.length) return [];
    return [{ value: e.v, ...(e.skills?.length ? { skills: e.skills } : {}), ...(range ? { range } : {}), ...(atLeast ? { atLeast } : {}) }];
  });
  return dmg.length > 0 ? { dmg } : {};
}

/** A Chaos reactor or module (`chaosSlotOf` ≠ null). Neither enhances nor
 *  breaks through: the client's `CItemMainOption.OptionValue` is the table
 *  value (`trunc(f32(1 + 0 + 0) × v × f32(1 + 0))`), and `SetItemOptionsValue`
 *  adds a reactor's lines to `ItemOptionValue` / `ItemOptionValueRate` like
 *  any main stat (outside PvP / RTA, `IsChaosGrowthExcludedContent`).
 *  - Reactor: one main per `OptionList` id. A stat line resolves from
 *    `options.json`; an ELEM line (`IOT_BUFF`) from `buffs.json`, combat-only
 *    (it only applies against a target of one element).
 *  - Module: its Unique Effect (`SpecialOptionID`, `m_ChaosModuleOption`) in
 *    `chaosEffect`; a `BT_STAT_PREMIUM` part is a `fromBuff` main too (the
 *    client's item buffs feed `SetBuffPremiumValue`).
 *  The `SubOptionList` of a Chaos piece holds its Astral Prisms, in `prisms`
 *  (never subs, never on the sheet: each applies in one content only). */
function parseChaosPiece(item: RawItem, slot: ChaosSlot, game: GameData): GearPiece {
  const id = String(item.ItemID);
  const chaos = game.chaosEquipment!;
  const info = game.items[id];
  const main: RolledStat[] = [];
  let chaosEffect: ChaosEffect | undefined;
  let classLimit: string | null = null;
  let grade: string | undefined;
  if (slot === "chaosReactor") {
    const reactor = chaos.reactors[id];
    grade = reactor?.grade;
    // A line's rank: its entry in one of the reactor's slot groups, else in
    // any other (a line rolled before a patch moved the reactor's groups).
    const rankOf = (oid: number): { chaosGrade: number } | Record<string, never> => {
      for (const group of [...(reactor?.slots ?? []), ...Object.keys(chaos.reactorGroups)]) {
        const e = chaos.reactorGroups[group]?.find((x) => x.id === String(oid));
        if (e && Number.isFinite(e.grade)) return { chaosGrade: e.grade };
      }
      return {};
    };
    for (const oid of item.OptionList ?? []) {
      if (!oid) continue;
      const buffMain = resolveBuffMain(oid, 0, game);
      if (buffMain) { main.push({ ...buffMain, ...rankOf(oid) }); continue; }
      const def = game.options[String(oid)];
      if (!def || "buffId" in def) continue;
      const r = resolveOption(def, 1);
      if (r) main.push({ stat: r.stat, value: r.value, percent: r.percent, source: "option", ...rankOf(oid) });
    }
  } else {
    const mod = chaos.modules[id];
    grade = mod?.grade;
    classLimit = mod?.classLimit ?? null;
    const specialOptionId = item.SpecialOptionID ?? item.SingularityOptionID;
    const opt = specialOptionId ? game.chaosModuleOptions?.[String(specialOptionId)] : undefined;
    if (opt) {
      chaosEffect = {
        effect: opt.effect, level: opt.level, ...(typeof opt.grade === "number" ? { grade: opt.grade } : {}),
        name: opt.name ?? null, desc: opt.desc ?? null, combatOnly: opt.combatOnly,
        ...chaosDamageOf(opt.combatEffects),
      };
      for (const e of opt.combatEffects) {
        if (e.type !== "BT_STAT_PREMIUM" || e.target !== "ME" || e.cond || !e.st || !e.ap || e.v == null) continue;
        const r = resolveOption({ st: e.st, ap: e.ap, v: e.v }, 1);
        if (r) main.push({ ...r, fromBuff: true, source: "chaosModule", name: opt.name ?? null, desc: opt.desc ?? null });
      }
    }
  }
  const prisms = parsePrisms(item, game);
  return {
    uid: item.ItemUID,
    itemId: item.ItemID,
    slot,
    setId: null,
    armorSetId: null,
    rarity: rarityOfGrade(grade ?? info?.grade),
    star: null,
    name: info?.name ?? null,
    classLimit,
    breakthrough: 0,
    reforgeCount: 0,
    enhanceLevel: 0,
    singularityLevel: 0,
    ascended: false,
    locked: item.IsLock === 1,
    equippedBy: item.CharUID === "0" ? null : item.CharUID,
    main,
    subs: [],
    ...(chaosEffect ? { chaosEffect } : {}),
    ...(prisms.length > 0 ? { prisms } : {}),
  };
}

/** The Astral Prisms of a Chaos piece (`CItem.GetPrismBuffTempletList`):
 *  each prism's buff at the level = the number of prisms of its element on
 *  the piece, at least 1. An option outside `chaos-equipment.json › prisms`
 *  (or a buff missing from `buffs.json`) is skipped. */
function parsePrisms(item: RawItem, game: GameData): ChaosPrism[] {
  const table = game.chaosEquipment?.prisms;
  if (!table) return [];
  const defs = (item.SubOptionList ?? [])
    .map((s) => (s?.OptionID ? table[String(s.OptionID)] : undefined))
    .filter((d): d is NonNullable<typeof d> => d != null);
  const perElement = new Map<string, number>();
  for (const d of defs) perElement.set(d.element, (perElement.get(d.element) ?? 0) + 1);
  const out: ChaosPrism[] = [];
  for (const d of defs) {
    const levels = game.buffs[d.buffId];
    if (!levels || levels.length === 0) continue;
    // More prisms of one element than the buff has levels: the value stops at the
    // last level, and so does the level shown.
    const level = Math.min(Math.max(1, perElement.get(d.element) ?? 1), levels.length);
    const row = levels[level - 1];
    const r = row ? resolveOption(row, 1) : null;
    if (!r) continue;
    out.push({ itemId: Number(d.item), element: d.element, level, content: row!.type ?? null, stat: r.stat, value: r.value, percent: r.percent });
  }
  return out;
}

function toRolled(optionId: number, ticks: number, game: GameData | undefined): RolledStat | null {
  if (!game) return null;
  const r = resolveStat(optionId, ticks, game.options);
  if (!r) return null;
  return { stat: r.stat, value: r.value, percent: r.percent };
}

/** Resolve a main-stat OptionID that points at a buff (IOT_BUFF in ItemOptionTemplet)
 *  rather than a direct stat. Talisman (ooparts) mains take this path: the BuffID
 *  has a per-level stat table in BuffsTable; we pick the row matching the item's
 *  current enhanceLevel (clamping to the array bounds). Returns null when the
 *  OptionID isn't a buff or the lookup fails. */
function resolveBuffMain(optionId: number, enhanceLevel: number, game: GameData): RolledStat | null {
  const def = game.options[String(optionId)];
  if (!def || !("buffId" in def)) return null;
  const levels = game.buffs[def.buffId];
  if (!levels || levels.length === 0) return null;
  const idx = Math.max(0, Math.min(enhanceLevel, levels.length - 1));
  const row = levels[idx];
  if (!row) return null;
  const r = resolveOption(row, 1);
  if (!r) return null;
  return {
    stat: r.stat,
    value: r.value,
    percent: r.percent,
    fromBuff: true,
    source: "option",
    // EE conditional mains are real on the gear (and surface in the UI's
    // main-stat panel) but don't apply to the character sheet — combat-only.
    // A TARGET_ELEMENT buff (Chaos reactor ELEM line) is combat-only too.
    ...(row.combatOnly || row.targetElement ? { combatOnly: true } : {}),
    ...(row.targetElement ? { targetElement: row.targetElement } : {}),
    // EE main label resolved at build time ("DMG Increase vs Water", …).
    ...(row.name ? { name: row.name } : {}),
  };
}

const f32 = Math.fround;

/** Resolve the cumulative-Exp curve for a piece (slot+grade+star) and walk it to
 *  the highest level whose threshold is ≤ exp. Curve missing or exp=0 ⇒ +0.
 *
 *  A template carrying `enchantCostRate` (‰ of the curve: Festival 5★ 300,
 *  the beginner weapon 500, the "Settlement" 6★ pieces 300) scales every
 *  threshold the way the client does, `CItemEnchantTemplet.RequireExp(column,
 *  ItemEnchantCostRate)` = `(int)((float)threshold × ((float)rate × 0.001f))`
 *  (float32, truncated; the raw curve when the rate is ≤ 0). Without it a
 *  Festival weapon at +10 (Exp 3 750) read +6. */
export function levelFromExp(meta: EquipmentDef, enhance: EnhanceData, exp: number): number {
  if (exp <= 0 || !meta.grade || !meta.star) return 0;
  const curve = enhance.expCurves[`${meta.slot}|${meta.grade}|${meta.star}`];
  if (!curve) return 0;
  const rate = meta.enchantCostRate ?? 0;
  const scale = rate > 0 ? f32(rate * f32(0.001)) : 0;
  let lv = 0;
  for (let i = 1; i < curve.length; i++) {
    const raw = curve[i];
    if (raw === undefined) break;
    const threshold = rate > 0 ? Math.trunc(f32(raw * scale)) : raw;
    if (exp >= threshold) lv = i;
    else break;
  }
  return lv;
}

/** Main-stat multiplier for a given enhance/breakthrough/ascension state, in
 *  double. Talisman (slot=ooparts) has enhanceFactor=0 in-game ⇒ multiplier is
 *  a no-op (1). Only orders two states (`projectMainToCeiling`'s "never
 *  downgrade") and backs its ratio fallback — the actual values come from the
 *  game's float32 chain in `scaleMain`. */
function mainMult(slot: string, lv: number, tier: number, ascended: boolean, singLevel: number, e: EnhanceData): number {
  if (slot === "ooparts") return 1;
  let mult: number;
  if (ascended) {
    const stepsSum = e.singularity.steps.slice(0, singLevel).reduce((a, b) => a + b, 0);
    mult = 1 + e.enhanceFactor * e.maxEnhanceLevel + e.singularity.activation + stepsSum;
  } else {
    mult = 1 + e.enhanceFactor * lv;
  }
  return mult * (1 + e.tierFactor * tier);
}

/** Round a display-unit main-stat value: percent stats keep 1 decimal (floor),
 *  flat stats are integers (floor). Only for the ratio fallback of
 *  `projectMainToCeiling`. */
function roundMain(raw: number, percent: boolean): number {
  return percent ? Math.floor(raw * 10 + 1e-9) / 10 : Math.floor(raw + 1e-9);
}

/** Sequential float32 sum (chained fadd in the client) — term order matters.
 *  `CItem.GetEnchantFactor` sums the piece's ItemEnchantTemplet factors for
 *  levels 1..lv, `GetBreakLimitFactor` / `GetSingularityFactor` likewise.
 *  Copied from outerpedia `src/lib/damage/item.ts` (`sumFactorsF32`). */
function sumFactorsF32(factors: readonly number[]): number {
  let sum = 0;
  for (const f of factors) sum = f32(sum + f32(f));
  return sum;
}

/** `CItemMainOption.get_OptionValue`, in the client's exact instruction order:
 *  `trunc_f32(f32(f32(1 + enchant) + singularity) × OptionValue) × f32(1 + breakLimit))`.
 *  `optionValue` is the RAW table value (‰ for a percent stat); the result is
 *  in the same unit. Copied from outerpedia `src/lib/damage/item.ts`
 *  (`itemMainOptionValue`, 0 mismatch against the client). */
function itemMainOptionValue(optionValue: number, enchantFactor: number, breakLimitFactor: number, singularityFactor: number): number {
  let t = f32(f32(enchantFactor) + 1);
  t = f32(t + f32(singularityFactor));
  t = f32(t * f32(optionValue));
  t = f32(t * f32(f32(breakLimitFactor) + 1));
  return Math.trunc(t);
}

/** Enhance + breakthrough + (optional) singularity scaling of a regular main
 *  stat, as the game computes it (`CItem.InitializeOptionData`, float32).
 *  `optionValue` is the RAW `OptionValue` from `options.json` (before
 *  `resolveOption`'s ÷10 for a percent stat); returns the display value.
 *  Factors come from `enhance.json`: `enhanceFactor` once per enhance level
 *  (the max level once ascended), `tierFactor` once per breakthrough tier,
 *  `singularity.activation` + the steps reached — every client row equals
 *  these constants today. Talisman (ooparts) mains don't scale. */
export function scaleMain(optionValue: number, percent: boolean, slot: string, lv: number, tier: number, ascended: boolean, singLevel: number, e: EnhanceData): number {
  const toDisplay = (raw: number) => (percent ? raw / 10 : raw);
  if (slot === "ooparts") return toDisplay(optionValue);
  const enchant = sumFactorsF32(Array(ascended ? e.maxEnhanceLevel : lv).fill(e.enhanceFactor));
  const singularity = ascended ? sumFactorsF32([e.singularity.activation, ...e.singularity.steps.slice(0, singLevel)]) : 0;
  const breakLimit = sumFactorsF32(Array(tier).fill(e.tierFactor));
  return toDisplay(itemMainOptionValue(optionValue, enchant, breakLimit, singularity));
}

/** Target enhancement ceiling a piece is projected to by the reforge-mode
 *  preview. `classic` = the non-ascended endgame (+10, 6 reforge ticks);
 *  `ascended` = the Singularity endgame (+15, sing step 5, 9 ticks). The
 *  engine maps its `reforgeMode` to one of these and feeds it to
 *  `projectMainToCeiling` (main-stat re-scale, here) + `simulateReforges`
 *  (substat ticks, in the solver engine). */
export interface ReforgeCeiling {
  enhanceLevel: number;
  ascended: boolean;
  singularityLevel: number;
}

/** Re-scale a piece's regular main stats (`source: "option"`, non-buff) from
 *  its current enhance/ascension state to a target ceiling, for the Builder's
 *  reforge-mode preview ("show what this piece becomes at +15 ascended").
 *
 *  Parsed mains carry their +0 table value (`rawBase`), so the target value is
 *  `scaleMain` run again from it — the same number the game shows at that
 *  state. A main without `rawBase` (piece not built by the parser) falls back
 *  to the multiplier ratio `current / curMult × tgtMult`, slightly lossy (the
 *  original truncation is not undone) but sub-unit.
 *
 *  Never DOWNGRADES: a piece already past the ceiling (e.g. an ascended +15
 *  piece previewed in `classic` mode) is returned untouched. Talisman / EE,
 *  singularity rolls, EE passives and buff-shaped mains are left as-is — only
 *  the standard rolled mains scale with enhance. Returns the original piece
 *  reference when nothing changes (so callers can use identity to detect a
 *  projection happened). */
export function projectMainToCeiling(piece: GearPiece, game: GameData, target: ReforgeCeiling): GearPiece {
  const e = game.enhance;
  if (!e || !piece.slot || piece.slot === "ooparts" || piece.slot === "exclusive" || isChaosSlot(piece.slot)) return piece;
  const tier = piece.breakthrough;
  const curMult = mainMult(piece.slot, piece.enhanceLevel, tier, piece.ascended, piece.singularityLevel, e);
  const tgtMult = mainMult(piece.slot, target.enhanceLevel, tier, target.ascended, target.singularityLevel, e);
  // Don't downgrade a piece that's already beyond the previewed ceiling.
  if (tgtMult <= curMult || curMult === 0) return piece;
  const ratio = tgtMult / curMult;
  const slot = piece.slot;
  const main = piece.main.map((m) => {
    if (m.source !== "option" || m.fromBuff) return m;
    const value = m.rawBase != null
      ? scaleMain(m.rawBase, m.percent, slot, target.enhanceLevel, tier, target.ascended, target.singularityLevel, e)
      : roundMain(m.value * ratio, m.percent);
    return { ...m, value };
  });
  return {
    ...piece,
    main,
    enhanceLevel: target.enhanceLevel,
    ascended: target.ascended,
    singularityLevel: target.singularityLevel,
  };
}

export function parseGearPiece(item: RawItem, game?: GameData): GearPiece {
  const chaosSlot = chaosSlotOf(item.ItemID, game);
  if (chaosSlot && game) return parseChaosPiece(item, chaosSlot, game);
  const meta = game?.equipment[String(item.ItemID)];
  const enhance = game?.enhance;

  const ascended = item.SingularityStep > 0;
  const enhanceLevel = ascended
    ? 10 + item.SingularityLevel
    : (meta && enhance ? levelFromExp(meta, enhance, item.Exp) : 0);

  const subs: RolledStat[] = [];
  for (const s of item.SubOptionList ?? []) {
    // Skip empty padding slots only (OptionID=0). The captured `Level` is the
    // number of procs ABOVE the initial rolled tick — in-game displays
    // `LV (Level + 1)`. So Level=0 means a real sub with 1 proc (its base
    // value), NOT a placeholder. Validated against in-game readout:
    //   Surefire +15: 160005 L3 B2 → LV4 = 4 × 2% = 8% DMG+, …
    //   Fine Sword +0: 160013 L0 B0 → LV1 = 1 × 3 = 3 SPD
    if (s.OptionID === 0) continue;
    // A gem line (Talisman / EE socket, OptionID in the gem table) is worth its
    // fixed value whatever its `Level`: the client computes a sub line as
    // `min(OptionValue + Level × OptionFactor, OptionMaxValue)`
    // (`CItemSubOptionData`), and every gem templet (ItemOptionTemplet
    // 15001..15054) has no `OptionFactor` and `OptionMaxValue` = `OptionValue`.
    // The wire still carries a Level 0, 1 or 2 on gem lines (copied from the gem
    // stack it came from): reading it as ticks counted a 2.5 % EFF gem as 7.5 %.
    const isGem = game?.gems[String(s.OptionID)] != null;
    const totalTicks = isGem ? 1 : s.Level + 1;
    const reforgeTicks = isGem ? 0 : s.Level - s.BaseLevel;
    const r = toRolled(s.OptionID, totalTicks, game);
    // An option the game data doesn't know at all (neither an option nor a
    // gem) is left out, as the client does (`CItem.InitializeOptionData` skips
    // a sub line whose ItemOptionTemplet is missing). A known option that
    // doesn't resolve to a stat (an IOT_BUFF row, an unmapped stat), or any
    // line without game data, stays a 0 placeholder so its ticks still show.
    if (!r && game && game.options[String(s.OptionID)] == null && !isGem) continue;
    if (r) {
      // EFF / RES rate substats: keep the RAW per-mille display value (no bt
      // scaling). The in-game CalcFinalStat consumes these as `ItemOptionValueRate`
      // and multiplies the sum_flat (white EFF) by `(1 + sum_rate/1000)` — adding
      // a flat bt-scaled approximation only matches when baseline ≈ 100, and
      // diverges for higher baselines (e.g. G.Beth lv120 Ranger baseline EFF
      // 140 → +78 EFF mismatch vs in-game).
      subs.push({ ...r, ticks: totalTicks, reforgeTicks });
    } else {
      subs.push({ stat: "atk", value: 0, percent: false, ticks: totalTicks, reforgeTicks });
    }
  }

  const main: RolledStat[] = [];
  for (const oid of item.OptionList ?? []) {
    if (!oid) continue;
    // Talisman main stats are IOT_BUFF — they're already per-level (no scaling
    // applied on top). Try the buff path first; fall back to the standard IOT_STAT
    // path with enhance/tier/singularity scaling.
    if (game) {
      const buffMain = resolveBuffMain(oid, enhanceLevel, game);
      if (buffMain) { main.push(buffMain); continue; }
    }
    const r = toRolled(oid, 1, game); // base (+0) value, before enhancement scaling
    if (!r) continue;
    const def = game?.options[String(oid)];
    if (enhance && meta && def && !("buffId" in def)) {
      const scaled = scaleMain(def.v, r.percent, meta.slot, enhanceLevel, item.BreakLimitLevel, ascended, item.SingularityLevel, enhance);
      main.push({ ...r, value: scaled, source: "option", rawBase: def.v });
    } else {
      main.push({ ...r, source: "option" });
    }
  }

  // EE Hit AP / Kill AP line. Once its EnchantLevel is past 0, the client
  // gives an EE `m_ExclusiveStatOption` = `CItemSubOptionData(<the row of the
  // EE's option group>, 0, EnchantLevel)` (`CItem.InitializeOptionData`), i.e.
  // `min(OptionValue + Level × OptionFactor, OptionMaxValue)` with no
  // OptionValue: `min(Level × f, max)` (ST_HIT_AP ×1 cap 10, ST_KILL_AP ×2
  // cap 20). That row is the EE's main option (its `MainOptionGroupID` is the
  // EE's own id, one row per group), which the contract carries with `st` /
  // `ap` / `f` / `max` beside its `buffId`. It is a chain-point gain: shown on
  // the piece, off the character sheet and the CP (the client counts neither),
  // hence `combatOnly` so every stat aggregator skips it.
  if (game && meta?.slot === "exclusive" && enhanceLevel > 0) {
    for (const oid of item.OptionList ?? []) {
      const def = oid ? game.options[String(oid)] : undefined;
      if (!def || !("buffId" in def) || !def.st || !def.ap || def.f == null || def.max == null) continue;
      const r = resolveOption({ st: def.st, ap: def.ap, v: Math.min(enhanceLevel * def.f, def.max) }, 1);
      if (r) main.push({ ...r, source: "option", combatOnly: true });
    }
  }

  // Singularity-ascended pieces (weapon / accessory / armor 4-piece) roll an
  // unconditional `BT_STAT_PREMIUM` unique option captured as
  // `SpecialOptionID` (client 1.4.23+; `SingularityOptionID` in older
  // captures). The unconditional variants are unconditional
  // DMG_BOOST (weapon/acc) or DMG_REDUCE_RATE (armor) — always on the
  // character sheet, routed through BuffValueRate (fromBuff=true). The
  // conditional `BT_STAT|TARGET_ELEMENT` and `BT_STAT|TARGET_HAS_BUFF`
  // variants (combat-only) are filtered out by the solver generator.
  // On a Chaos module the same field is the module's Unique Effect, never a
  // singularity option (`CItem.InitializeOptionData`): only a piece of one
  // of the 8 gear slots reads it.
  const specialOptionId = item.SpecialOptionID ?? item.SingularityOptionID;
  if (game && specialOptionId && GEAR_SLOTS.has(meta?.slot ?? "")) {
    const sopt = game.singularityOptions?.[String(specialOptionId)];
    if (sopt) {
      const resolved = resolveOption(sopt, 1);
      if (resolved) main.push({
        ...resolved,
        fromBuff: true,
        source: "singularity",
        name: sopt.name ?? null,
        desc: sopt.desc ?? null,
        combatOnly: sopt.combatOnly,
      });
    }
  }

  // Weapon / accessory unique-option passive, when one of its buffs lands on
  // the sheet (Phantasm Necrosis: SPD −30 %, Briareos's Ambition: RES +20..40 %).
  // The client takes the buff at Level = 1 + breakthrough; a breakthrough past
  // the list reads the last tier. Same shape as the EE passives below: a
  // `fromBuff` main feeding the stat's buff rate (`BuffValueRate`).
  if (game && (meta?.slot === "weapon" || meta?.slot === "accessory")) {
    const tiers = game.equipmentPassives?.[String(item.ItemID)]?.statsByTier;
    if (tiers && tiers.length > 0) {
      for (const sb of tiers[Math.min(item.BreakLimitLevel, tiers.length - 1)] ?? []) {
        // Every contract entry carries `ap`; one without it has no defined
        // channel, so it is skipped rather than guessed.
        if (!sb.ap) continue;
        const resolved = resolveOption({ st: sb.st, ap: sb.ap, v: sb.v }, 1);
        if (resolved) main.push({ ...resolved, fromBuff: true, source: "uniquePassive" });
      }
    }
  }

  // EE level-gated permanent passives. Each entry's `levelThreshold` is the
  // EE enhance level needed to activate: `1` = always-on once equipped, `10`
  // = unlocks at +10 (e.g. Caren's +20% DEF via `BID_CEQUIP_2000089_ADD`).
  // All entries are `BT_STAT_PREMIUM` permanent self buffs (filter applied
  // by the solver generator), so `fromBuff: true` routes them through
  // `BuffValueRate` like singularity / talisman mains.
  if (game && meta?.slot === "exclusive") {
    const ePassives = game.eePassives?.[String(item.ItemID)];
    if (ePassives) {
      for (const ep of ePassives) {
        // Lv 1 entries unlock at enhanceLevel ≥ 0 (always when equipped); higher
        // thresholds require an actual enhance level. The in-game EE description
        // gates the upgrade by its enhancement readout (+10 → unlocks the
        // "Upgrade Effect" text).
        const unlocked = ep.levelThreshold <= 1 || enhanceLevel >= ep.levelThreshold;
        if (!unlocked) continue;
        // EePassiveDef extends StatOption so the destructuring picks up
        // st/ap/v directly — no need to rebuild the triple.
        const resolved = resolveOption(ep, 1);
        if (resolved) main.push({ ...resolved, fromBuff: true, source: "eePassive" });
      }
    }
  }

  // Talisman / EE gem slots — raw OptionIDs preserved at slot position
  // (length always 5, 0 = empty). Other gear slots leave gemSlots undefined.
  const gemSlots = (meta?.slot === "ooparts" || meta?.slot === "exclusive")
    ? Array.from({ length: 5 }, (_, i) => item.SubOptionList?.[i]?.OptionID ?? 0)
    : undefined;

  return {
    uid: item.ItemUID,
    itemId: item.ItemID,
    slot: (meta?.slot as GearSlot) ?? null,
    setId: meta?.setId ?? null,
    armorSetId: meta?.armorSetId ?? null,
    rarity: (meta?.grade as Rarity) ?? null,
    star: meta?.star ?? null,
    name: meta?.name ?? null,
    classLimit: meta?.classLimit ?? null,
    breakthrough: item.BreakLimitLevel,
    reforgeCount: item.SmeltingCount,
    enhanceLevel,
    singularityLevel: item.SingularityLevel,
    ascended,
    locked: item.IsLock === 1,
    ...(enhanceLevel === 0 && Number(item.Exp) > 0 ? { fed: true as const } : {}),
    equippedBy: item.CharUID === "0" ? null : item.CharUID,
    main,
    subs,
    ...(gemSlots ? { gemSlots } : {}),
  };
}

/** The hero's four skill levels. A fused hero's come from the Core Fusion tier,
 *  not from the hero underneath: the client rebuilds its skills on the tier's
 *  row (`CWebRES_CharacterFusion`: `Skill_1_Level` … `Skill_4_Level`), whose
 *  four levels are the tier itself, on every row. Checked on 22/12 against the
 *  account's total CP: exact over 126 heroes, 3 900 short with the captured
 *  levels of three fused heroes (1/1/1/1, 1/1/1/1, 3/3/4/3 at tier 5). */
function skillsOf(c: RawCharacter): Pick<Character, "skills" | "ownSkills"> {
  const tier = Number(c.FusionCharID ?? 0) ? Number(c.FusionLevel ?? 0) || 0 : 0;
  const own = { first: c.First, second: c.Second, ultimate: c.Ultimate, chainPassive: c.ChainPassive };
  return tier > 0 ? { skills: { first: tier, second: tier, ultimate: tier, chainPassive: tier }, ownSkills: own } : { skills: own };
}

export function parseInventory(
  userItem: RawUserItem,
  userCharacter?: RawUserCharacter,
  game?: GameData,
): Inventory {
  const gear = userItem.ItemList.filter((i) => isGear(i, game)).map((i) => parseGearPiece(i, game));
  const unknownGear = userItem.ItemList.filter((i) => isUnknownGear(i, game)).length;
  const characters: Character[] = (userCharacter?.CharList ?? []).map((c) => ({
    uid: c.CharUID,
    charId: c.CharID,
    name: game?.characters[String(c.CharID)]?.name ?? null,
    stars: c.TransStar,
    locked: c.IsLock === 1,
    exp: c.Exp,
    levelMaxStep: c.LevelMaxStep,
    trustExp: c.TrustExp,
    ...skillsOf(c),
    fusionCharId: Number(c.FusionCharID ?? 0) || 0,
    fusionLevel: Number(c.FusionLevel ?? 0) || 0,
    ...(Number(c.ChaosRiftPlayCount) > 0 ? { riftUses: Number(c.ChaosRiftPlayCount) } : {}),
  }));
  const sortOrderOf = presetSortOrders(userItem.PresetOrderList);
  const presets: Preset[] = (userItem.PresetList ?? []).map((p) => ({
    num: p.Num,
    name: decodeBase64Utf8(p.Name),
    // Client 1.4.23 lists 10 slots (Chaos reactor and module last): the 8
    // first keep their meaning…
    itemUids: (p.ItemUIDList ?? []).slice(0, PRESET_GEAR_SLOTS).map(String),
    // …and the Chaos reactor and module apart ("0" = empty, or a capture
    // from before 1.4.23).
    chaosUids: CHAOS_WIRE_SLOTS.map((_, i) => String(p.ItemUIDList?.[PRESET_GEAR_SLOTS + i] ?? 0)),
    favorite: (p.Favorites ?? 0) !== 0,
    presetType: Number(p.PresetType ?? 0) || 0,
    sortOrder: sortOrderOf(p.Num),
  }));
  const gameTeams = parseGameTeams(userCharacter?.DeckList);
  return { gear, characters, presets, ...(Array.isArray(userItem.PresetList) ? {} : { presetsUnread: true }), ...(gameTeams.length > 0 ? { gameTeams } : {}), ...(userItem.EditedInApp ? { editedInApp: true } : {}), ...(unknownGear > 0 ? { unknownGear } : {}) };
}

/** A uid as the inventory spells it; null for an empty one (0, "0", ""). */
export function gameUidOf(v: unknown): string | null {
  const s = typeof v === "string" || typeof v === "number" ? String(v) : "";
  return /^\d+$/.test(s) && !/^0+$/.test(s) ? s : null;
}

/** Heroes in an in-game team. */
export const TEAM_POSITIONS = 4;

/** The preparation screen's teams (`user_character.json › DeckList`), in its
 *  order. Positions: 0 right, 1 top, 2 bottom, 3 left. */
export function parseGameTeams(list: unknown): GameTeam[] {
  if (!Array.isArray(list)) return [];
  return list.filter((d): d is Record<string, unknown> => !!d && typeof d === "object").map((d) => {
    const chars = Array.isArray(d.CharList) ? d.CharList : [];
    return {
      num: Number(d.Num) || 0,
      name: typeof d.DeckName === "string" ? decodeBase64Utf8(d.DeckName) : "",
      cp: Number(d.BattlePower) || 0,
      heroes: Array.from({ length: TEAM_POSITIONS }, (_, i) => gameUidOf(chars[i])),
    };
  }).sort((a, b) => a.num - b.num);
}

/** `Num` → `SortOrder` from `PresetOrderList`, mirror of the client's
 *  `CItemInventory.InitPresetList` / `GetOrderValue`: the first entry carrying
 *  that `Num`, whatever its `PresetType` (the client doesn't check it either),
 *  0 when none does or the list is absent. */
function presetSortOrders(list: RawUserItem["PresetOrderList"]): (num: number) => number {
  const byNum = new Map<number, number>();
  for (const order of list ?? []) {
    for (const e of order?.SortOrder ?? []) {
      if (e?.Num == null || byNum.has(e.Num)) continue;
      byNum.set(e.Num, Number(e.SortOrder ?? 0) || 0);
    }
  }
  return (num) => byNum.get(num) ?? 0;
}

/** The in-game preset list order, mirror of the client's
 *  `CEquipPresetData.SortPreset` (one list per `PRESET_TYPE`, so the regular
 *  presets come before the Master League ones here): favorites first, then
 *  `sortOrder` descending, then `num` ascending. */
export function comparePresets(a: Preset, b: Preset): number {
  return a.presetType - b.presetType
    || Number(b.favorite) - Number(a.favorite)
    || b.sortOrder - a.sortOrder
    || a.num - b.num;
}

/** Decode a base64 string to UTF-8 using `atob` + `TextDecoder` — both are
 *  globals in Node 20+ (the project's `engines.node`) and in Electron's
 *  Chromium renderer. Core's tsconfig omits the DOM lib (runtime-agnostic
 *  by design), so we access them via a typed `globalThis` view instead of
 *  forcing every consumer to include lib.dom. */
function decodeBase64Utf8(b64: string): string {
  const g = globalThis as unknown as {
    atob: (s: string) => string;
    TextDecoder: new (label?: string) => { decode(input: Uint8Array): string };
  };
  try {
    const bin = g.atob(b64);
    const bytes = Uint8Array.from(bin, (c: string) => c.charCodeAt(0));
    return new g.TextDecoder("utf-8").decode(bytes);
  } catch {
    return b64;
  }
}

/** One row of the captured `/gift/info` PersonalGiftList: the Personal Gift
 *  node `GiftID` (a `CharacterAwakeningNodeTemplet` NodeID) of `CharID` at
 *  `Level`. The `/gift/enchant` reply carries no level: a level goes up in
 *  the capture at the next `/gift/info`. */
export interface RawPersonalGift { CharID: number; GiftID: number; Level: number }

/** The inventory with each hero's Personal Gift levels (`Character.personalGift`)
 *  taken from PersonalGiftList, matched on the hero's base `CharID`, or on its
 *  `fusionCharId` when the list doesn't name the base one (no capture yet shows
 *  which of the two the game files a Core Fusion hero under; R-074). Never both:
 *  rows under the base ID win. A hero the list doesn't name keeps none (nothing
 *  counted); a level ≤ 0 is dropped. */
export function withPersonalGift(inv: Inventory, list: readonly RawPersonalGift[] | null | undefined): Inventory {
  if (!list || list.length === 0) return inv;
  const byChar = new Map<number, Record<string, number>>();
  for (const g of list) {
    const level = Number(g.Level) || 0;
    if (level <= 0) continue;
    const levels = byChar.get(g.CharID) ?? {};
    levels[String(g.GiftID)] = level;
    byChar.set(g.CharID, levels);
  }
  if (byChar.size === 0) return inv;
  return {
    ...inv,
    characters: inv.characters.map((c) => {
      const levels = byChar.get(c.charId) ?? (c.fusionCharId !== 0 ? byChar.get(c.fusionCharId) : undefined);
      return levels ? { ...c, personalGift: levels } : c;
    }),
  };
}

/** The game's day of `time`: it resets at 00:00 UTC. */
export const gameDayOf = (time: number): string => new Date(time).toISOString().slice(0, 10);

/** The inventory with the hero of today's Quirk Infusion marked (`giftDay`).
 *  `uids`: DailyGiftCharUIDList; `serverTime`: `UserInfo.ServerLocalTime` of the
 *  same login. Without a readable time, nobody is: the list may be an old one. */
export function withDailyGift(inv: Inventory, uids: readonly unknown[] | null | undefined, serverTime: string | null | undefined): Inventory {
  const at = Date.parse(serverTime ?? "");
  if (!Array.isArray(uids) || uids.length === 0 || Number.isNaN(at)) return inv;
  const given = new Set(uids.map(String));
  return { ...inv, characters: inv.characters.map((c) => (given.has(c.uid) ? { ...c, giftDay: gameDayOf(at) } : c)) };
}
