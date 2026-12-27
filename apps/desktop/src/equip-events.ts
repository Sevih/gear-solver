/**
 * In-game gear changes → captured snapshot. The game only sends `/user/item`
 * (the full inventory) at the lobby; a piece moved in the hero screen comes
 * back as an `item/equip` or `item/equipAll` response instead (a team
 * restored from Lineup Record as `singularity/loadDeck`, `worldBoss/loadDeck`,
 * `guild/raid/loadDeck` or `irregular/chase/loadDeck`: one equipAll per hero
 * in `ItemEquipAllList`), a gem
 * socketed / removed / rerolled or a substat change (reforge, Transistone) as
 * `item/gemInsert`, `item/gemRemove`, `item/gemChangeOption` or
 * `item/subOptionChange`, and an upgrade as `item/enchant`, `item/enchantReset`,
 * `item/breakLimit`, `item/smelting`, `item/smeltingReset`, `item/merge`,
 * `item/craft`, a custom gear piece crafted as `item/customCraft` (the piece
 * in `ItemData`, its `Quantity` forced to 1 as the client does). A piece obtained comes back with the gesture that gave it: a
 * stage drop as `dungeon/complete`, a sweep as `dungeon/useSweepTicket`, a gear
 * recruit as `recruit/equip/recruit`, a mail as `mail/getItem`, an event boss
 * as `event/boss/reward`, a Monad Gate route as `monadGate/route/complete`, a
 * purchase as `shop/buy` (the pieces in `RewardList[].ItemList`, or `GetItem`
 * for the shop). The Steam plugin appends those to
 * `equip-events.ndjson` (one line per response, `{ seq, at, path, res }`) and
 * truncates the file whenever a fresh `/user/item` lands. A sale
 * (`item/sell`), a dissolve (`item/dissolve`), a lock toggle (`item/lock`) or
 * a gem merge (`item/gemMerge`)
 * comes with the client's own REQUEST instead (`{ seq, at, path, req, res }`):
 * the response says nothing about the pieces (`CWebRES_ItemSell` only carries
 * the new gold, `CWebRES_ItemDissolve` the materials received, and the client
 * removes the pieces from `CWebREQ_ItemSell.ItemList` /
 * `CWebREQ_ItemDissolve.ItemList`; `CWebRES_ItemLock` reads `ItemUID` /
 * `IsLock` off `CWebREQ_ItemLock`; `CWebRES_ItemGemMerge` takes the merged
 * gems off `CWebREQ_ItemGemMerge.ItemUIDList` — 1 per uid listed when
 * `IsSingle`, the whole stack otherwise — then creates `UseItemList` and the
 * `RT_NORMAL` reward's `ItemList`). This module folds the
 * journal into `user_item.json` so the renderer's follower re-imports on the
 * mtime change, as after a lobby.
 *
 * No game data needed: the equip responses say which piece leaves and which
 * one joins (CWebRES_ItemEquip / CWebRES_ItemEquipAll in the game client) and
 * only rewrite `RawItem.CharUID`; the others carry items in two shapes (see
 * `ITEM_FIELDS`). A whole updated item (`WSItemData`, the same fields as
 * `RawItem`) replaces the entry of the same uid — or joins the end of
 * `ItemList` when absent (the gem item `gemRemove` puts back, the pieces
 * `breakLimit` / `craft` create, the pieces a gain brings). A "simple" one (uid + `Quantity`: a material
 * stack consumed or given back) only sets that entry's `Quantity`, and 0
 * removes the entry, as `CItemInventory.UpdateItem` does in the client (a piece
 * eaten as fodder no longer exists) — and, like `CItemInventory.RemoveItem`
 * (`DeletePresetEquipUID`), zeroes its uid in the `ItemUIDList` of every
 * preset that held it, so the preset no longer counts it. Each uid sold or
 * dissolved is folded the same way, as a simple entry at quantity 0; a lock sets the
 * entry's `IsLock` to 1 or 0. Each event sets absolute state, so
 * replaying the whole journal onto a snapshot that already holds part of it
 * lands on the same state: the follower replays it all whenever something
 * changed instead of tracking a partial offset. The one relative step, a
 * single gem merge's −1 per uid, is followed by `UseItemList`, the used
 * stacks' new state, which makes the result absolute again.
 *
 * Not modelled: the gem stack `gemInsert` consumes. The client decrements it
 * from its own request (`ItemUIDGem`), the response doesn't say — so the gem
 * pool may count one gem too many until the next lobby. Nor the materials a
 * dissolve gives (`CWebRES_ItemDissolve.RewardList`, `ItemUID` 0): the count
 * received, not the stack's new one, so a replay would add it again. A dissolve line without `req` (journal of a 0.5.0 plugin,
 * whose response has no piece to read) is skipped: that piece waits for the
 * lobby.
 *
 * Electron-free (Vite's dev middleware loads it through api-handler.ts).
 */
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { writeAtomic } from "./atomic-write.js";
import { dlog, dwarn } from "./log.js";

export const EQUIP_JOURNAL = "equip-events.ndjson";
/** Where the follower remembers what it already folded, so an app restart
 *  doesn't rewrite the snapshot for nothing. */
export const EQUIP_JOURNAL_STATE = ".equip-events.applied";

/** Unequipped sentinel — same wire convention as core's equip.ts. */
const UNEQUIPPED = "0";

