/**
 * In-game hero, currency and gift changes → captured snapshots (plugin
 * 0.6.0+). The game re-sends `/user/character`, `/user/asset` and `/gift/info`
 * only at login; in between, the journal the plugin writes for the gear
 * (`equip-events.ndjson`, see equip-events.ts) also carries:
 *  - the hero gestures — `character/levelup`, `levelExtend`, `skillEnchant`,
 *    `transcendent`, `trustEnchant`: the whole hero (`Character`, a
 *    `WSCharacterData`), set onto `user_character.json › CharList` by
 *    `CharUID`; `transcendent` and `pieceTransform` the hero pieces left
 *    (`CharacterPiece`, one or a list) onto `CharPieceList` by `CharID`;
 *    `levelExtend` the limit-break piece left (`CharBreakPieceInfo`) onto
 *    `CharBreakPieceList`;
 *    `character/fusion` and the affinity gestures the same in `CharData`;
 *  - the heroes obtained: the `CharList` of the reward the client applies
 *    (recruit, mail, box, mission…: `appliedRewards`), the shop's
 *    `GetCharacter` and the `Character` of `character/summon` (a hero for its
 *    pieces, plugin 0.10.3; older: with its first gesture), added to `CharList` with the values received. A hero
 *    already owned comes as pieces (`CharUID` 0, or none), never as a second one;
 *  - the currencies, on any journaled response: `Asset_<n>` (gold is 0, memory
 *    stars 8…) and the `AssetList` / `AssetData` / `UpdateAssetList` lists, and
 *    the `AssetList` of an `RT_TOTAL` reward, all totals (`CPlayer.SetAsset`),
 *    onto `user_asset.json › AssetList` by `AssetType`. An `RT_NORMAL` reward's
 *    are gains: never read;
 *  - the geas and Personal Gift levels: `gift/enchant` answers with no level,
 *    its request (`{ GiftID, Level, CharID }`, the new level) does: onto
 *    `user_gift.json › PersonalGiftList` (CharID > 0) or `GiftList` (0), by
 *    `CharID` + `GiftID`. A geas reset (`gift/restore`) empties `GiftList`
 *    (the client's `RestoreNodeDatas`): the enchants before it count no more;
 *    its RT_TOTAL reward's currencies are read as above.
 *  - the preparation screen's teams (plugin 0.7.0): `user/deckUpdate` answers
 *    nothing, its request carries the teams that changed, each whole, onto
 *    `user_character.json › DeckList` by `Num`.
 * Every value is absolute, so replaying the whole journal onto a snapshot
 * that already holds part of it lands on the same state, as for the gear. A
 * hero the snapshot lacks is added only when its values are all there
 * (`newHeroOf`). The plugin empties the
 * journal at a login's first snapshot (`/user/info`), before any of these is
 * rewritten.
 *
 * Electron-free (Vite's dev middleware loads it through api-handler.ts).
 */
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { writeAtomic } from "./atomic-write.js";
import { appliedRewards, EQUIP_JOURNAL, parseEquipJournal, rewardsOf, type EquipEvent } from "./equip-events.js";
import { dlog, dwarn } from "./log.js";

/** The snapshots this module folds into, by basename. */
export const ACCOUNT_SNAPSHOTS = ["user_character", "user_asset", "user_gift"] as const;
type AccountSnapshot = (typeof ACCOUNT_SNAPSHOTS)[number];
type Json = Record<string, unknown>;

export const ACCOUNT_JOURNAL_STATE = ".account-events.applied";

const isRecord = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null ? [] : [v]);
/** A game uid as the snapshot spells it (a JSON string). */
const uidOf = (v: unknown): string | null =>
  typeof v === "string" && /^\d+$/.test(v) ? v.replace(/^0+(?=\d)/, "")
    : typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? String(v) : null;
const intOf = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) ? v : null);
const isTotal = (v: unknown) => v === 0 || v === "RT_TOTAL";

/** One `{ AssetType, Quantity }` entry, or null. */
function assetOf(v: unknown): { AssetType: number; Quantity: number } | null {
  if (!isRecord(v)) return null;
  const AssetType = intOf(v.AssetType);
  const Quantity = intOf(v.Quantity);
  return AssetType == null || Quantity == null || AssetType < 0 || Quantity < 0 ? null : { AssetType, Quantity };
}

