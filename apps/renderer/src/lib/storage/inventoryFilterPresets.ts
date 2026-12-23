/**
 * Inventory filter presets — named snapshots of the Inventory's
 * `FilterState`, global (not per hero, unlike the Builder's
 * `filterPresets.ts`), plus the three built-in Scrap sets ("Scrap 5★",
 * "Scrap 6★", "Scrap non-legendary").
 *
 * On disk each entry keeps `filters` as the `FILTER_CODEC.serialize` string,
 * so a preset saved before a filter field existed reads that field's current
 * default through `FILTER_CODEC.deserialize`. The search `query` is never
 * stored: a preset is a set of criteria, not a lookup.
 *
 * Also owns `gs.gear.scrap.default`: the ids of the filter sets Gear › Scrap
 * opens on, one rule each, in order (the built-ins when absent, empty or all
 * unknown). Older lists are read through `readScrapIds`. Its Special Gear
 * counterpart is `gs.gear.scrap.specialDefault`, with its own built-ins.
 */
import { RARITY, type DesignRarity } from "../../design/tokens.js";
import { BETTER_REACTORS } from "../inventory/betterReactors.js";
import { MODULE_COPIES_KEPT, TALISMAN_COPIES_KEPT } from "../inventory/copies.js";
import { FILTER_CODEC, SCRAP_CATEGORIES, TAB_SLOTS, emptyFilters, type FilterState, type ScrapCategory } from "../../screens/inventory/filters.js";

export interface InventoryFilterPreset {
  id: string;
  name: string;
  filters: FilterState;
  createdAt: number;
}

/** On-disk shape — `filters` is the codec's JSON string. */
interface StoredPreset {
  id: string;
  name: string;
  filters: string;
  createdAt: number;
}

export const INVENTORY_FILTER_PRESETS_KEY = "gs.inv.filterPresets";
const KEY = INVENTORY_FILTER_PRESETS_KEY;

export const PRESET_NAME_MAX = 24;

/** Trimmed name when it is 1–24 characters and not a built-in's, else null. */
export function validPresetName(name: string): string | null {
  const n = name.trim();
  if (n.length === 0 || n.length > PRESET_NAME_MAX || EVERY_BUILTIN.some((b) => b.name === n)) return null;
  return n;
}

// ── built-in presets ────────────────────────────────────────────────────
export interface BuiltinScrapSet {
  id: string;
  name: string;
  title: string;
  filters: () => FilterState;
}

/** Every built-in's guard: never a piece worn, locked, or that a preset, a saved
 *  build, a team or the Worklist holds. */
const NOT_IN_USE = { showEquipped: false, hideLocked: true, notInPreset: true };

/** What every Gear built-in keeps: the six gear slots (never a Talisman, an EE or
 *  a Chaos piece: a 5★ Talisman exists), not in use, +0, T0, never reforged. */
const untouched = (): FilterState => ({
  ...emptyFilters(),
  slots: new Set(TAB_SLOTS.gear),
  enhanceZero: true,
  breakthroughZero: true,
  notReforged: true,
  ...NOT_IN_USE,
});

/** Defined in code on top of `emptyFilters()` so they follow the filter shape
 *  as it evolves. Listed first, never stored, never deletable. Gear › Scrap
 *  opens on them all (one rule each: a piece shows when it matches any). */
