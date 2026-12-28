/**
 * Auto-import: load distilled game data (/gamedata/*) and the latest captured
 * account (/captured/*), both served live by the Vite dev middleware from the
 * repo dirs (data/derived and .cache/capture-out). Re-run capture + refresh to
 * pick up a new snapshot.
 */
import {
  accountStock,
  parseInventory,
  resolveCodexLevel,
  withDailyGift,
  withPersonalGift,
  type AccountStock,
  type RawPersonalGift,
  type RawUserAsset,
  type GameData,
  type Inventory,
  type RawUserItem,
  type RawUserCharacter,
  type UserGeasLevels,
} from "@gear-solver/core";

/** Shape of the captured `/gift/info` payload — account-wide list of unlocked
 *  Geas nodes with their per-node level, and the per-hero Personal Gift
 *  levels. `GiftID` matches `NodeID` in `CharacterAwakeningNodeTemplet`. */
interface RawUserGift {
  GiftList?: Array<{ GiftID: number; Level: number }>;
  PersonalGiftList?: RawPersonalGift[];
}

/** Shape of the captured `/archive/info` payload — codex (Hero Archive) state.
 *  We currently only consume `ArchiveCharacterRewardInfo` to derive the global
 *  codex stat level via `ArchiveBonusTemplet.CompleteCount` thresholds. */
interface RawUserArchive {
  ArchiveCharacterRewardInfo?: Array<{ CharacterID: number; RewardList: number[] }>;
}

async function getJSON<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

/** Reads of a captured file before giving up on it, and the pause between them. */
const CAPTURED_TRIES = 3;
const CAPTURED_PAUSE_MS = 300;

/** A captured snapshot: null = absent (the server answers `null`),
 *  "unreadable" = it is there, but no try could read it (held by an antivirus
 *  or Syncthing, being replaced). */
async function getCaptured<T>(name: string): Promise<T | null | "unreadable"> {
  for (let i = 0; i < CAPTURED_TRIES; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, CAPTURED_PAUSE_MS));
    try {
      const r = await fetch(`/captured/${name}.json`);
      if (r.status === 404) return null;
      if (r.ok) return (await r.json()) as T | null;
    } catch { /* try again */ }
  }
  return "unreadable";
}

const readable = <T>(v: T | null | "unreadable"): T | null => (v === "unreadable" ? null : v);

/** Stamp written by outerpedia's solver generator into `data/derived/version.json`. `hash`
 *  is a content hash of every derived file (stable iff the data is unchanged);
 *  `builtAt` is an ISO timestamp of the LAST derived-data change (the write is
 *  idempotent — a no-op rebuild keeps the prior stamp, so this is the data
 *  vintage, not wall-clock build time); `resVersion` is the game version of the
 *  loaded tables (absent from a cache synced before outerpedia added it). All
 *  surfaced read-only in Settings › Data & updates so the user can tell which game-data
 *  snapshot is loaded. */
export interface DataVersion {
  hash: string;
  builtAt: string;
  resVersion?: string;
}

/** Fetch the derived-data version stamp. Null when absent (data built before
 *  the stamp existed, or no build yet) or malformed — callers degrade to "—". */
export async function loadDataVersion(): Promise<DataVersion | null> {
  const v = await getJSON<Partial<DataVersion>>("/gamedata/version.json");
  if (!v || typeof v.hash !== "string" || typeof v.builtAt !== "string") return null;
  return typeof v.resVersion === "string"
    ? { hash: v.hash, builtAt: v.builtAt, resVersion: v.resVersion }
    : { hash: v.hash, builtAt: v.builtAt };
}

