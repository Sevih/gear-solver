/**
 * Design tokens for gear-solver UI — ported from
 * outerpedia/project/gs-data.jsx (Claude Design handoff bundle).
 *
 * Visual identity:
 * - Paybooc-Bold (UI, game face; Geist fallback) + Geist Mono (numbers/data) —
 *   matches the outerpedia site for brand consistency; Geist Mono's slashed zero
 *   keeps 0 distinct from 8 / O.
 * - Violet (#9D51FF) for the brand mark, cyan (#22d3ee) reserved for the
 *   primary solve/optimise action, gold (#fbbf24) for stat values, amber for
 *   star rows, Singularity vertical gradient cyan → violet → magenta.
 * - Item rarity uses the Outerplane gear vocabulary (normal/superior/epic/
 *   legendary) — we adapt our core `Rarity` type (normal/magic/rare/unique).
 */

import { isChaosSlot, type GearSlot } from "@gear-solver/core";

export type DesignRarity = "normal" | "superior" | "epic" | "legendary";
export type SlotId =
  | "weapon" | "helmet" | "armor" | "gloves" | "boots"
  | "accessory" | "talisman" | "exclusive"
  | "reactor" | "module";

export interface RarityTokens { label: string; short: string; fg: string; bd: string; bg: string }
export const RARITY: Record<DesignRarity, RarityTokens> = {
  normal:    { label: "Normal",    short: "N", fg: "#e5e7eb", bd: "rgba(229,231,235,0.30)", bg: "rgba(229,231,235,0.06)" },
  superior:  { label: "Superior",  short: "M", fg: "#4ade80", bd: "rgba(74,222,128,0.38)",  bg: "rgba(74,222,128,0.08)" },
  epic:      { label: "Epic",      short: "R", fg: "#93c5fd", bd: "rgba(147,197,253,0.42)", bg: "rgba(147,197,253,0.08)" },
  legendary: { label: "Legendary", short: "U", fg: "#f87171", bd: "rgba(248,113,113,0.42)", bg: "rgba(248,113,113,0.08)" },
};

export const SINGULARITY_GRADIENT_V = "linear-gradient(180deg, #16EBF1 0%, #9D51FF 50%, #E02BCD 100%)";
export const SINGULARITY_GRADIENT_H = "linear-gradient(90deg, #16EBF1 0%, #9D51FF 50%, #E02BCD 100%)";

export const TOKENS = {
  gold: "#fbbf24",
  cyan: "#22d3ee",
  buff: "#38bdf8",
  debuff: "#f87171",
  starGold: "#facc15",
} as const;

export type StatKind = "off" | "def" | "util";
export interface StatTokens {
  /** Short label (3-5 chars) used in dense UI (substat chips, sort headers). */
  label: string;
  /** Long label used in the item-detail panel - matches the in-game wording
   *  (sourced manually from TextSystem - the build pipeline could one day
   *  derive these from the game's locale tables, but the set of stat types
   *  is small enough to maintain by hand). */
  longLabel: string;
  kind: StatKind;
  color: string;
  icon: string | null;
}

/** Maps engine StatType → display labels + kind + color + APK icon filename.
 *  Icons live on the R2 bucket under /images/ui/stat/ (served at /img/ui/stat/) —
 *  render them through StatIcon, which owns that path.
 *  `null` when no game-side icon exists for the stat. */
