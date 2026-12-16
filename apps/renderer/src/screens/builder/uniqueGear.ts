/**
 * Builder Unique gear panel model — per column (Weapon, Accessory,
 * Talisman): the main stats, then every unique piece the hero's class can
 * wear, owned or not (mock-up validated by sevih, 16/12 14:03).
 *
 * A piece is listed by its effect (`EquipmentDef.setId`, what the solver
 * filters on); a talisman by its family (the talismans sharing a name, each
 * star with its own `setId`, `talismanFamilyKeys`). Its owned copies count
 * by their main stats: with main stats wanted or excluded, a copy is usable
 * when the solver's pool filter would keep it (`fitsMains`, the engine's
 * rule). The pieces come in three groups, each in the game's order: usable,
 * then « owned, not with ‹stat› », then not owned — the last two greyed.
 */
import type { GameData, GearPiece, Inventory } from "@gear-solver/core";
import { mainStatKeysOf, type ChipState, type SolverFilters } from "../../lib/solver/builderFilters.js";
import { familyState } from "../../lib/solver/talismanFamily.js";
import { toDesignRarity, type DesignRarity } from "../../design/tokens.js";
import { mainStatCatalogFromInventory } from "./catalogs.js";
import { statLabelFor } from "./statColumns.js";

export type UniqueColumnKey = "weapon" | "accessory" | "talisman";
export const UNIQUE_COLUMNS: ReadonlyArray<{ key: UniqueColumnKey; title: string; engineSlot: string }> = [
  { key: "weapon", title: "Weapon", engineSlot: "weapon" },
  { key: "accessory", title: "Accessory", engineSlot: "accessory" },
  { key: "talisman", title: "Talisman", engineSlot: "ooparts" },
];

/** One unique piece of a column (all its stars). */
export interface UniqueItem {
  /** The effect keys it stands for (one `setId`; a talisman family: several). */
  keys: string[];
  name: string;
  /** The other names its lower stars carry (same effect), for the tooltip. */
  otherNames: string[];
  /** Item art and rarity of its top star. */
  image: string | null;
  rarity: DesignRarity | null;
  /** Its passive's T4 text, null when unknown. */
  descT4: string | null;
  /** The main stats of each owned copy the hero can wear (one list per copy). */
  copies: string[][];
}

export interface UniqueColumnCatalog {
  key: UniqueColumnKey;
  title: string;
  /** The main stats seen on this slot in the inventory (any class), in the
   *  display order: `owned` = on a piece the hero can wear. */
  mains: Array<{ key: string; label: string; owned: boolean }>;
  items: UniqueItem[];
}

const setIdRank = (id: string): number => {
  const n = Number.parseInt(id, 10);
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
};

/** The three columns for `heroClass` (`CCT_*`; null = every class). A piece
 *  of another class stays listed while a pick holds one of its keys, so the
 *  pick can be seen and dropped. */