export async function loadGameData(): Promise<GameData | null> {
  const [options, equipment, sets, equipmentPassives, multiTierPassives, gems, singularityOptions, eePassives, characters, enhance, buffs, expCharacter, charLevelMax, codexCurve, archiveBonus, trustCharacter, subTicks, progression, items, chaosEquipment, chaosModuleOptions, personalGift, teamBosses, heroGrowth, chests, bossTargets, damageNodes, gearEffects, chaosRift] = await Promise.all([
    getJSON<GameData["options"]>("/gamedata/options.json"),
    getJSON<GameData["equipment"]>("/gamedata/equipment.json"),
    getJSON<GameData["sets"]>("/gamedata/sets.json"),
    getJSON<GameData["equipmentPassives"]>("/gamedata/equipment-passives.json"),
    getJSON<GameData["multiTierPassives"]>("/gamedata/multi-tier-passives.json"),
    getJSON<GameData["gems"]>("/gamedata/gems.json"),
    getJSON<GameData["singularityOptions"]>("/gamedata/singularity-options.json"),
    getJSON<GameData["eePassives"]>("/gamedata/ee-passives.json"),
    getJSON<GameData["characters"]>("/gamedata/characters.json"),
    getJSON<GameData["enhance"]>("/gamedata/enhance.json"),
    getJSON<GameData["buffs"]>("/gamedata/buffs.json"),
    getJSON<GameData["expCharacter"]>("/gamedata/exp-character.json"),
    getJSON<GameData["charLevelMax"]>("/gamedata/char-level-max.json"),
    getJSON<GameData["codexCurve"]>("/gamedata/codex-curve.json"),
    getJSON<GameData["archiveBonus"]>("/gamedata/archive-bonus.json"),
    getJSON<GameData["trustCharacter"]>("/gamedata/trust-character.json"),
    getJSON<GameData["subTicks"]>("/gamedata/sub-ticks.json"),
    getJSON<NonNullable<GameData["progression"]>>("/gamedata/progression.json"),
    getJSON<GameData["items"]>("/gamedata/items.json"),
    getJSON<NonNullable<GameData["chaosEquipment"]>>("/gamedata/chaos-equipment.json"),
    getJSON<NonNullable<GameData["chaosModuleOptions"]>>("/gamedata/chaos-module-options.json"),
    getJSON<NonNullable<GameData["personalGift"]>>("/gamedata/personal-gift.json"),
    getJSON<NonNullable<GameData["teamBosses"]>>("/gamedata/team-bosses.json"),
    getJSON<NonNullable<GameData["heroGrowth"]>>("/gamedata/hero-growth.json"),
    getJSON<NonNullable<GameData["chests"]>>("/gamedata/chests.json"),
    getJSON<NonNullable<GameData["bossTargets"]>>("/gamedata/boss-targets.json"),
    getJSON<NonNullable<GameData["damageNodes"]>>("/gamedata/damage-nodes.json"),
    getJSON<NonNullable<GameData["gearEffects"]>>("/gamedata/gear-effects.json"),
    getJSON<NonNullable<GameData["chaosRift"]>>("/gamedata/chaos-rift.json"),
  ]);
  if (!options || !equipment || !sets || !equipmentPassives || !multiTierPassives || !gems || !singularityOptions || !eePassives || !characters || !enhance || !buffs || !expCharacter || !charLevelMax || !codexCurve || !archiveBonus || !trustCharacter) return null;
  // subTicks is optional — only powers the flat-vs-% info panel; default to {}
  // so a stale cache built before the table existed doesn't fail the load.
  // progression is optional too: a cache synced before it existed (the launch
  // sync fetches it on its next pass) falls back to DEFAULT_RULES (rules.ts).
  // items is optional as well — not published yet by outerpedia, and the sync
  // skips it until it is (a 404 here): {} names nothing.
  // The two Chaos tables are optional too: without them, the Chaos reactors
  // and modules stay out of the inventory, as before they existed.
  // personal-gift too: without it, no Personal Gift is counted.
  // team-bosses too: without it, the Teams tab shows no game mode.
  // chaos-rift too: without it, Chaos Rift has no plan.
  // hero-growth and chests too: without them, Heroes › Progress shows no cost,
  // or counts no chest.
  // boss-targets too: without it, the Optimizer has no Target; without
  // damage-nodes, the Target leaves out the Geas and Personal Gift damage;
  // without gear-effects, the weapons' and accessories' unique effects.
  return {
    options, equipment, sets, equipmentPassives, multiTierPassives, gems, singularityOptions, eePassives, characters, enhance, buffs, expCharacter, charLevelMax, codexCurve, archiveBonus, trustCharacter, subTicks: subTicks ?? {}, items: items ?? {},
    ...(progression ? { progression } : {}),
    ...(chaosEquipment ? { chaosEquipment } : {}),
    ...(chaosModuleOptions ? { chaosModuleOptions } : {}),
    ...(personalGift ? { personalGift } : {}),
    ...(teamBosses && Array.isArray(teamBosses.modes) ? { teamBosses } : {}),
    ...(heroGrowth ? { heroGrowth } : {}),
    ...(chests ? { chests } : {}),
    ...(bossTargets?.modes ? { bossTargets } : {}),
    ...(damageNodes?.geas && damageNodes.personalGift ? { damageNodes } : {}),
    ...(gearEffects && typeof gearEffects === "object" && !Array.isArray(gearEffects) ? { gearEffects } : {}),
    ...(chaosRift?.draws && chaosRift.bosses && chaosRift.effects && chaosRift.tiers && chaosRift.entries ? { chaosRift } : {}),
  };
}