/** The currency totals one response sets, in the client's order. */
function assetsOf(res: Json): Array<{ AssetType: number; Quantity: number }> {
  const out: Array<{ AssetType: number; Quantity: number }> = [];
  for (const [k, v] of Object.entries(res)) {
    const m = /^Asset_(\d+)$/.exec(k);
    const Quantity = intOf(v);
    if (m && Quantity != null && Quantity >= 0) out.push({ AssetType: Number(m[1]), Quantity });
  }
  for (const k of ["AssetList", "AssetData", "UpdateAssetList"]) for (const a of listOf(res[k])) {
    const asset = assetOf(a);
    if (asset) out.push(asset);
  }
  for (const r of rewardsOf(res)) {
    if (!isRecord(r) || !isTotal(r.RewardType)) continue;
    for (const a of listOf(r.AssetList)) {
      const asset = assetOf(a);
      if (asset) out.push(asset);
    }
  }
  return out;
}

/** The hero pieces left, `{ CharID, Quantity }`, one response's. */
function piecesOf(v: unknown): Array<{ CharID: number; Quantity: number }> {
  return listOf(v).flatMap((p) => {
    if (!isRecord(p)) return [];
    const CharID = intOf(p.CharID);
    const Quantity = intOf(p.Quantity);
    return CharID == null || Quantity == null || Quantity < 0 ? [] : [{ CharID, Quantity }];
  });
}

/** Rewards whose `CharList` only adds heroes: the client skips one it already
 *  has there (`CWebRES_DungeonUseSweepTicket`, `CWebRES_CharacterTrustEnchant`),
 *  where the others set the values received on it (`CreateCharacters`). */
const NEW_HEROES_ONLY: ReadonlySet<string> = new Set(["/dungeon/useSweepTicket", "/character/trustEnchant"]);

/** A hero the snapshot lacks, as it would list it, or null when a value the app
 *  reads is missing (nothing is guessed: the next login brings it). */
function newHeroOf(c: Json): Json | null {
  const CharUID = uidOf(c.CharUID);
  if (!CharUID || CharUID === "0" || !((intOf(c.CharID) ?? 0) > 0) || !((intOf(c.TransStar) ?? 0) > 0)) return null;
  if (["Exp", "First", "Second", "Ultimate", "ChainPassive"].some((k) => (intOf(c[k]) ?? -1) < 0)) return null;
  return { LevelMaxStep: 0, TrustExp: 0, ...c, CharUID };
}

/** The snapshots as read (null = absent or unreadable: left alone). */
export type AccountSnapshots = Partial<Record<AccountSnapshot, Json | null>>;

/** Apply `events` to the snapshots, in journal order. Returns NEW objects for
 *  the ones that changed (the others as given) and how many entries changed.
 *  Never throws on event data. */
