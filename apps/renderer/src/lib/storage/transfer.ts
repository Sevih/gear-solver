/**
 * Backup transfer — export / import of everything the user set up in the app
 * as a single JSON file (device migration, sharing, manual backup): every key
 * the registry marks `backup: true` (`lib/storage/keys.ts`), never the
 * captured gear (the capture plugin's files).
 *
 * Bundle v2: `kind`, `version: 2`, `exportedAt`, then one entry per backed-up
 * key, under its key, holding the stored JSON as is. A v1 file (its five
 * blocks: saved builds, filter presets, preset heroes, Inventory filter
 * presets, local presets) still imports: each block is read as its key.
 *
 * Operates at the on-disk JSON level, NOT the in-memory level: the blobs
 * already serialize their `Set` fields to arrays on disk (see
 * filterPresets.ts), so reading/merging/writing the raw values round-trips
 * faithfully without re-running any Set conversion. This keeps the transfer
 * logic independent of each key's in-memory shape: it only knows the shape
 * rules of the registry (`MergeRule`), each written once below.
 */
import { BACKUP_KEYS, type MergeContext, type MergeRule } from "./keys.js";
import { SAVED_BUILDS_KEY } from "./savedBuilds.js";
import { FILTER_PRESETS_KEY } from "./filterPresets.js";
import { PRESET_HEROES_KEY } from "./presetHeroes.js";
import { INVENTORY_FILTER_PRESETS_KEY } from "./inventoryFilterPresets.js";
import { LOCAL_PRESETS_KEY } from "./localPresets.js";
import { pruneImported } from "./dataHash.js";
import { notifyBackupImported } from "./importSignal.js";
import { forgetTypedPresetKeys } from "./presetPriority.js";
import { SETTINGS } from "../settings.js";

export { onBackupImported } from "./importSignal.js";

const BACKUP_KIND = "gear-solver-backup";
const BACKUP_VERSION = 2 as const;

/** A v1 file's blocks and the key each one held. */
const V1_BLOCKS = {
  savedBuilds: SAVED_BUILDS_KEY,
  filterPresets: FILTER_PRESETS_KEY,
  presetHeroes: PRESET_HEROES_KEY,
  inventoryFilterPresets: INVENTORY_FILTER_PRESETS_KEY,
  localPresets: LOCAL_PRESETS_KEY,
} as const;

export interface BackupBundle {
  kind: typeof BACKUP_KIND;
  version: typeof BACKUP_VERSION;
  /** Wall-clock ms of the export — shown in the filename + bundle, never
   *  read back (informational). Caller supplies it (Date.now() lives in the
   *  UI layer, not here). */
  exportedAt: number;
  /** One entry per backed-up key that holds a value, under its key. */
  [key: string]: unknown;
}

/** Entries an import added or changed, per backed-up key (0 = nothing). */
export type ImportResult = Record<string, number>;

type Json = Record<string, unknown>;

const isRecord = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The stored JSON under `key`; undefined when absent or unreadable. */
function readStored(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? undefined : (JSON.parse(raw) as unknown);
  } catch {
    return undefined;
  }
}

/** Snapshot every backed-up key into a self-describing bundle (a key never
 *  written is left out). `exportedAt` is passed in so this stays free of
 *  `Date.now()` (testable / SSR-safe). */
export function buildBackup(exportedAt: number): BackupBundle {
  // The keys this app knows (R-220): a sync with a PC on another version
  // compares and replaces only the keys both know.
  const bundle: BackupBundle = { kind: BACKUP_KIND, version: BACKUP_VERSION, exportedAt, keys: BACKUP_KEYS.map((s) => s.key) };
  for (const { key } of BACKUP_KEYS) {
    const value = readStored(key);
    if (value !== undefined) bundle[key] = value;
  }
  return bundle;
}

/* ─────────────────────────────────────────────────────────────────────────
 * Merge rules — one per shape of data. Each returns the merged value and how
 * many entries it added or changed.
 * ───────────────────────────────────────────────────────────────────────── */

/** `kept`: the groups left out because one of theirs is stored (list rule). */
interface Merged { merged: unknown; count: number; kept?: string[] }