export interface EquipEvent {
  seq: number;
  at?: string;
  path: string;
  res: unknown;
  /** The client's request, for the paths whose response doesn't say what
   *  changed (`/item/sell`, `/item/dissolve`: `{ ItemList: string[] }`, `/item/lock`:
   *  `{ ItemUID: string, IsLock: boolean }`, `/item/gemMerge`:
   *  `{ ItemUIDList: string[], IsSingle: boolean }`). */
  req?: unknown;
}

/** One `ItemList` entry as the fold sees it: the uids it keys on, every other
 *  field carried over. */
type FoldableItem = { ItemUID: string; CharUID: string } & Record<string, unknown>;

/** The slice of `RawUserItem` the fold touches; other keys are carried over. */
interface FoldableUserItem {
  ItemList: FoldableItem[];
  /** `RawPreset[]` — only `ItemUIDList` is read, as loosely as the uids. */
  PresetList?: unknown;
  PresetOrderList?: unknown;
}

interface ItemFields {
  upsert: readonly string[];
  simple: readonly string[];
  /** Also upsert the `ItemList` of the response's `RewardList` entries
   *  (`WSRewardData`), after the top-level upserts, in the list's order:
   *  `"total"` = only the entries whose `RewardType` is `RT_TOTAL` (the one the
   *  client hands to `CreateItems`; the others repeat it per source), `"all"` =
   *  every entry, `"normal"` = the first entry whose `RewardType` is
   *  `RT_NORMAL` (`CWebRES_ItemGemMerge`: `RewardList.Find(…RT_NORMAL)` handed
   *  to `CPlayer.SetRewardList`, which `CreateItems` its `ItemList`), `"first"` =
   *  `RewardList[0]` whatever its type (`CWebRES_ItemPrismMerge`,
   *  `CWebRES_ItemPrismChangeOption`). An entry
   *  that isn't an object or has no `ItemList` array is ignored. */
  reward?: "total" | "all" | "normal" | "first";
  /** A gain (drop, sweep, recruit, mail, shop…): a response without any piece
   *  is a normal outcome (gold only, a hero bought), and an entry at uid 0 is
   *  no piece (the client tests `ItemUID > 0`) — neither counts as skipped. */
  gain?: true;
  /** The client overwrites each upsert's `Quantity` with this before
   *  `CreateItem` (`CWebRES_ItemCustomCraft`: `ItemData.Quantity = 1`). */
  quantity?: number;
}

/** Responses that carry items, by path, and in which fields (one entry or a
 *  list of them). `upsert`: whole updated items (`WSItemData`) — the piece and
 *  the gem item of the gem responses, the improved piece, the pieces created.
 *  `simple`: only the uid and the stack's new `Quantity` count — the
 *  `WSItemSimpleData` / `WSItemNormalData` lists, and the `WSItemData` the
 *  client hands to `CItemInventory.UpdateItem`, which reads nothing else (the
 *  reset item, the merge source, the craft materials). After the CWebRES_Item*
 *  classes and their `OnApply`; no response puts one uid in both. */