export const STAT: Record<string, StatTokens> = {
  atk:       { label: "ATK",   longLabel: "Attack",            kind: "off",  color: "#fbbf24", icon: "CM_Stat_Icon_ATK" },
  atkPct:    { label: "ATK%",  longLabel: "Attack",            kind: "off",  color: "#fbbf24", icon: "CM_Stat_Icon_ATK" },
  hp:        { label: "HP",    longLabel: "HP",                kind: "def",  color: "#a3e635", icon: "CM_Stat_Icon_HP" },
  hpPct:     { label: "HP%",   longLabel: "HP",                kind: "def",  color: "#a3e635", icon: "CM_Stat_Icon_HP" },
  def:       { label: "DEF",   longLabel: "Defense",           kind: "def",  color: "#93c5fd", icon: "CM_Stat_Icon_DEF" },
  defPct:    { label: "DEF%",  longLabel: "Defense",           kind: "def",  color: "#93c5fd", icon: "CM_Stat_Icon_DEF" },
  spd:       { label: "SPD",   longLabel: "Speed",             kind: "util", color: "#22d3ee", icon: "CM_Stat_Icon_SPEED" },
  critRate:  { label: "CRC",   longLabel: "Crit Chance",       kind: "off",  color: "#fbbf24", icon: "CM_Stat_Icon_CRITICAL" },
  critDmg:   { label: "C.DMG", longLabel: "Crit DMG",          kind: "off",  color: "#fbbf24", icon: "CM_Stat_Icon_CRITICAL_DMG" },
  eff:       { label: "EFF",   longLabel: "Effectiveness",     kind: "util", color: "#38bdf8", icon: "CM_Stat_Icon_CHANCE" },
  // In-game name is "Resilience" (not "Effect Resistance" — that's other games' jargon).
  effRes:    { label: "RES",   longLabel: "Resilience",        kind: "util", color: "#38bdf8", icon: "CM_Stat_Icon_RESIST" },
  dmgUp:     { label: "DMG+",  longLabel: "DMG Increase",      kind: "off",  color: "#fb923c", icon: "CM_Stat_Icon_DMG_INCREASE" },
  dmgReduce: { label: "DMG-",  longLabel: "DMG Reduction",     kind: "def",  color: "#93c5fd", icon: "CM_Stat_Icon_ENEMY_DMG_REDUCE" },
  pen:       { label: "PEN",   longLabel: "Penetration",       kind: "off",  color: "#fbbf24", icon: "CM_Stat_Icon_PIERCE_POWER" },
  critDmgReduce: { label: "CDMG RED%", longLabel: "Crit DMG Reduction", kind: "def", color: "#93c5fd", icon: "CM_Stat_Icon_ENEMY_CRITICAL_DMG_REDUCE" },
  hitAp:     { label: "HitAP", longLabel: "Hit AP",            kind: "util", color: "#22d3ee", icon: null },
  killAp:    { label: "KillAP",longLabel: "Kill AP",           kind: "util", color: "#22d3ee", icon: null },
  // Set-bonus only stats — no in-game stat icon exists, fall back to the
  // short label via StatIcon's text path.
  lifesteal: { label: "LIFE",  longLabel: "Lifesteal",         kind: "util", color: "#fb7185", icon: null },
  counter:   { label: "CTR",   longLabel: "Counterattack",     kind: "util", color: "#fca5a5", icon: null },
  enterAp:   { label: "AP+",   longLabel: "Starting AP",       kind: "util", color: "#22d3ee", icon: null },
  // Combat-only EE main ("Accuracy vs <element>", labelled by its contract
  // `name`) — no in-game stat icon, text fallback.
  avoid:     { label: "ACC",   longLabel: "Accuracy",          kind: "util", color: "#22d3ee", icon: null },
};

export interface SlotMeta {
  id: SlotId;
  label: string;
  short: string;
  /** In-game inventory tab icon filename — served at /img/ui/inven/<icon>.webp.
   *  Naming gotchas: boots ↔ "Shoes", talisman ↔ "Oopart". The Chaos reactor
   *  and module icons are the game's own tabs too (`re_common`). */
  icon: string;
}
// Display order: weapon → accessory → armor pieces (top-down: helmet, armor,
// gloves, boots) → special gear (EE, talisman, then the Chaos reactor and
// module). Mirrors the in-game inventory tab ordering players are used to.
export const SLOTS: SlotMeta[] = [
  { id: "weapon",    label: "Weapon",    short: "WPN", icon: "CM_Inven_Tab_Weapon" },
  { id: "accessory", label: "Accessory", short: "ACC", icon: "CM_Inven_Tab_Accessory" },
  { id: "helmet",    label: "Helmet",    short: "HLM", icon: "CM_Inven_Tab_Helmet" },
  { id: "armor",     label: "Armor",     short: "ARM", icon: "CM_Inven_Tab_Armor" },
  { id: "gloves",    label: "Gloves",    short: "GLV", icon: "CM_Inven_Tab_Gloves" },
  { id: "boots",     label: "Boots",     short: "BTS", icon: "CM_Inven_Tab_Shoes" },
  { id: "exclusive", label: "Exclusive", short: "EE",  icon: "CM_Inven_Tab_Exclusive" },
  { id: "talisman",  label: "Talisman",  short: "TAL", icon: "CM_Inven_Tab_Oopart" },
  { id: "reactor",   label: "Reactor",   short: "RCT", icon: "CM_Inven_Tab_Reactor" },
  { id: "module",    label: "Module",    short: "MOD", icon: "CM_Inven_Tab_Module" },
];
export const SLOT_BY: Record<string, SlotMeta> = Object.fromEntries(SLOTS.map((s) => [s.id, s]));