/** `heroUid → entries[]`: an entry whose id is already stored for that hero is
 *  skipped (the stored one wins), one `accept` refuses is neither merged nor
 *  counted, the others are appended. */
function mergeHeroLists(stored: unknown, incoming: Json, accept: (e: unknown) => boolean = () => true): Merged {
  const merged: Json = isRecord(stored) ? { ...stored } : {};
  let count = 0;
  for (const [uid, list] of Object.entries(incoming)) {
    if (!Array.isArray(list)) continue;
    const existing = Array.isArray(merged[uid]) ? (merged[uid] as unknown[]) : [];
    const seen = new Set(existing.map((e) => (isRecord(e) ? e.id : undefined)).filter((id) => typeof id === "string"));
    const fresh = list.filter((e) => isRecord(e) && typeof e.id === "string" && !seen.has(e.id) && accept(e));
    if (fresh.length === 0) continue;
    count += fresh.length;
    merged[uid] = [...existing, ...fresh];
  }
  return { merged, count };
}

/** A list of entries by identifier: an entry already stored (same id, or same
 *  name with `uniqueName`) is skipped (`keep: "stored"`) or replaced in place
 *  (`keep: "imported"`); a new one is appended, unless its `group` is stored. */
function mergeList(stored: unknown, incoming: unknown[], rule: Extract<MergeRule, { shape: "list" }>): Merged {
  const merged = Array.isArray(stored) ? [...stored] : [];
  const idOf = (e: unknown) => (isRecord(e) ? e[rule.id] : undefined);
  const nameOf = (e: unknown) => (isRecord(e) ? e.name : undefined);
  const at = new Map<unknown, number>();
  merged.forEach((e, i) => { if (idOf(e) !== undefined) at.set(idOf(e), i); });
  const names = new Set(rule.uniqueName ? merged.map(nameOf) : []);
  const groups = new Set(merged.flatMap((e) => (rule.accept(e) && rule.group?.(e)) || []));
  const kept = new Set<string>();
  let count = 0;
  for (const e of incoming) {
    if (!rule.accept(e)) continue;
    const i = at.get(idOf(e));
    if (i !== undefined) {
      if (rule.keep === "stored" || same(merged[i], e)) continue;
      merged[i] = e;
      count++;
      continue;
    }
    if (rule.uniqueName && names.has(nameOf(e))) continue;
    const group = rule.group?.(e);
    if (group && groups.has(group)) { kept.add(group); continue; }
    at.set(idOf(e), merged.length);
    names.add(nameOf(e));
    merged.push(e);
    count++;
  }
  return { merged, count, kept: [...kept] };
}

/** A record by identifier: the imported value replaces the stored one of the
 *  same key (unless `keepStored` keeps it), the other keys stay. Ranks are
 *  then renumbered 1..N — a rank is unique — in rank order, an imported key
 *  first on a tie. */
function mergeMap(stored: unknown, incoming: Json, rule: Extract<MergeRule, { shape: "map" }>): Merged {
  const merged: Json = isRecord(stored) ? { ...stored } : {};
  const taken = new Set<string>();
  for (const [k, v] of Object.entries(incoming)) {
    if (!rule.accept(v) || rule.keepStored?.(merged[k]) || same(merged[k], v)) continue;
    merged[k] = v;
    taken.add(k);
  }
  if (!rule.ranks || taken.size === 0) return { merged, count: taken.size };
  const rank = (k: string) => merged[k] as number;
  const order = Object.keys(merged)
    .filter((k) => typeof merged[k] === "number")
    .sort((a, b) => rank(a) - rank(b) || Number(taken.has(b)) - Number(taken.has(a)));
  return { merged: Object.fromEntries(order.map((k, i) => [k, i + 1])), count: taken.size };
}

/** A list of identifiers: union. */
function mergeSet(stored: unknown, incoming: unknown[], accept: (id: unknown) => boolean): Merged {
  const merged = Array.isArray(stored) ? [...stored] : [];
  const seen = new Set(merged);
  let count = 0;
  for (const id of incoming) {
    if (!accept(id) || seen.has(id)) continue;
    seen.add(id);
    merged.push(id);
    count++;
  }
  return { merged, count };
}