export const SCRAP_5: BuiltinScrapSet = {
  id: "builtin:scrap-5",
  name: "Scrap 5★",
  title: "Keeps the unused (not worn, locked nor in a preset) 5★ gear (weapon, accessory, armor) at +0, T0 and never reforged.",
  filters: () => ({ ...untouched(), stars: new Set([5]) }),
};
export const SCRAP_6: BuiltinScrapSet = {
  id: "builtin:scrap-6",
  name: "Scrap 6★",
  title: "Keeps the unused (not worn, locked nor in a preset) 6★ gear (weapon, accessory, armor) at +0, T0 and never reforged that lacks three sub lines at base tier 3 or better.",
  filters: () => ({ ...untouched(), stars: new Set([6]), baseRolls: { op: "gte", lines: [3, 3, 3, null], not: true } }),
};
export const SCRAP_NON_LEGENDARY: BuiltinScrapSet = {
  id: "builtin:scrap-non-legendary",
  name: "Scrap non-legendary",
  title: "Keeps the unused (not worn, locked nor in a preset) Normal, Superior and Epic gear (weapon, accessory, armor) at +0, T0 and never reforged, whatever its stars and rolls.",
  filters: () => ({ ...untouched(), rarities: new Set((Object.keys(RARITY) as DesignRarity[]).filter((r) => r !== "legendary")) }),
};
export const SCRAP_BUILTINS: readonly BuiltinScrapSet[] = [SCRAP_5, SCRAP_6, SCRAP_NON_LEGENDARY];
/** Special Gear's. An EE is never offered (`matchesScrap`). */
export const SCRAP_TALISMAN_5: BuiltinScrapSet = {
  id: "builtin:scrap-talisman-5",
  name: "Scrap 5★ talismans",
  title: "Keeps the unused (not worn, locked nor in a preset) 5★ talismans at +0 without any gem.",
  filters: () => ({ ...emptyFilters(), slots: new Set(["talisman"]), stars: new Set([5]), enhanceZero: true, noGems: true, ...NOT_IN_USE }),
};
export const SCRAP_TALISMAN_COPIES: BuiltinScrapSet = {
  id: "builtin:scrap-talisman-copies",
  name: "Scrap extra talismans",
  title: `Keeps the unused (not worn, locked nor in a preset) talismans at +0 without any gem, beyond ${TALISMAN_COPIES_KEPT} copies of the same talisman with the same main stat.`,
  filters: () => ({ ...emptyFilters(), slots: new Set(["talisman"]), enhanceZero: true, noGems: true, ...NOT_IN_USE, copiesKept: TALISMAN_COPIES_KEPT }),
};
export const SCRAP_REACTOR_USELESS: BuiltinScrapSet = {
  id: "builtin:scrap-reactor-useless",
  name: "Scrap useless reactors",
  title: "Keeps the unused (not worn, locked nor in a preset) Epic Reactors whose every line is useless: Crit DMG Reduction or Resilience at any rank, or DMG Increase or DMG Reduction against an element below rank A. Never a Legendary one.",
  filters: () => ({
    ...emptyFilters(), slots: new Set(["reactor"]), rarities: new Set(["epic"]), ...NOT_IN_USE,
    reactorRanks: { kind: "element", only: true, which: "none", minRank: 6, ignored: ["critDmgReduce", "effRes"] },
  }),
};
export const SCRAP_REACTOR_BETTER: BuiltinScrapSet = {
  id: "builtin:scrap-reactor-better",
  name: "Scrap outclassed reactors",
  title: `Keeps the unused (not worn, locked nor in a preset) Epic Reactors when you own ${BETTER_REACTORS} others with the same lines at the same rank or better, never a Legendary one.`,
  filters: () => ({ ...emptyFilters(), slots: new Set(["reactor"]), rarities: new Set(["epic"]), ...NOT_IN_USE, betterOwned: BETTER_REACTORS }),
};
export const SCRAP_MODULE_COPIES: BuiltinScrapSet = {
  id: "builtin:scrap-module-copies",
  name: "Scrap extra modules",
  title: `Keeps the unused (not worn, locked nor in a preset) Epic Modules beyond the ${MODULE_COPIES_KEPT} best copies of the same effect for the same class, never a Legendary one.`,
  filters: () => ({ ...emptyFilters(), slots: new Set(["module"]), rarities: new Set(["epic"]), ...NOT_IN_USE, copiesKept: MODULE_COPIES_KEPT }),
};
/** Each category's built-ins, in the order Gear › Scrap opens on them. */
export const BUILTINS_OF: Record<ScrapCategory, readonly BuiltinScrapSet[]> = { gear: SCRAP_BUILTINS, special: [SCRAP_TALISMAN_5, SCRAP_TALISMAN_COPIES, SCRAP_REACTOR_USELESS, SCRAP_REACTOR_BETTER, SCRAP_MODULE_COPIES] };
const EVERY_BUILTIN: readonly BuiltinScrapSet[] = [...BUILTINS_OF.gear, ...BUILTINS_OF.special];
/** The former single built-in ("Scrap candidates", 5★ and 6★ not ≥ 3/3/3/X):
 *  a stored or imported Scrap default naming it reads as Scrap 5★ and Scrap 6★. */