export function uniqueGearCatalog(
  inventory: Inventory | null,
  game: GameData | null,
  heroClass: string | null,
  picked: Readonly<Record<UniqueColumnKey, Readonly<Record<string, unknown>>>> = { weapon: {}, accessory: {}, talisman: {} },
): UniqueColumnCatalog[] {
  return UNIQUE_COLUMNS.map((col) => {
    const groups = new Map<string, { keys: Set<string>; names: Set<string>; top: { star: number; id: string } | null; rank: number; fits: boolean }>();
    for (const [id, def] of Object.entries(game?.equipment ?? {})) {
      if (def.slot !== col.engineSlot || !def.setId || def.grade !== "unique") continue;
      const name = (def.name ?? "").trim();
      const groupKey = col.key === "talisman" ? `name:${name}` : def.setId;
      let g = groups.get(groupKey);
      if (!g) groups.set(groupKey, g = { keys: new Set(), names: new Set(), top: null, rank: setIdRank(def.setId), fits: false });
      g.keys.add(def.setId);
      if (name) g.names.add(name);
      g.rank = Math.min(g.rank, setIdRank(def.setId));
      if (!heroClass || !def.classLimit || def.classLimit === heroClass) g.fits = true;
      const star = def.star ?? 0;
      if (!g.top || star > g.top.star) g.top = { star, id };
    }
    const copiesByKey = new Map<string, string[][]>();
    for (const piece of inventory?.gear ?? []) {
      if (piece.slot !== col.engineSlot) continue;
      if (heroClass && piece.classLimit && piece.classLimit !== heroClass) continue;
      const key = game?.equipment[String(piece.itemId)]?.setId;
      if (!key) continue;
      const list = copiesByKey.get(key) ?? [];
      list.push(mainStatKeysOf(piece as Pick<GearPiece, "main">));
      copiesByKey.set(key, list);
    }
    const items: UniqueItem[] = [...groups.values()]
      .filter((g) => g.fits || [...g.keys].some((k) => k in picked[col.key]))
      .sort((a, b) => a.rank - b.rank)
      .map((g) => {
        const def = g.top ? game!.equipment[g.top.id]! : null;
        const passive = g.top ? game!.equipmentPassives?.[g.top.id] : undefined;
        const name = (def?.name ?? "").trim() || [...g.keys][0]!;
        return {
          keys: [...g.keys],
          name,
          otherNames: [...g.names].filter((n) => n !== name),
          image: def?.image ?? null,
          rarity: def?.grade ? toDesignRarity(def.grade) : null,
          descT4: passive?.textByTier?.[4] ?? null,
          copies: [...g.keys].flatMap((k) => copiesByKey.get(k) ?? []),
        };
      });
    const owned = new Set(mainStatCatalogFromInventory(inventory, col.key, heroClass).map((m) => m.key));
    const mains = mainStatCatalogFromInventory(inventory, col.key, null)
      .map((m) => ({ key: m.key, label: m.label, owned: owned.has(m.key) }));
    return { key: col.key, title: col.title, mains, items };
  });
}

/** Whether a copy with main stats `stats` passes the slot's main-stat picks
 *  — the engine's pool rule: an excluded main drops it, and with mains
 *  wanted it needs one of them. */
export function fitsMains(stats: readonly string[], wanted: Readonly<Record<string, boolean>>, excluded: Readonly<Record<string, boolean>>): boolean {
  if (stats.some((s) => excluded[s])) return false;
  const anyWanted = Object.values(wanted).some(Boolean);
  return !anyWanted || stats.some((s) => wanted[s]);
}

export type MainChip = { key: string; label: string; state: "off" | "wanted" | "excluded"; owned: boolean };

export interface UniqueItemView {
  item: UniqueItem;
  state: ChipState;
  /** 0 usable, 1 owned but not with the wanted mains, 2 not owned. */
  tier: 0 | 1 | 2;
  /** Copies the solver may use. */
  usable: number;
  /** A required or excluded pick on a piece no longer usable: amber, a
   *  click drops it. */
  orphan: boolean;
  /** Greyed and not clickable. */
  disabled: boolean;
  /** The group heading above this piece (the first of a greyed group). */
  divider: string | null;
  /** Why the piece is greyed, null when it is usable. */
  why: string | null;
}

export interface UniqueColumnView {
  key: UniqueColumnKey;
  title: string;
  mains: MainChip[];
  items: UniqueItemView[];
}

const EFFECT_MAP: Record<UniqueColumnKey, "weaponEffectPicks" | "accessoryEffectPicks" | "talismanEffectPicks"> = {
  weapon: "weaponEffectPicks", accessory: "accessoryEffectPicks", talisman: "talismanEffectPicks",
};

/** The state of a piece over its keys (`familyState`: a pick on one star of
 *  a talisman counts for the family, required over excluded — R-148). */
export function itemState(item: UniqueItem, picks: Readonly<Record<string, ChipState>>): ChipState {
  return familyState(item.keys.map((k) => picks[k]));
}