/** One value: the imported one, normalized (bounded, relinked), replaces the
 *  stored one. */
function mergeValue(stored: unknown, incoming: unknown, normalize: (v: unknown, ctx: MergeContext) => unknown, ctx: MergeContext): Merged {
  const value = normalize(incoming, ctx);
  if (value === undefined || same(stored, value)) return { merged: stored, count: 0 };
  return { merged: value, count: 1 };
}

function merge(rule: MergeRule, stored: unknown, incoming: unknown, ctx: MergeContext): Merged {
  switch (rule.shape) {
    case "heroLists": return mergeHeroLists(stored, incoming as Json, rule.accept);
    case "list": return mergeList(stored, incoming as unknown[], rule);
    case "map": return mergeMap(stored, incoming as Json, rule);
    case "set": return mergeSet(stored, incoming as unknown[], rule.accept);
    case "value": return mergeValue(stored, incoming, rule.normalize, ctx);
  }
}

/** The JSON container a shape's value comes in (null = any value). */
function containerOf(rule: MergeRule): "object" | "array" | null {
  switch (rule.shape) {
    case "heroLists":
    case "map": return "object";
    case "list":
    case "set": return "array";
    case "value": return null;
  }
}

/* ─────────────────────────────────────────────────────────────────────────
 * Reading a file
 * ───────────────────────────────────────────────────────────────────────── */

/** A v1 bundle (kind + version + the two maps, three optional blocks). Throws
 *  a user-facing Error on mismatch so the UI can alert it. */
function assertV1(b: Json): void {
  if (!isRecord(b.savedBuilds)) throw new Error("Missing savedBuilds.");
  if (!isRecord(b.filterPresets)) throw new Error("Missing filterPresets.");
  if (b.presetHeroes != null && !isRecord(b.presetHeroes)) throw new Error("Malformed presetHeroes.");
  if (b.inventoryFilterPresets != null && !Array.isArray(b.inventoryFilterPresets)) throw new Error("Malformed inventoryFilterPresets.");
  if (b.localPresets != null && !Array.isArray(b.localPresets)) throw new Error("Malformed localPresets.");
}

/** The file's value per storage key — a v1 file's blocks under their keys, a
 *  v2 file's entries as they are. A key the registry doesn't back up is never
 *  read (ignored without error); a backed-up key in the wrong container
 *  (object vs list) throws. */
function bundleValues(value: unknown): Map<string, unknown> {
  if (!isRecord(value)) throw new Error("Not a JSON object.");
  if (value.kind !== BACKUP_KIND) throw new Error("Not a gear-solver backup file (wrong kind).");
  const values = new Map<string, unknown>();
  if (value.version === 1) {
    assertV1(value);
    for (const [block, key] of Object.entries(V1_BLOCKS)) if (value[block] != null) values.set(key, value[block]);
  } else if (value.version === BACKUP_VERSION) {
    for (const { key } of BACKUP_KEYS) if (value[key] !== undefined) values.set(key, value[key]);
  } else {
    throw new Error(`Unsupported backup version (${String(value.version)}).`);
  }
  for (const { key, label, merge: rule } of BACKUP_KEYS) {
    if (!values.has(key)) continue;
    const v = values.get(key);
    const container = containerOf(rule);
    if ((container === "object" && !isRecord(v)) || (container === "array" && !Array.isArray(v))) {
      throw new Error(`Malformed ${label.toLowerCase()} (${key}).`);
    }
  }
  return values;
}

/**
 * Merge a parsed backup file (v1 or v2) into localStorage, key by key, with
 * the key's rule (`keys.ts`). Writes the raw JSON directly (presets stay in
 * their serialized array form, so loadFilterPresets() deserializes them
 * correctly), only for a key the import changed, then notifies the
 * `onBackupImported` listeners. Returns what each key took from the file.
 * `onKept`: the groups of `key` left out, one of theirs being here (the bosses
 * whose World Boss plan stays, R-527).
 */