export const LEGACY_SCRAP_CANDIDATES_ID = "builtin:scrap-candidates";

export function builtinScrapSet(id: string): BuiltinScrapSet | undefined {
  return EVERY_BUILTIN.find((b) => b.id === id);
}

/** Written after a list that is exactly Scrap 5★ and Scrap 6★ by choice (the
 *  user dropped the third built-in): without it that list is the former
 *  default. No filter set bears this id. */
const TWO_BY_CHOICE = "builtin:scrap-two";

function isFormerDefault(ids: readonly string[]): boolean {
  return ids.length === 2 && ids.includes(SCRAP_5.id) && ids.includes(SCRAP_6.id);
}

/** The ids of a stored or imported list: the former single built-in replaced
 *  by the two it became, then the former default (exactly those two) read as
 *  today's, with Scrap non-legendary. Any other list is the user's, kept. */
export function readScrapIds(stored: readonly string[]): string[] {
  const ids = stored.flatMap((id) => (id === LEGACY_SCRAP_CANDIDATES_ID ? [SCRAP_5.id, SCRAP_6.id] : [id]));
  if (isFormerDefault(ids)) return [...ids, SCRAP_NON_LEGENDARY.id];
  return ids.filter((id) => id !== TWO_BY_CHOICE);
}

/** The list to store for `ids`: `readScrapIds` gives `ids` back. */
export function storedScrapIds(ids: readonly string[]): string[] {
  return isFormerDefault(ids) ? [...ids, TWO_BY_CHOICE] : [...ids];
}

// ── storage ─────────────────────────────────────────────────────────────
function readStored(): StoredPreset[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter(isStoredPreset) : [];
  } catch {
    return [];
  }
}

function isStoredPreset(e: unknown): e is StoredPreset {
  if (!e || typeof e !== "object") return false;
  const s = e as Partial<StoredPreset>;
  // Not `validPresetName`: a set saved under a name that became a built-in's stays.
  return typeof s.id === "string" && typeof s.name === "string" && s.name.trim() === s.name && s.name !== "" && s.name.length <= PRESET_NAME_MAX
    && typeof s.filters === "string" && typeof s.createdAt === "number";
}

/** The codec's state for a stored string, or null when it isn't a JSON object
 *  (the codec would throw, or spread an array / primitive). */
function readFilters(raw: string): FilterState | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return FILTER_CODEC.deserialize(raw);
  } catch {
    return null;
  }
}

/** Whether `loadInventoryFilterPresets` would load this stored entry —
 *  `applyBackup` merges and counts only those. */
export function isReadableInventoryPreset(entry: unknown): boolean {
  return isStoredPreset(entry) && readFilters(entry.filters) !== null;
}

function persist(list: StoredPreset[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Quota — silently skip. Next save retries.
  }
}

/** The user's presets, in save order. A malformed entry is skipped. */
export function loadInventoryFilterPresets(): InventoryFilterPreset[] {
  const out: InventoryFilterPreset[] = [];
  for (const s of readStored()) {
    const filters = readFilters(s.filters);
    if (filters) out.push({ ...s, filters });
  }
  return out;
}

/** Save `filters` (search cleared) under `name`. A name already taken
 *  overwrites that preset in place (same id, same position); an invalid name
 *  saves nothing. Returns the saved preset (null if nothing was saved). */
export function saveInventoryFilterPreset(name: string, filters: FilterState): InventoryFilterPreset | null {
  const n = validPresetName(name);
  if (!n) return null;
  const list = readStored();
  const serialized = FILTER_CODEC.serialize!({ ...filters, query: "" });
  const createdAt = Date.now();
  const existing = list.find((p) => p.name === n);
  const entry: StoredPreset = { id: existing?.id ?? crypto.randomUUID(), name: n, filters: serialized, createdAt };
  persist(existing ? list.map((p) => (p === existing ? entry : p)) : [...list, entry]);
  return { ...entry, filters: FILTER_CODEC.deserialize(serialized) };
}