export function foldAccountEvents(snaps: AccountSnapshots, events: readonly EquipEvent[]): { next: AccountSnapshots; applied: number } {
  const chars = isRecord(snaps.user_character) && Array.isArray(snaps.user_character.CharList)
    ? new Map((snaps.user_character.CharList as unknown[]).flatMap((c) => {
      const id = isRecord(c) ? uidOf(c.CharUID) : null;
      return id ? [[id, c as Json] as const] : [];
    }))
    : null;
  const keyed = (list: unknown, key: (e: Json) => string | null) =>
    Array.isArray(list) ? new Map(list.flatMap((e) => (isRecord(e) && key(e) != null ? [[key(e)!, e] as const] : []))) : null;
  const pieces = isRecord(snaps.user_character) ? keyed(snaps.user_character.CharPieceList, (e) => String(e.CharID)) : null;
  const breaks = isRecord(snaps.user_character) ? keyed(snaps.user_character.CharBreakPieceList, (e) => String(e.CharID)) : null;
  const decks = isRecord(snaps.user_character) ? keyed(snaps.user_character.DeckList, (e) => (intOf(e.Num) == null ? null : String(e.Num))) : null;
  const assets = isRecord(snaps.user_asset) ? keyed(snaps.user_asset.AssetList, (e) => String(e.AssetType)) : null;
  const giftKey = (e: Json) => `${e.CharID}:${e.GiftID}`;
  const gifts = isRecord(snaps.user_gift) ? keyed(snaps.user_gift.GiftList, giftKey) : null;
  const personal = isRecord(snaps.user_gift) ? keyed(snaps.user_gift.PersonalGiftList, giftKey) : null;
  /** Set `patch` onto `map`'s entry `key` (created when `create`). Only the
   *  end state counts: a key that takes two values over the journal (the
   *  gold, at every gesture) and ends as the snapshot had it changed nothing. */
  const set = (map: Map<string, Json> | null, key: string, patch: Json, create: boolean) => {
    if (!map) return;
    const was = map.get(key);
    if (!was && !create) return;
    map.set(key, { ...was, ...patch });
  };
  const owned = new Set(chars ? [...chars.values()].map((c) => intOf(c.CharID)) : []);
  /** A whole hero received: onto its entry, or a new one. One hero per
   *  `CharID` in the game: another `CharUID` for one already there adds nothing.
   *  `newOnly`: a hero already there keeps its values. */
  const setHero = (c: unknown, newOnly = false) => {
    const id = isRecord(c) ? uidOf(c.CharUID) : null;
    if (!id || !chars || !isRecord(c)) return;
    if (chars.has(id)) return newOnly ? undefined : set(chars, id, { ...c, CharUID: id }, false);
    const hero = newHeroOf(c);
    if (!hero || owned.has(intOf(hero.CharID))) return;
    owned.add(intOf(hero.CharID));
    chars.set(id, hero);
  };
  /** The entries read, to weigh the end state against. */
  const before = new Map<Map<string, Json>, Map<string, Json>>();
  for (const m of [chars, pieces, breaks, decks, assets, gifts, personal]) if (m) before.set(m, new Map(m));

  for (const e of events) {
    const res = isRecord(e.res) ? e.res : null;
    if (!res) continue;
    // `CharData`: a Core Fusion and the affinity gestures (plugin 0.7.0).
    for (const c of [res.Character, res.CharData]) setHero(c);
    // Heroes obtained: `CreateCharacters` on the applied reward, `CreateCharacter` in the shop.
    for (const r of appliedRewards(e)) for (const c of listOf(r.CharList)) setHero(c, NEW_HEROES_ONLY.has(e.path));
    if (e.path === "/shop/buy") setHero(res.GetCharacter);
    for (const p of piecesOf(res.CharacterPiece)) set(pieces, String(p.CharID), p, true);
    for (const p of piecesOf(res.CharBreakPieceInfo)) set(breaks, String(p.CharID), p, true);
    for (const r of rewardsOf(res)) {
      if (isRecord(r) && isTotal(r.RewardType)) for (const p of piecesOf(r.PieceList)) set(pieces, String(p.CharID), p, true);
    }
    for (const a of assetsOf(res)) set(assets, String(a.AssetType), a, true);
    if (e.path === "/user/deckUpdate" && isRecord(e.req)) {
      for (const d of listOf(e.req.DeckList)) {
        if (!isRecord(d) || intOf(d.Num) == null || !Array.isArray(d.CharList)) continue;
        // An empty position: "" in the client's renames, "0" in the snapshot.
        set(decks, String(d.Num), { ...d, CharList: d.CharList.map((c) => uidOf(c) ?? "0") }, true);
      }
    }
    // A geas reset (`CAwakeningData.RestoreNodeDatas`): every geas node back
    // to nothing — the enchants journaled before it no longer count.
    if (e.path === "/gift/restore") gifts?.clear();
    if (e.path === "/gift/enchant" && isRecord(e.req)) {
      const GiftID = intOf(e.req.GiftID);
      const Level = intOf(e.req.Level);
      const CharID = intOf(e.req.CharID);
      if (GiftID != null && Level != null && CharID != null && Level >= 0) {
        const entry = { CharID, GiftID, Level };
        set(CharID > 0 ? personal : gifts, giftKey(entry), entry, true);
      }
    }
  }

  /** Entries of `m` whose end state differs from the one read (added,
   *  changed or gone). */
  const changes = (m: Map<string, Json> | null): number => {
    if (!m) return 0;
    const was = before.get(m)!;
    let n = 0;
    for (const [k, v] of m) if (!was.has(k) || JSON.stringify(was.get(k)) !== JSON.stringify(v)) n++;
    for (const k of was.keys()) if (!m.has(k)) n++;
    return n;
  };
  const counts: Record<AccountSnapshot, number> = {
    user_character: changes(chars) + changes(pieces) + changes(breaks) + changes(decks),
    user_asset: changes(assets),
    user_gift: changes(gifts) + changes(personal),
  };
  const touched = new Set(ACCOUNT_SNAPSHOTS.filter((k) => counts[k] > 0));
  const applied = counts.user_character + counts.user_asset + counts.user_gift;

  const next: AccountSnapshots = { ...snaps };
  if (touched.has("user_character") && isRecord(snaps.user_character)) {
    const known = chars ? before.get(chars)! : null;
    next.user_character = {
      ...snaps.user_character,
      ...(chars ? {
        CharList: [
          ...(snaps.user_character.CharList as unknown[]).map((c) => (isRecord(c) && uidOf(c.CharUID) ? chars.get(uidOf(c.CharUID)!) ?? c : c)),
          ...[...chars].flatMap(([id, c]) => (known!.has(id) ? [] : [c])),
        ],
      } : {}),
      ...(pieces ? { CharPieceList: [...pieces.values()] } : {}),
      ...(breaks ? { CharBreakPieceList: [...breaks.values()] } : {}),
      ...(decks ? { DeckList: [...decks.values()] } : {}),
    };
  }
  if (touched.has("user_asset") && isRecord(snaps.user_asset)) next.user_asset = { ...snaps.user_asset, AssetList: [...assets!.values()] };
  if (touched.has("user_gift") && isRecord(snaps.user_gift)) {
    next.user_gift = {
      ...snaps.user_gift,
      ...(gifts ? { GiftList: [...gifts.values()] } : {}),
      ...(personal ? { PersonalGiftList: [...personal.values()] } : {}),
    };
  }
  return { next, applied };
}