export function applyBackup(value: unknown, onKept?: (key: string, groups: string[]) => void): ImportResult {
  const values = bundleValues(value);
  const result: ImportResult = {};
  const writes: Array<[string, unknown]> = [];
  // Each key as the import leaves it, for the keys merged after it.
  const after = new Map<string, unknown>();
  const ctx: MergeContext = {
    merged: (key) => (after.has(key) ? after.get(key) : readStored(key)),
    incoming: (key) => values.get(key),
  };
  for (const { key, merge: rule } of BACKUP_KEYS) {
    result[key] = 0;
    if (!values.has(key)) continue;
    const { merged, count, kept } = merge(rule, readStored(key), values.get(key), ctx);
    result[key] = count;
    if (kept?.length) onKept?.(key, kept);
    if (count > 0) {
      writes.push([key, merged]);
      after.set(key, merged);
    }
  }
  // A write failing halfway (quota) still notifies: what was written must be
  // reloaded by the mounted screens, or their next save would drop it.
  try {
    for (const [key, merged] of writes) localStorage.setItem(key, JSON.stringify(merged));
  } finally {
    // The file may come from before the typed preset keys: moved again.
    forgetTypedPresetKeys();
    pruneImported();
    notifyBackupImported();
  }
  return result;
}

/* ─────────────────────────────────────────────────────────────────────────
 * Settings sync between PCs (`lib/sync/settingsSync.ts`)
 * ───────────────────────────────────────────────────────────────────────── */

/** Backed-up keys that stay with their PC in a sync: the worker count follows
 *  the machine's cores. A file import (`applyBackup`) still takes them. */
export const SYNC_LOCAL_KEYS: ReadonlySet<string> = new Set(["gs.solver.workerCount"]);

/** The settings' keys (Settings panes): a bundle holding nothing else holds
 *  nothing the player made. */
const SETTING_KEYS: ReadonlySet<string> = new Set(Object.values(SETTINGS).map((s) => s.key));

/** JSON with every object's keys sorted: two states written in another order
 *  read the same. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (isRecord(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}

/** The backed-up keys `bundle`'s app knew (`keys`, written by `buildBackup`
 *  since the sync; a bundle without it: the keys it holds). */
function knownKeysOf(bundle: Json): Set<string> {
  const backed = new Set(BACKUP_KEYS.map((s) => s.key));
  const listed = Array.isArray(bundle.keys) ? bundle.keys.filter((k): k is string => typeof k === "string") : Object.keys(bundle);
  return new Set(listed.filter((k) => backed.has(k)));
}

/** The keys a sync between `a` and `b` compares and replaces: backed up and
 *  known to both apps (R-220: a PC on an older version never removes a key it
 *  doesn't know from the other), `SYNC_LOCAL_KEYS` aside. */
export function syncKeysOf(a: unknown, b: unknown): ReadonlySet<string> {
  if (!isRecord(a) || !isRecord(b)) return new Set();
  const kb = knownKeysOf(b);
  return new Set([...knownKeysOf(a)].filter((k) => kb.has(k) && !SYNC_LOCAL_KEYS.has(k)));
}

/** `value`'s settings for `keys` as an import into nothing leaves them: each
 *  key read through its rule (entries it refuses left out, R-225), in
 *  registry order; a key absent or emptied: undefined. Throws on a bundle
 *  `applyBackup` would refuse. */
function normalizedValues(value: unknown, keys: ReadonlySet<string>): Map<string, unknown> {
  const values = bundleValues(value);
  const after = new Map<string, unknown>();
  const ctx: MergeContext = {
    merged: (key) => (after.has(key) ? after.get(key) : undefined),
    incoming: (key) => values.get(key),
  };
  for (const { key, merge: rule } of BACKUP_KEYS) {
    if (!keys.has(key)) continue;
    after.set(key, values.has(key) ? merge(rule, undefined, values.get(key), ctx).merged : undefined);
  }
  return after;
}

/** What a sync compares of a bundle: its `keys`, normalized by their rules,
 *  canonical, without the export time. */