const ITEM_FIELDS: ReadonlyMap<string, ItemFields> = new Map<string, ItemFields>([
  ["/item/gemInsert", { upsert: ["Item"], simple: [] }],
  ["/item/gemRemove", { upsert: ["Item", "ItemGem"], simple: [] }],
  ["/item/gemChangeOption", { upsert: ["Item", "ItemGem"], simple: [] }],
  ["/item/subOptionChange", { upsert: ["ItemData"], simple: [] }],
  ["/item/enchant", { upsert: ["Item"], simple: ["ItemList"] }],
  ["/item/enchantReset", { upsert: ["ResetItemData"], simple: ["UseItemData", "GetItemList"] }],
  ["/item/breakLimit", { upsert: ["Item", "ItemList"], simple: [] }],
  ["/item/smelting", { upsert: ["Item"], simple: ["srcItem"] }],
  ["/item/smeltingReset", { upsert: ["Item"], simple: ["srcItem"] }],
  ["/item/merge", { upsert: ["getItem"], simple: ["useItem"] }],
  ["/item/craft", { upsert: ["CraftItemList"], simple: ["AdditionItem", "MaterialItemList"] }],
  // CWebRES_ItemCustomCraft: ItemData.Quantity = 1, then CreateItem(ItemData);
  // the rest of its OnApply is the Custom Craft state and the gold.
  ["/item/customCraft", { upsert: ["ItemData"], simple: [], quantity: 1 }],
  // CWebRES_ItemGemMerge, after its request (see foldGemMerge): CreateItems on
  // UseItemList, then SetRewardList on the RT_NORMAL reward.
  ["/item/gemMerge", { upsert: ["UseItemList"], simple: [], reward: "normal" }],
  // Gains: CItemInventory.CreateItems on the RT_TOTAL reward (or on every
  // reward), the consumed ticket / recruit item through UpdateItem.
  ["/dungeon/complete", { upsert: [], simple: [], reward: "total", gain: true }],
  ["/dungeon/useSweepTicket", { upsert: [], simple: ["ItemData"], reward: "total", gain: true }],
  ["/recruit/equip/recruit", { upsert: [], simple: ["UseItemList"], reward: "total", gain: true }],
  ["/mail/getItem", { upsert: [], simple: [], reward: "total", gain: true }],
  ["/event/boss/reward", { upsert: [], simple: [], reward: "all", gain: true }],
  ["/monadGate/route/complete", { upsert: [], simple: [], reward: "all", gain: true }],
  // CWebRES_ShopBuy: GetItem created or updated, UseItem updated, each only
  // when its ItemUID > 0 (a hero, a skin or an asset bought has none).
  ["/shop/buy", { upsert: ["GetItem"], simple: ["UseItem"], gain: true }],
  // Plugin 0.6.0. CWebRES_SpecialEnchant: Item.Initialize, the consumed
  // stacks through UpdateSimpleData. Singularity enchant / step-up: the piece
  // in TargetItemData, the stacks through UpdateItems / UpdateItem; an option
  // roll only spends stacks until its confirm brings the piece (ItemData),
  // as the Chaos option change does (UpdateEquipItem).
  ["/item/enchantSpecial", { upsert: ["Item"], simple: ["ItemList"] }],
  ["/item/singularity/enchant", { upsert: ["TargetItemData"], simple: ["ItemList"] }],
  ["/item/singularity/stepUp", { upsert: ["TargetItemData"], simple: ["ItemList"] }],
  ["/item/singularity/optionChange", { upsert: [], simple: ["ItemList"] }],
  ["/item/singularity/optionConfirm", { upsert: ["ItemData"], simple: [] }],
  ["/item/chaosItemOptionChange", { upsert: ["ItemData"], simple: [] }],
  // Prisms: socketed (UpdateEquipItem on Item; ItemGemList carries the new
  // count of the prism stacks the client takes off by request), merged
  // (the used ones' new counts, then CreateItems on RewardList[0]), changed
  // (CreateItem on Item, or RemoveItem of the request's uid when the response
  // has none: see foldEquipEvents).
  ["/item/prismInsert", { upsert: ["Item"], simple: ["ItemGemList"] }],
  ["/item/prismMerge", { upsert: [], simple: ["UseItemList"], reward: "first", gain: true }],
  ["/item/prismChangeOption", { upsert: ["Item"], simple: [], reward: "first", gain: true }],
  // A box opened (UpdateSimpleData on the box, the RT_NORMAL reward created),
  // consumables sold.
  ["/item/useBox", { upsert: [], simple: ["Item"], reward: "normal", gain: true }],
  ["/item/sell/consumable", { upsert: [], simple: ["ItemList"] }],
  // Hero gestures (their hero: account-events.ts): the materials spent
  // (UpdateItems), what a transcendence or an affinity level gives (RT_TOTAL).
  ["/character/levelup", { upsert: [], simple: ["ItemList"] }],
  ["/character/levelExtend", { upsert: [], simple: ["ItemList"] }],
  ["/character/skillEnchant", { upsert: [], simple: ["ItemList"] }],
  ["/character/trustEnchant", { upsert: [], simple: ["ItemList"], reward: "total", gain: true }],
  ["/character/transcendent", { upsert: [], simple: [], reward: "total", gain: true }],
  // The geas / Personal Gift tokens spent (its level: account-events.ts),
  // what a geas reset gives back (CWebRES_GiftRestore: SetRewardList RT_TOTAL).
  ["/gift/enchant", { upsert: [], simple: ["UseItemList"] }],
  ["/gift/restore", { upsert: [], simple: [], reward: "total", gain: true }],
  // CWebRES_AttendanceReward: the one handler that applies RT_NORMAL alone.
  ["/attendance/reward", { upsert: [], simple: [], reward: "normal", gain: true }],
  // Plugin 0.8.0: its rewards are in GradeRewardList and ClearRewardList.
  ["/worldBoss/complete", { upsert: [], simple: [], reward: "total", gain: true }],
]);

/** Gestures whose pieces leave by the request's `ItemList` uids (the
 *  client's `RemoveItem` on each), the response naming none of them. */
const REMOVED_BY_REQUEST: ReadonlySet<string> = new Set(["/item/sell", "/item/dissolve"]);

/** Any other response with a `RewardList` (plugin 0.7.0 journals them all, since
 *  0.10.4 with the fields read here and in account-events.ts only: `JournalFields.cs`;
 *  missions, passes, Pursuit Operation, the end of a Chaos Rift…). The client's
 *  handlers hand its RT_TOTAL entry to `CPlayer.SetRewardList`; the ones that
 *  spend stacks (`item/craftConsume`, `item/craftRecycle`, `recruit/recruit`,
 *  `character/fusion`) name them in one of the `simple` lists. */
const ANY_REWARD: ItemFields = { upsert: [], simple: ["MaterialItemList", "UseItemList", "UpdateItemList"], reward: "total", gain: true };

/** The fields to read in an event, undefined when it carries no item (a sale
 *  or a dissolve: its request says it all). */
function fieldsOf(e: EquipEvent): ItemFields | undefined {
  if (REMOVED_BY_REQUEST.has(e.path)) return undefined;
  return ITEM_FIELDS.get(e.path) ?? ((e.res as { RewardList?: unknown } | null)?.RewardList != null ? ANY_REWARD : undefined);
}

/** A game uid (`long`) as the snapshot spells it. The server sends them as
 *  JSON strings (`"6124885095"`); a number is accepted only while exact
 *  (≤ 2^53), anything else is unusable. "0" stays "0" (= none). */