/** The game's equipment screen, 4 × 2, row by row: Weapon, EE, Helmet, Armor /
 *  Accessory, Talisman, Gloves, Boots. The one order for a build's pieces
 *  (Builds cards, Presets, the Builder's bottom band); `SLOTS` above stays the
 *  Inventory tab's. */
export const GAME_GEAR_GRID: readonly SlotId[] = [
  "weapon", "exclusive", "helmet", "armor",
  "accessory", "talisman", "gloves", "boots",
];

/** The Chaos reactor and module: a third row under `GAME_GEAR_GRID` in the
 *  Optimizer's result band and Compare panel (sevih, 12/12: option (a)). */
export const CHAOS_GRID: readonly SlotId[] = ["reactor", "module"];

/** The game's equipment screen with the Chaos pieces, 5 × 2, row by row
 *  (sevih, 16/12 14:30): Weapon, EE, Reactor, Helmet, Armor / Accessory,
 *  Talisman, Module, Gloves, Boots. A hero's whole grid wherever the ten
 *  pieces are laid out (`GearGrid`: Heroes, Presets, Teams, Empty slots). */
export const HERO_GRID: readonly SlotId[] = [
  "weapon", "exclusive", "reactor", "helmet", "armor",
  "accessory", "talisman", "module", "gloves", "boots",
];
/** Columns of `HERO_GRID`. */
export const HERO_GRID_COLUMNS = 5;

/** The game's narrow equipment layout (sevih, 16/12 14:41), row by row:
 *  Weapon, Helmet, Armor / Accessory, Gloves, Boots / EE, Reactor /
 *  Talisman, Module, the last two rows centered under the first two. For a
 *  narrow place (Compare). */
export const HERO_GRID_NARROW: readonly SlotId[] = [
  "weapon", "helmet", "armor",
  "accessory", "gloves", "boots",
  "exclusive", "reactor",
  "talisman", "module",
];

/** True for the Chaos reactor / module design slots. */
export function isChaosDesignSlot(s: string | null | undefined): s is "reactor" | "module" {
  return s === "reactor" || s === "module";
}

/** Engine rarity → design rarity. The core types use the in-game vocabulary
 *  (normal/magic/rare/unique); the design adopts the localised one. */
export function toDesignRarity(r: string | null | undefined): DesignRarity {
  switch (r) {
    case "magic": return "superior";
    case "rare": return "epic";
    case "unique": return "legendary";
    default: return "normal";
  }
}

/** Engine slot ("ooparts" / "chaosReactor" / …) → design slot ID. */
export function toDesignSlot(s: string | null | undefined): SlotId | null {
  if (!s) return null;
  if (isChaosSlot(s)) return s === "chaosReactor" ? "reactor" : "module";
  if (s === "ooparts") return "talisman";
  if (s === "shoes") return "boots";
  // weapon | helmet | armor | gloves | boots | accessory | talisman | exclusive
  return s as SlotId;
}

/** Design slot ID → engine slot (the inverse of `toDesignSlot`). */
export function toEngineSlot(s: SlotId): GearSlot {
  if (s === "reactor") return "chaosReactor";
  if (s === "module") return "chaosModule";
  return s === "talisman" ? "ooparts" : s;
}