/** Keeps the three snapshots in step with the journal, as
 *  `createEquipJournalFollower` does for `user_item.json`: cheap when nothing
 *  moved (stats only), the whole journal replayed when it or a snapshot
 *  changed, a snapshot rewritten only when its content did. */
export function createAccountJournalFollower(captureOut: string) {
  const journal = join(captureOut, EQUIP_JOURNAL);
  const stateFile = join(captureOut, ACCOUNT_JOURNAL_STATE);
  const fileOf = (s: AccountSnapshot) => join(captureOut, `${s}.json`);
  const mtimeOf = (f: string) => statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? null;
  /** The journal's size and mtime and the snapshots' mtimes at the last look. */
  const look = () => {
    const js = statSync(journal, { throwIfNoEntry: false });
    return js ? JSON.stringify([js.size, js.mtimeMs, ...ACCOUNT_SNAPSHOTS.map((s) => mtimeOf(fileOf(s)))]) : null;
  };
  let seen: string | null = null;
  let loaded = false;
  const load = () => {
    if (loaded) return;
    loaded = true;
    try { seen = JSON.parse(readFileSync(stateFile, "utf-8")).look ?? null; } catch { seen = null; }
  };
  const save = (l: string | null) => {
    seen = l;
    try { writeAtomic(stateFile, JSON.stringify({ look: l })); } catch (err) { dwarn("capture", "account journal state:", (err as Error).message); }
  };

  return {
    /** Fold pending in-game changes; returns how many entries changed. */
    sync(): number {
      load();
      const before = look();
      if (before === null || before === seen) return 0;
      const events = parseEquipJournal(readFileSync(journal, "utf-8"));
      if (events.length === 0) { save(before); return 0; }
      const snaps: AccountSnapshots = {};
      for (const s of ACCOUNT_SNAPSHOTS) {
        try { snaps[s] = JSON.parse(readFileSync(fileOf(s), "utf-8")) as Json; } catch { snaps[s] = null; }
      }
      const { next, applied } = foldAccountEvents(snaps, events);
      // The game wrote while these were folded: its files stay, the next sync()
      // starts over.
      if (look() !== before) return 0;
      for (const s of ACCOUNT_SNAPSHOTS) if (next[s] !== snaps[s] && next[s]) writeAtomic(fileOf(s), JSON.stringify(next[s]));
      save(look());
      if (applied > 0) dlog("capture", `account journal #${events[0]!.seq}-#${events.at(-1)!.seq}: ${applied} entr${applied === 1 ? "y" : "ies"} changed`);
      return applied;
    },
  };
}