/** The panel as the filters leave it. */
export function uniqueGearView(catalog: readonly UniqueColumnCatalog[], filters: Pick<SolverFilters, "mainPicks" | "mainExcludes" | "weaponEffectPicks" | "accessoryEffectPicks" | "talismanEffectPicks">): UniqueColumnView[] {
  return catalog.map((col) => {
    const wanted = filters.mainPicks[col.key] ?? {};
    const excluded = filters.mainExcludes?.[col.key] ?? {};
    const picks = filters[EFFECT_MAP[col.key]] as Record<string, ChipState>;
    // A main picked on this slot but no longer seen in the inventory stays
    // listed (greyed, so it can be dropped).
    const seen = new Set(col.mains.map((m) => m.key));
    const extra = [...Object.keys(wanted), ...Object.keys(excluded)].filter((k) => (wanted[k] || excluded[k]) && !seen.has(k));
    const mains: MainChip[] = [
      ...col.mains,
      ...[...new Set(extra)].map((k) => ({ key: k, label: statLabelFor(k), owned: false })),
    ].map((m) => ({ ...m, state: excluded[m.key] ? "excluded" : wanted[m.key] ? "wanted" : "off" }));
    const wantedLabels = mains.filter((m) => m.state === "wanted").map((m) => m.label);
    const excludedLabels = mains.filter((m) => m.state === "excluded").map((m) => m.label);
    const mainsText = wantedLabels.length > 0 ? wantedLabels.join(" or ") : `a main stat other than ${excludedLabels.join(", ")}`;
    const rows = col.items.map((item, at) => {
      const usable = item.copies.filter((stats) => fitsMains(stats, wanted, excluded)).length;
      const tier: 0 | 1 | 2 = usable > 0 ? 0 : item.copies.length > 0 ? 1 : 2;
      return { item, at, usable, tier };
    }).sort((a, b) => a.tier - b.tier || a.at - b.at);
    const items = rows.map((r, i): UniqueItemView => {
      const state = itemState(r.item, picks);
      const greyed = r.tier > 0;
      const orphan = greyed && (state === "required" || state === "excluded");
      const prev = rows[i - 1];
      return {
        item: r.item, state, tier: r.tier, usable: r.usable, orphan,
        disabled: greyed && !orphan && state !== "preferred",
        divider: greyed && (!prev || prev.tier !== r.tier) ? (r.tier === 1 ? `Owned, not with ${mainsText}` : "Not owned") : null,
        why: r.tier === 1 ? `You own it, but not with ${mainsText}` : r.tier === 2 ? `You don't own ${/^[AEIOU]/i.test(r.item.name) ? "an" : "a"} ${r.item.name}` : null,
      };
    });
    return { key: col.key, title: col.title, mains, items };
  });
}

/** Picks the Unique gear button counts: main stats wanted or excluded on
 *  the three slots, and the pieces picked (a talisman family once). */
export function uniqueGearPickCount(catalog: readonly UniqueColumnCatalog[], filters: Pick<SolverFilters, "mainPicks" | "mainExcludes" | "weaponEffectPicks" | "accessoryEffectPicks" | "talismanEffectPicks">): number {
  let n = 0;
  for (const col of UNIQUE_COLUMNS) {
    n += Object.values(filters.mainPicks[col.key] ?? {}).filter(Boolean).length;
    n += Object.values(filters.mainExcludes?.[col.key] ?? {}).filter(Boolean).length;
    const picks = filters[EFFECT_MAP[col.key]] as Record<string, ChipState>;
    const keys = new Set(Object.keys(picks));
    const items = catalog.find((c) => c.key === col.key)?.items ?? [];
    for (const item of items) {
      if (item.keys.some((k) => keys.has(k))) n++;
      for (const k of item.keys) keys.delete(k);
    }
    n += keys.size;
  }
  return n;
}