function uid(v: unknown): string | null {
  if (typeof v === "string") return /^\d+$/.test(v) ? v.replace(/^0+(?=\d)/, "") : null;
  if (typeof v === "number") return Number.isSafeInteger(v) && v >= 0 ? String(v) : null;
  return null;
}

/** Parse the journal text: complete lines only (the plugin may be mid-append
 *  on the last one), malformed lines dropped, file order kept. */
export function parseEquipJournal(text: string): EquipEvent[] {
  const end = text.lastIndexOf("\n");
  if (end < 0) return [];
  const out: EquipEvent[] = [];
  for (const line of text.slice(0, end).split("\n")) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line) as Partial<EquipEvent> | null;
      if (e && typeof e.seq === "number" && typeof e.path === "string") out.push(e as EquipEvent);
    } catch { /* torn or foreign line */ }
  }
  return out;
}

/** The owner changes one event asks for, in the game's own order. */
function movesOf(e: EquipEvent): Array<[item: unknown, owner: unknown]> {
  const r = e.res as Record<string, unknown> | null;
  if (!r || typeof r !== "object") return [];
  const char = r.CharUID;
  if (e.path === "/item/equip") {
    // ToEquipUID 0 = take ToInvenUID off; ToInvenUID 0 = plain equip; both =
    // slot swap. A piece taken from another hero (UnEquipCharUID) is
    // ToEquipUID itself, so its new owner covers it.
    return [[r.ToInvenUID, UNEQUIPPED], [r.ToEquipUID, char]];
  }
  if (e.path === "/item/equipAll") return equipAllMoves(r, char);
  if (Array.isArray(r.ItemEquipAllList)) {
    // A restored team (the four `loadDeck`): one equipAll per hero, each with
    // its own CharUID, in the list's order. The client skips a null entry and
    // CharUID 0 (CUISingularityDeckRecordPopup and its three siblings).
    return (r.ItemEquipAllList as unknown[]).flatMap((v) => {
      const entry = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
      const owner = uid(entry?.CharUID);
      return entry && owner !== null && owner !== UNEQUIPPED ? equipAllMoves(entry, entry.CharUID) : [];
    });
  }
  return [];
}

/** One `WSItemEquipAllData` (an `item/equipAll` response, or one entry of a
 *  `loadDeck`'s `ItemEquipAllList`) onto hero `char`, in
 *  CItemInventory.UpdateEquipItems' order: UnEquipList first, then ToInvenList
 *  off the hero, then ToEquipList onto it. */
function equipAllMoves(r: Record<string, unknown>, char: unknown): Array<[item: unknown, owner: unknown]> {
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  return [
    ...list(r.UnEquipList).map((u): [unknown, unknown] => [(u as { ItemUID?: unknown } | null)?.ItemUID, UNEQUIPPED]),
    ...list(r.ToInvenList).map((u): [unknown, unknown] => [u, UNEQUIPPED]),
    ...list(r.ToEquipList).map((u): [unknown, unknown] => [u, char]),
  ];
}

/** A `WSItemData` as the snapshot spells it: uids as strings (the wire sends
 *  `CharUID` 0 as a number), `IsLock` as a number (a bool on the client side),
 *  every other field as is. Null when a uid is unusable; a missing `CharUID`
 *  stays missing (the snapshot's owner is kept). */
function itemOf(v: unknown): ({ ItemUID: string } & Record<string, unknown>) | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  const ItemUID = uid(r.ItemUID);
  if (ItemUID === null || ItemUID === UNEQUIPPED) return null;
  const out: Record<string, unknown> = { ...r, ItemUID };
  if (r.CharUID !== undefined) {
    const CharUID = uid(r.CharUID);
    if (CharUID === null) return null;
    out.CharUID = CharUID;
  }
  if (typeof r.IsLock === "boolean") out.IsLock = r.IsLock ? 1 : 0;
  return out as { ItemUID: string } & Record<string, unknown>;
}

/** A simple entry (`WSItemSimpleData` and kin): its uid and the stack's new
 *  `Quantity` (0 = gone). Null when either is unusable. */
function simpleOf(v: unknown): { ItemUID: string; Quantity: number } | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  const ItemUID = uid(r.ItemUID);
  const Quantity = r.Quantity;
  if (ItemUID === null || ItemUID === UNEQUIPPED) return null;
  if (typeof Quantity !== "number" || !Number.isSafeInteger(Quantity) || Quantity < 0) return null;
  return { ItemUID, Quantity };
}

/** The rewards of a response: `RewardList`, and the two a World Boss run gives
 *  instead (`CWebRES_WorldBossComplete.OnApply`: the RT_TOTAL of each handed to
 *  `CPlayer.SetRewardList`, the grade's first). */