/** Deleting a Scrap default set drops it from the lists (one that empties goes
 *  back to its built-ins). */
export function deleteInventoryFilterPreset(id: string): void {
  const list = readStored();
  const next = list.filter((p) => p.id !== id);
  if (next.length !== list.length) persist(next);
  for (const category of SCRAP_CATEGORIES) {
    const ids = readScrapDefaultIds(category);
    if (ids?.includes(id)) setScrapDefault(ids.filter((x) => x !== id), category);
  }
}

// ── Scrap default ───────────────────────────────────────────────────────
export const SCRAP_DEFAULT_KEY = "gs.gear.scrap.default";
export const SCRAP_SPECIAL_DEFAULT_KEY = "gs.gear.scrap.specialDefault";
const DEFAULT_KEY: Record<ScrapCategory, string> = { gear: SCRAP_DEFAULT_KEY, special: SCRAP_SPECIAL_DEFAULT_KEY };

/** The ids stored under the key, whatever they point to: an array of
 *  non-empty strings (other entries dropped), or a single string (the
 *  one-set format, saves included) as one id; null when absent or neither.
 *  Through `readScrapIds`. */
function readScrapDefaultIds(category: ScrapCategory): string[] | null {
  try {
    const raw = localStorage.getItem(DEFAULT_KEY[category]);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed === "string") return parsed ? readScrapIds([parsed]) : null;
    if (!Array.isArray(parsed)) return null;
    return readScrapIds(parsed.filter((id): id is string => typeof id === "string" && id !== ""));
  } catch {
    return null;
  }
}

export interface ScrapDefaultPreset {
  id: string;
  name: string;
  title?: string;
  filters: FilterState;
}

function builtinDefault(b: BuiltinScrapSet): ScrapDefaultPreset {
  return { id: b.id, name: b.name, title: b.title, filters: b.filters() };
}

/** The filter sets Gear › Scrap opens a category on, one rule each: the sets the key
 *  names that exist here (a built-in by its id, the user's sets), in
 *  order; ids unknown here (a deleted set, an imported id) are skipped, and
 *  the category's built-ins stand when nothing is left. `filters` carries no
 *  search. */
export function scrapDefaultPresets(category: ScrapCategory = "gear"): ScrapDefaultPreset[] {
  const ids = readScrapDefaultIds(category) ?? [];
  const user = ids.some((id) => !builtinScrapSet(id)) ? loadInventoryFilterPresets() : [];
  const out: ScrapDefaultPreset[] = [];
  for (const id of new Set(ids)) {
    const b = builtinScrapSet(id);
    if (b) {
      if (BUILTINS_OF[category].includes(b)) out.push(builtinDefault(b));
      continue;
    }
    const p = user.find((u) => u.id === id);
    if (p) out.push({ id: p.id, name: p.name, filters: { ...p.filters, query: "" } });
  }
  if (out.length > 0) return out;
  return BUILTINS_OF[category].map(builtinDefault);
}

/** Make `ids` (built-ins' or the user's sets) the Scrap default, in order;
 *  an empty list writes the category's built-ins'. */
export function setScrapDefault(ids: string[], category: ScrapCategory = "gear"): void {
  try {
    localStorage.setItem(DEFAULT_KEY[category], JSON.stringify(ids.length > 0 ? storedScrapIds(ids) : BUILTINS_OF[category].map((b) => b.id)));
  } catch {
    // Quota — silently skip.
  }
}

/** Append a set to the Scrap default (the sets it opens on today, then `id`). */
export function addScrapDefault(id: string, category: ScrapCategory = "gear"): void {
  const ids = scrapDefaultPresets(category).map((p) => p.id);
  if (!ids.includes(id)) setScrapDefault([...ids, id], category);
}

/** Drop a set from the Scrap default (the category's built-ins come back when
 *  its list empties). */
export function removeScrapDefault(id: string, category: ScrapCategory = "gear"): void {
  const ids = scrapDefaultPresets(category).map((p) => p.id);
  if (ids.includes(id)) setScrapDefault(ids.filter((x) => x !== id), category);
}