export function syncContentOf(bundle: unknown, keys: ReadonlySet<string>): string {
  const out: Json = {};
  for (const [k, v] of normalizedValues(bundle, keys)) if (v !== undefined) out[k] = v;
  return canonical(out);
}

/** Entries of a normalized value, by identity: the list's `id`, the map's
 *  key, the set's value, hero + id for a hero list, one for a plain value. */
function entriesOf(rule: MergeRule, v: unknown): Map<string, unknown> {
  const out = new Map<string, unknown>();
  if (v === undefined) return out;
  switch (rule.shape) {
    case "heroLists":
      for (const [uid, list] of Object.entries(isRecord(v) ? v : {})) {
        for (const e of Array.isArray(list) ? list : []) out.set(`${uid}/${String(isRecord(e) ? e.id : "")}`, e);
      }
      break;
    case "list": for (const e of Array.isArray(v) ? v : []) out.set(String(isRecord(e) ? e[rule.id] : canonical(e)), e); break;
    case "map": for (const [k, e] of Object.entries(isRecord(v) ? v : {})) out.set(k, e); break;
    case "set": for (const e of Array.isArray(v) ? v : []) out.set(canonical(e), e); break;
    case "value": out.set("", v); break;
  }
  return out;
}

/** One kind of settings an import changes: entries it brings, removes,
 *  changes (`label` as the backup list says it). */
export interface SyncChange { label: string; added: number; gone: number; changed: number }

/** What importing `theirs` over `mine` changes, per label, `keys` only;
 *  labels it leaves alone aside. */
export function syncChangesOf(mine: unknown, theirs: unknown, keys: ReadonlySet<string>): SyncChange[] {
  const a = normalizedValues(mine, keys);
  const b = normalizedValues(theirs, keys);
  const byLabel = new Map<string, SyncChange>();
  for (const { key, label, merge: rule } of BACKUP_KEYS) {
    if (!keys.has(key)) continue;
    const here = entriesOf(rule, a.get(key));
    const there = entriesOf(rule, b.get(key));
    const c = byLabel.get(label) ?? { label, added: 0, gone: 0, changed: 0 };
    for (const [id, e] of there) {
      if (!here.has(id)) c.added++;
      else if (canonical(here.get(id)) !== canonical(e)) c.changed++;
    }
    for (const id of here.keys()) if (!there.has(id)) c.gone++;
    byLabel.set(label, c);
  }
  return [...byLabel.values()].filter((c) => c.added + c.gone + c.changed > 0);
}

/** Whether `bundle` holds anything the player made, settings aside: a fresh
 *  install's holds nothing (R-219, never offered over a PC that does). */
export function holdsPlayerData(bundle: unknown, keys: ReadonlySet<string>): boolean {
  for (const { key, merge: rule } of BACKUP_KEYS) {
    if (!keys.has(key) || SETTING_KEYS.has(key)) continue;
    if (entriesOf(rule, normalizedValues(bundle, new Set([key])).get(key)).size > 0) return true;
  }
  return false;
}

/**
 * Make this PC's settings those of `value`, another PC's bundle, for `keys`
 * (`syncKeysOf`): each takes the file's value read through its rule as an
 * import into nothing (entries a rule refuses left out), and one the file
 * doesn't hold is removed — what was changed or deleted there is here. Keys
 * outside `keys` stay. Throws on a file `applyBackup` would refuse, before
 * any write; then notifies the `onBackupImported` listeners. Returns, per
 * key, 1 when it changed.
 */
export function replaceFromBackup(value: unknown, keys: ReadonlySet<string>): ImportResult {
  const next = normalizedValues(value, keys);
  const result: ImportResult = {};
  const writes: Array<[string, unknown]> = [];
  for (const [key, v] of next) {
    result[key] = same(readStored(key), v) ? 0 : 1;
    if (result[key]) writes.push([key, v]);
  }
  try {
    for (const [key, v] of writes) {
      if (v === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(v));
    }
  } finally {
    // The file may come from before the typed preset keys: moved again.
    forgetTypedPresetKeys();
    pruneImported();
    notifyBackupImported();
  }
  return result;
}