export function rewardsOf(res: Record<string, unknown>): unknown[] {
  return ["RewardList", "GradeRewardList", "ClearRewardList"].flatMap((k) => (Array.isArray(res[k]) ? (res[k] as unknown[]) : []));
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** `REWARD_TYPE.RT_TOTAL`, the enum's first member: the wire sends it as 0
 *  (its name is accepted too). */
const isTotal = (v: unknown) => v === 0 || v === "RT_TOTAL";
/** `REWARD_TYPE.RT_NORMAL`, the second member: 1 on the wire. */
const isNormal = (v: unknown) => v === 1 || v === "RT_NORMAL";

/** The reward entries of an event the client applies, in its order (`fieldsOf`:
 *  the RT_TOTAL ones, a box's RT_NORMAL…); the others only say what was won. */
export function appliedRewards(e: EquipEvent): Array<Record<string, unknown>> {
  const reward = fieldsOf(e)?.reward;
  if (!reward || !isRecord(e.res)) return [];
  const list = rewardsOf(e.res);
  if (reward === "first") return list.slice(0, 1).filter(isRecord);
  const entries = list.filter(isRecord);
  if (reward === "total") return entries.filter((r) => isTotal(r.RewardType));
  // RewardList.Find: the first only.
  if (reward === "normal") return entries.filter((r) => isNormal(r.RewardType) && Array.isArray(r.ItemList)).slice(0, 1);
  return entries;
}

/** The raw entries of one event's `upsert` or `simple` fields — empty for the
 *  equip family. The upserts end with the pieces of the retained `RewardList`
 *  entries. A gain drops the entries at uid 0 (no piece). */
function entriesOf(e: EquipEvent, kind: "upsert" | "simple"): unknown[] {
  const fields = fieldsOf(e);
  const r = e.res as Record<string, unknown> | null;
  if (!fields || !r || typeof r !== "object") return [];
  const out = fields[kind].flatMap((k) => (Array.isArray(r[k]) ? (r[k] as unknown[]) : r[k] != null ? [r[k]] : []));
  // One reward instead of a list (a Depth reward): applied whatever its type.
  if (kind === "upsert" && fields.reward && isRecord(r.RewardList) && Array.isArray(r.RewardList.ItemList)) out.push(...(r.RewardList.ItemList as unknown[]));
  if (kind === "upsert") {
    for (const entry of appliedRewards(e)) if (Array.isArray(entry.ItemList)) out.push(...(entry.ItemList as unknown[]));
  }
  if (!fields.gain) return out;
  return out.filter((v) => uid((v as { ItemUID?: unknown } | null)?.ItemUID) !== UNEQUIPPED);
}

/** The request of a request-carrying event, or null when the line has none. */
function reqOf(e: EquipEvent): Record<string, unknown> | null {
  const r = e.req;
  return r && typeof r === "object" && !Array.isArray(r) ? (r as Record<string, unknown>) : null;
}

/** `item/sell` / `item/dissolve`: each uid of the request's `ItemList` as a
 *  simple entry at quantity 0 (the client's `RemoveItem`). Null for an
 *  unusable uid. */
function removedOf(e: EquipEvent): Array<{ ItemUID: string; Quantity: number } | null> {
  const list = reqOf(e)?.ItemList;
  if (!Array.isArray(list)) return [];
  return list.map((v) => {
    const ItemUID = uid(v);
    return ItemUID === null || ItemUID === UNEQUIPPED ? null : { ItemUID, Quantity: 0 };
  });
}

/** A preset written or deleted in game (plugin 0.6.0, the request only:
 *  the server answers `{}`): `CWebREQ_ItemPresetUpdate { PresetType, Num,
 *  Name (base64, as the snapshot keeps it), ItemList, IsFavorites, IsLock }`
 *  sets the entry of that type and number (added when new), `
 *  CWebREQ_ItemPresetDelete { PresetType, Num }` removes it. Returns the new
 *  list (the same ref when nothing changed), null when the line has no usable
 *  request or there is no list. */
function presetEdit(list: unknown, path: string, r: Record<string, unknown> | null): unknown[] | null {
  if (!Array.isArray(list) || !r || typeof r.Num !== "number" || typeof r.PresetType !== "number") return null;
  const same = (p: unknown) => {
    const q = p as { Num?: unknown; PresetType?: unknown } | null;
    return q?.Num === r.Num && (q?.PresetType ?? 0) === r.PresetType;
  };
  if (path === "/item/presetDelete") return list.some(same) ? list.filter((p) => !same(p)) : list;
  if (typeof r.Name !== "string" || !Array.isArray(r.ItemList) || typeof r.IsFavorites !== "number") return null;
  const at = list.findIndex(same);
  const was = (at >= 0 ? list[at] : {}) as Record<string, unknown>;
  const entry = { ...was, PresetType: r.PresetType, Num: r.Num, Name: r.Name, ItemUIDList: r.ItemList, Favorites: r.IsFavorites };
  if (at >= 0 && JSON.stringify(entry) === JSON.stringify(was)) return list;
  return at >= 0 ? list.map((p, i) => (i === at ? entry : p)) : [...list, entry];
}

/** The order the player gave the presets in game (plugin 0.8.0, the request
 *  only): `CWebREQ_ItemPresetOrderUpdate { PresetType, PresetOrderList:
 *  [{ PresetType (always 0), SortOrder: [{ Num, SortOrder }] }] }`, the whole
 *  order of the list `PresetType`. Replaces that list's entry of the snapshot's
 *  `PresetOrderList`; the others stay. Same ref when nothing changed, null
 *  when the line has no usable request. */
function presetOrderEdit(list: unknown, r: Record<string, unknown> | null): unknown[] | null {
  const sent = r && Array.isArray(r.PresetOrderList) ? (r.PresetOrderList[0] as { SortOrder?: unknown } | undefined)?.SortOrder : null;
  if (!r || typeof r.PresetType !== "number" || !Array.isArray(sent)) return null;
  if (!sent.every((s) => typeof s?.Num === "number" && typeof s?.SortOrder === "number")) return null;
  const orders = Array.isArray(list) ? (list as unknown[]) : [];
  const at = orders.findIndex((o) => ((o as { PresetType?: unknown } | null)?.PresetType ?? 0) === r.PresetType);
  const entry = { PresetType: r.PresetType, SortOrder: sent as unknown[] };
  if (at < 0) return [...orders, entry];
  if (JSON.stringify((orders[at] as { SortOrder?: unknown }).SortOrder) === JSON.stringify(sent)) return orders;
  return orders.map((o, i) => (i === at ? entry : o));
}

/** `item/prismChangeOption` with no `Item` in the response: the client's
 *  `RemoveItem` of the request's uid, as a simple entry at quantity 0. */
function prismRemovedOf(e: EquipEvent): Array<{ ItemUID: string; Quantity: number }> {
  if (e.path !== "/item/prismChangeOption") return [];
  const r = e.res as Record<string, unknown> | null;
  if (!r || typeof r !== "object" || r.Item != null) return [];
  const id = uid(reqOf(e)?.ItemUID);
  return id === null || id === UNEQUIPPED ? [] : [{ ItemUID: id, Quantity: 0 }];
}

/** `item/gemMerge`: the request's uids in order (one per occurrence: a single
 *  merge of two gems of one stack lists its uid twice) and whether it is a
 *  single merge. Null when the line has no usable request; an unusable uid
 *  is null in the list. */
function gemMergeOf(e: EquipEvent): { uids: Array<string | null>; single: boolean } | null {
  const r = reqOf(e);
  if (!r || !Array.isArray(r.ItemUIDList) || typeof r.IsSingle !== "boolean") return null;
  const uids = (r.ItemUIDList as unknown[]).map((v) => {
    const id = uid(v);
    return id === null || id === UNEQUIPPED ? null : id;
  });
  return { uids, single: r.IsSingle };
}

/** `CItemInventory.DeletePresetEquipUID` for each uid of `removed`, in order:
 *  in every preset, the first slot holding it becomes 0 (same type as the
 *  slot: the wire may spell uids as numbers or strings). Returns the list (the
 *  same ref when no slot held a removed uid) and how many slots it cleared. */
function clearPresetSlots(presets: unknown, removed: readonly string[]): { presets: unknown; cleared: number } {
  if (removed.length === 0 || !Array.isArray(presets)) return { presets, cleared: 0 };
  let cleared = 0;
  const next = presets.map((p: unknown) => {
    const list = (p as { ItemUIDList?: unknown } | null)?.ItemUIDList;
    if (!Array.isArray(list)) return p;
    const slots = [...list] as unknown[];
    let hit = false;
    for (const id of removed) {
      const i = slots.findIndex((v) => uid(v) === id);
      if (i < 0) continue;
      slots[i] = typeof slots[i] === "number" ? 0 : UNEQUIPPED;
      hit = true;
      cleared++;
    }
    return hit ? { ...(p as object), ItemUIDList: slots } : p;
  });
  return cleared > 0 ? { presets: next, cleared } : { presets, cleared: 0 };
}

/** Apply `events` to a snapshot's `ItemList`, by uid, in journal order (the
 *  game's). Returns a NEW object (other keys shallow-copied), how many items
 *  actually changed (owner, gems, substats, level, quantity…), joined or left
 *  — plus the preset slots cleared by a removal —, and how many were skipped — a move or a simple entry whose uid is absent
 *  from the inventory (a piece obtained after this snapshot: not invented), an
 *  unreadable uid, an item response with no usable entry, or a sale /
 *  dissolve / lock / gem merge line without a usable request. Never throws on
 *  event data. */
export function foldEquipEvents<T extends FoldableUserItem>(
  raw: T, events: readonly EquipEvent[],
): { next: T; applied: number; skipped: number } {
  const items = new Map(raw.ItemList.map((it) => [it.ItemUID, it]));
  const touched = new Set<string>();
  // Entries removed (quantity 0), in journal order — even one an upsert
  // brings back later: the client doesn't put a re-added uid back in a preset.
  const removed: string[] = [];
  let skipped = 0;
  /** `PresetList` as the presets edited in game leave it (plugin 0.6.0). */
  let presetList: unknown = raw.PresetList;
  let presetOrder: unknown = raw.PresetOrderList;
  let presetsChanged = 0;
  const upsert = (it: { ItemUID: string } & Record<string, unknown>) => {
    // Fields the response lacks (InvenType…) stay as the snapshot had them.
    items.set(it.ItemUID, { CharUID: UNEQUIPPED, ...items.get(it.ItemUID), ...it });
    touched.add(it.ItemUID);
  };
  /** A stack's new count onto a uid the snapshot holds (0 = gone). */
  const setQuantity = (id: string, it: FoldableItem, Quantity: number) => {
    if (Quantity === 0) {
      items.delete(id);
      removed.push(id);
    }
    else if (it.Quantity !== Quantity) items.set(id, { ...it, Quantity });
    touched.add(id);
  };
  for (const e of events) {
    for (const [itemRaw, ownerRaw] of movesOf(e)) {
      const item = uid(itemRaw);
      if (item === UNEQUIPPED) continue; // "no piece" slot of the response
      const to = uid(ownerRaw);
      const it = item === null ? undefined : items.get(item);
      if (!it || to === null) { skipped++; continue; }
      if (it.CharUID !== to) items.set(item!, { ...it, CharUID: to });
      touched.add(item!);
    }
    if (e.path === "/item/presetOrderUpdate") {
      const next = presetOrderEdit(presetOrder, reqOf(e));
      if (next === null) { skipped++; continue; }
      if (next !== presetOrder) { presetOrder = next; presetsChanged++; }
      continue;
    }
    if (e.path === "/item/presetUpdate" || e.path === "/item/presetDelete") {
      const r = reqOf(e);
      const next = presetEdit(presetList, e.path, r);
      if (next === null) { skipped++; continue; }
      if (next !== presetList) { presetList = next; presetsChanged++; }
      // CWebRES_ItemPresetUpdate.OnApply: IsLock 1 locks the preset's pieces.
      if (e.path === "/item/presetUpdate" && r?.IsLock === 1 && Array.isArray(r.ItemList)) {
        for (const v of r.ItemList as unknown[]) {
          const id = uid(v);
          const it = id === null || id === UNEQUIPPED ? undefined : items.get(id);
          if (!it) continue;
          if (it.IsLock !== 1) items.set(id!, { ...it, IsLock: 1 });
          touched.add(id!);
        }
      }
      continue;
    }
    if (e.path === "/item/lock") {
      // CWebRES_ItemLock.OnApply: the request's IsLock onto the request's uid.
      const r = reqOf(e);
      const item = uid(r?.ItemUID);
      const it = item === null ? undefined : items.get(item);
      if (!it || typeof r?.IsLock !== "boolean") { skipped++; continue; }
      const IsLock = r.IsLock ? 1 : 0;
      if (it.IsLock !== IsLock) items.set(item!, { ...it, IsLock });
      touched.add(item!);
      continue;
    }
    if (e.path === "/item/gemMerge") {
      // CWebRES_ItemGemMerge.OnApply, in its order: the request's gems first
      // (−1 per uid listed when IsSingle, the whole stack otherwise), then
      // CreateItems on UseItemList and on the RT_NORMAL reward's ItemList.
      // A stack the request empties stays in place at 0 until the upserts
      // ran: one UseItemList gives back keeps its position (a replay
      // doesn't move it to the end); the others leave afterwards.
      const merge = gemMergeOf(e);
      const upserts = entriesOf(e, "upsert").map(itemOf);
      if (!merge || (merge.uids.length === 0 && upserts.length === 0)) { skipped++; continue; }
      const emptied = new Set<string>();
      for (const id of merge.uids) {
        const it = id === null ? undefined : items.get(id);
        if (!it || emptied.has(id!)) { skipped++; continue; } // a stack this snapshot lacks: not invented
        const q = it.Quantity;
        if (merge.single && (typeof q !== "number" || !Number.isSafeInteger(q))) { skipped++; continue; }
        const left = merge.single ? Math.max(0, (q as number) - 1) : 0;
        if (left === 0) {
          emptied.add(id!);
          // CItemInventory.RemoveItem (a total merge) clears the presets even
          // for a stack UseItemList brings back; a single one only removes
          // through UpdateItem at 0, below.
          if (!merge.single) removed.push(id!);
        }
        if (it.Quantity !== left) items.set(id!, { ...it, Quantity: left });
        touched.add(id!);
      }
      for (const it of upserts) {
        if (!it) { skipped++; continue; }
        // CItemInventory.CreateItem: a uid held gets its count (0 = gone), an
        // absent one at 0 isn't created.
        if (it.Quantity === 0) {
          const held = items.get(it.ItemUID);
          if (held) setQuantity(it.ItemUID, held, 0);
          continue;
        }
        upsert(it);
      }
      for (const id of emptied) {
        if (items.get(id)?.Quantity !== 0) continue; // given back by UseItemList
        items.delete(id);
        if (merge.single) removed.push(id);
      }
      continue;
    }
    const byRequest = REMOVED_BY_REQUEST.has(e.path);
    if (!byRequest && !fieldsOf(e)) continue;
    const upserts = entriesOf(e, "upsert").map(itemOf);
    const simples = byRequest ? removedOf(e) : [...entriesOf(e, "simple").map(simpleOf), ...prismRemovedOf(e)];
    if (!upserts.some((it) => it !== null) && !simples.some((s) => s !== null)) {
      // A gain with no piece at all (gold, a hero, a mail of materials only
      // at uid 0) is nothing to fold, not a miss.
      if (!(fieldsOf(e)?.gain && upserts.length === 0 && simples.length === 0)) skipped++;
      continue;
    }
    const forced = ITEM_FIELDS.get(e.path)?.quantity;
    for (const it of upserts) {
      if (!it) { skipped++; continue; }
      upsert(forced === undefined ? it : { ...it, Quantity: forced });
    }
    for (const s of simples) {
      const it = s ? items.get(s.ItemUID) : undefined;
      if (!s || !it) { skipped++; continue; } // a stack this snapshot lacks: not invented
      setQuantity(s.ItemUID, it, s.Quantity);
    }
  }
  const before = new Map(raw.ItemList.map((it) => [it.ItemUID, it]));
  let applied = 0;
  for (const id of before.keys()) if (!items.has(id)) applied++; // consumed, dissolved, sold
  const ItemList: FoldableItem[] = [];
  for (const [id, it] of items) {
    const was = before.get(id);
    if (!was || (touched.has(id) && JSON.stringify(it) !== JSON.stringify(was))) {
      applied++;
      ItemList.push(it);
    } else ItemList.push(was);
  }
  const { presets, cleared } = clearPresetSlots(presetList, removed);
  if (cleared === 0 && presetsChanged === 0) return { next: { ...raw, ItemList }, applied, skipped };
  return { next: { ...raw, ItemList, PresetList: presets as T["PresetList"], ...(presetOrder !== undefined ? { PresetOrderList: presetOrder as T["PresetOrderList"] } : {}) }, applied: applied + cleared + presetsChanged, skipped };
}

/** What the follower last folded: the journal's first/last `seq` and the
 *  snapshot mtime it left behind. Any difference means "replay". */
interface JournalMark { first: number; last: number; mtime: number | null }

const NO_MARK: JournalMark = { first: 0, last: 0, mtime: null };

/** Keeps `user_item.json` in step with the plugin's journal. `sync()` is cheap
 *  when nothing changed (two stats: the journal's size and mtime, the
 *  snapshot's mtime — nothing read or parsed); it replays the whole journal
 *  when it holds a new line, when it was truncated/restarted (its first `seq`
 *  changed — a new `/user/item`, or a new game session), or when the snapshot
 *  was replaced underneath (a lobby `/user/item`). `noteSnapshotWritten()` is
 *  for the app's own write-back, so it isn't mistaken for a new capture. */
export function createEquipJournalFollower(captureOut: string) {
  const journal = join(captureOut, EQUIP_JOURNAL);
  const stateFile = join(captureOut, EQUIP_JOURNAL_STATE);
  const snapshot = join(captureOut, "user_item.json");
  let mark: JournalMark | null = null;
  /** The journal's size and mtime and the snapshot's mtime when `sync()` last
   *  looked at them all: while all three hold, nothing new can be in the
   *  journal nor under it, so it doesn't read or parse anything. Memory only —
   *  the first `sync()` after a restart reads once and compares to `mark`. */
  let seen: { size: number; mtime: number; snap: number | null } | null = null;

  const mtimeOf = (f: string) => statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? null;
  const load = (): JournalMark => {
    if (mark) return mark;
    try {
      const j = JSON.parse(readFileSync(stateFile, "utf-8")) as Partial<JournalMark>;
      mark = { first: Number(j.first) || 0, last: Number(j.last) || 0, mtime: typeof j.mtime === "number" ? j.mtime : null };
    } catch { mark = { ...NO_MARK }; }
    return mark;
  };
  const save = (m: JournalMark) => {
    mark = m;
    try { writeAtomic(stateFile, JSON.stringify(m)); } catch (err) { dwarn("capture", "equip journal state:", (err as Error).message); }
  };
  const same = (a: JournalMark, b: JournalMark) => a.first === b.first && a.last === b.last && a.mtime === b.mtime;

  return {
    /** Fold pending in-game changes into the snapshot. Returns how many
     *  items changed (0 when nothing was written). */
    sync(): number {
      // Journal first, snapshot second: the plugin truncates the journal
      // before it rewrites the snapshot, so this order never pairs a fresh
      // journal with a stale base.
      const js = statSync(journal, { throwIfNoEntry: false });
      if (!js) return 0;
      if (seen && seen.size === js.size && seen.mtime === js.mtimeMs && seen.snap === mtimeOf(snapshot)) return 0;
      const prev = load();
      // The stat is taken before the read: a line appended in between moves it
      // again, and the next sync() looks once more.
      const look = { size: js.size, mtime: js.mtimeMs };
      const events = parseEquipJournal(readFileSync(journal, "utf-8"));
      const mtime = mtimeOf(snapshot);
      if (events.length === 0) {
        // Emptied by a new /user/item: start from zero.
        const now = { first: 0, last: 0, mtime };
        if (!same(prev, now)) save(now);
        seen = { ...look, snap: mtime };
        return 0;
      }
      const now = { first: events[0]!.seq, last: events[events.length - 1]!.seq, mtime };
      if (same(prev, now) || mtime === null) { seen = { ...look, snap: mtime }; return 0; }
      let raw: FoldableUserItem;
      try {
        raw = JSON.parse(readFileSync(snapshot, "utf-8")) as FoldableUserItem;
        if (!Array.isArray(raw?.ItemList)) throw new Error("missing ItemList[]");
      } catch (err) {
        dwarn("capture", "equip journal: unreadable user_item.json:", (err as Error).message);
        return 0;
      }
      const { next, applied, skipped } = foldEquipEvents(raw, events);
      // The game wrote a new inventory while this one was folded: it stays, the
      // next sync() folds what follows it.
      if (mtimeOf(snapshot) !== mtime) return 0;
      if (applied > 0) writeAtomic(snapshot, JSON.stringify(next));
      const written = mtimeOf(snapshot);
      save({ ...now, mtime: written });
      seen = { ...look, snap: written };
      dlog("capture", `equip journal #${now.first}-#${now.last}: ${applied} item(s) changed, ${skipped} skipped`);
      return applied;
    },
    /** The app just rewrote `user_item.json` itself: take its mtime as the new
     *  base so the next `sync()` doesn't replay the journal over the edit. */
    noteSnapshotWritten(): void {
      const m = load();
      const written = mtimeOf(snapshot);
      save({ ...m, mtime: written });
      if (seen) seen = { ...seen, snap: written };
    },
  };
}