/** Name of a non-gear item (`game.items`), null when unknown — no table yet,
 *  an id newer than the synced data, or an item the game leaves unnamed. */
export function itemNameOf(game: Pick<GameData, "items"> | null | undefined, id: string | number): string | null {
  return game?.items[String(id)]?.name || null;
}

/** `itemNameOf`, or `item <id>` when the name is unknown. */
export function itemLabel(game: Pick<GameData, "items"> | null | undefined, id: string | number): string {
  return itemNameOf(game, id) ?? `item ${id}`;
}

export interface LoadResult {
  game: GameData | null;
  inventory: Inventory | null;
  /** Account-wide Geas node levels — null when `/captured/user_gift.json` is
   *  absent (composer then falls back to per-node max). */
  userGeasLevels: UserGeasLevels | null;
  /** Resolved codex level 0..11 from the captured `/archive/info` reward
   *  count. Null when capture or archive curve is missing (composer falls
   *  back to its own default, currently max). */
  userCodexLevel: number | null;
  /** Item stacks and gold, null without an inventory. The gold follows the
   *  game live with plugin 0.6.0+ (`user_asset.json` folded and watched). */
  stock: AccountStock | null;
  /** "unreadable": the inventory or the heroes are on disk but couldn't be
   *  read — nothing to show in their place, the caller keeps what it has. */
  source: "auto" | "none" | "unreadable";
}

/** Game data already loaded, with the `version.json` hash it was read under. */
export interface KeptGameData {
  hash: string;
  game: GameData;
}

/** What to say of the pieces the game data doesn't know yet; "" without any. */
export function unknownGearNotice(inventory: Inventory): string {
  const n = inventory.unknownGear ?? 0;
  if (n === 0) return "";
  return `${n} piece${n === 1 ? " is" : "s are"} too new for the game data and ${n === 1 ? "isn't" : "aren't"} shown. Sync the game data in Settings; if ${n === 1 ? "it stays" : "they stay"} missing, the data isn't published yet.`;
}

/** Said once, when the account first comes in by itself: the app was open
 *  with nothing captured. */
export function firstCaptureNotice(inventory: Inventory): string {
  const count = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
  return `Your account is in: ${count(inventory.characters.length, "hero", "heroes")}, ${count(inventory.gear.length, "piece", "pieces")} of gear. From now on the app follows the game by itself.`;
}

/** The kept game data when the tables on disk still carry its hash (same
 *  content: nothing to fetch, and the same reference keeps every memo on
 *  `game`); undefined = load them. No stamp on disk = no proof: load. */
export function keptGameData(version: DataVersion | null, kept: KeptGameData | null): GameData | undefined {
  return version && kept && kept.hash === version.hash ? kept.game : undefined;
}

/** Try to auto-load everything. Returns nulls if the captured files aren't
 *  present. `keptGame` (see `keptGameData`) skips the `/gamedata/*` tables:
 *  only the captured account is read again. */
export async function autoImport(keptGame?: GameData): Promise<LoadResult> {
  const [game, userItem, userChar, userGift, userArchive, userAsset, userInfo] = await Promise.all([
    keptGame ?? loadGameData(),
    getCaptured<RawUserItem>("user_item"),
    getCaptured<RawUserCharacter>("user_character"),
    getCaptured<RawUserGift>("user_gift").then(readable),
    getCaptured<RawUserArchive>("user_archive").then(readable),
    getCaptured<RawUserAsset>("user_asset").then(readable),
    getCaptured<{ UserInfo?: { ServerLocalTime?: string } }>("user_info").then(readable),
  ]);
  const userGeasLevels = toUserGeasLevels(userGift);
  const userCodexLevel = toUserCodexLevel(userArchive, game);
  // Readable JSON without its list of items is no more an inventory.
  if (userItem === "unreadable" || userChar === "unreadable" || (userItem && !Array.isArray(userItem.ItemList))) {
    return { game, inventory: null, userGeasLevels, userCodexLevel, stock: null, source: "unreadable" };
  }
  if (!userItem) return { game, inventory: null, userGeasLevels, userCodexLevel, stock: null, source: "none" };
  return {
    game,
    inventory: withDailyGift(
      withPersonalGift(parseInventory(userItem, userChar ?? undefined, game ?? undefined), userGift?.PersonalGiftList),
      userChar?.DailyGiftCharUIDList, userInfo?.UserInfo?.ServerLocalTime,
    ),
    userGeasLevels,
    userCodexLevel,
    stock: accountStock(userItem, userAsset, game ?? undefined),
    source: "auto",
  };
}

function toUserGeasLevels(raw: RawUserGift | null): UserGeasLevels | null {
  if (!raw?.GiftList) return null;
  const out: UserGeasLevels = {};
  for (const g of raw.GiftList) out[String(g.GiftID)] = g.Level;
  return out;
}

/** Sum every reward milestone the user has unlocked across all characters,
 *  then look up the matching codex level via `ArchiveBonusTemplet`. The
 *  in-game codex tab shows one global level driven by this exact count. */
function toUserCodexLevel(raw: RawUserArchive | null, game: GameData | null): number | null {
  if (!raw?.ArchiveCharacterRewardInfo || !game?.archiveBonus) return null;
  let total = 0;
  for (const c of raw.ArchiveCharacterRewardInfo) {
    for (const v of c.RewardList) total += v;
  }
  return resolveCodexLevel(game.archiveBonus, total);
}

/** Manual fallback: parse user-provided files with the (already loaded) game data. */
export function parseFiles(
  game: GameData | null,
  userItem: RawUserItem,
  userChar?: RawUserCharacter,
): Inventory {
  return parseInventory(userItem, userChar, game ?? undefined);
}

/** Keep a manual import as the capture, so it is still there at the next
 *  launch. Null once written, else why not (it stays in memory only). */
export async function keepManualImport(userItem: RawUserItem, userChar?: RawUserCharacter): Promise<string | null> {
  try {
    const r = await fetch("/api/capture/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userItem, userChar }),
    });
    if (r.ok) return null;
    const { error } = (await r.json().catch(() => ({}))) as { error?: string };
    return error ?? `the server answered ${r.status}`;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/** A user-picked file — the slice of `File` the manual import reads. */
export interface PickedFile {
  name: string;
  text(): Promise<string>;
}

export interface ManualFiles {
  userItem: RawUserItem | null;
  userChar: RawUserCharacter | undefined;
  /** First unreadable / non-JSON file, as a user-facing message. Null = all read. */
  error: string | null;
}

/** Manual fallback: sort the picked captures into user_item (`ItemList`) and
 *  user_character (`CharList`). Never throws — a broken file (not JSON, or
 *  whose list is not an array) comes back as `error` so the caller can say so
 *  instead of leaking a rejected promise. */
export async function readManualFiles(files: Iterable<PickedFile>): Promise<ManualFiles> {
  let userItem: RawUserItem | null = null;
  let userChar: RawUserCharacter | undefined;
  for (const f of files) {
    let j: unknown;
    try {
      j = JSON.parse(await f.text());
    } catch (err) {
      return { userItem: null, userChar: undefined, error: `${f.name}: ${err instanceof Error ? err.message : String(err)}` };
    }
    if (!j || typeof j !== "object") continue;
    if ("ItemList" in j) {
      if (!Array.isArray(j.ItemList)) return { userItem: null, userChar: undefined, error: `${f.name}: ItemList is not a list` };
      userItem = j as RawUserItem;
    } else if ("CharList" in j) {
      if (!Array.isArray(j.CharList)) return { userItem: null, userChar: undefined, error: `${f.name}: CharList is not a list` };
      userChar = j as RawUserCharacter;
    }
  }
  return { userItem, userChar, error: null };
}
