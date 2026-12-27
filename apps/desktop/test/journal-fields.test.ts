// GS-2: a response the plugin journals only for its `RewardList` is written with
// the fields the app folds, not the rest (an arena fight's end lists other
// players). The plugin's list (tools/capture-steam/src/JournalFields.cs) read
// here must hold every field the two folds read on such a response.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { foldAccountEvents } from "../src/account-events.js";
import { foldEquipEvents, type EquipEvent } from "../src/equip-events.js";

const source = readFileSync(new URL("../../../tools/capture-steam/src/JournalFields.cs", import.meta.url), "utf-8");
const kept = new Set([...source.slice(source.indexOf("Kept = new"), source.indexOf("};")).matchAll(/"(\w+)"/g)].map((m) => m[1]!));

/** The top-level fields of `res` the folds look at. */
function fieldsRead(path: string, res: Record<string, unknown>): Set<string> {
  const read = new Set<string>();
  const spy = new Proxy(res, { get: (t, k) => { if (typeof k === "string") read.add(k); return Reflect.get(t, k); } });
  const e: EquipEvent = { seq: 1, path, res: spy };
  foldEquipEvents({ ItemList: [] }, [e]);
  foldAccountEvents({ user_character: { CharList: [], CharPieceList: [], CharBreakPieceList: [], DeckList: [] }, user_asset: { AssetList: [] }, user_gift: { GiftList: [], PersonalGiftList: [] } }, [e]);
  return read;
}

/** Those the plugin leaves out. The equip gestures' own two are looked at on
 *  every line, but those paths are journaled whole. */
const missing = (read: Set<string>) => [...read].filter((k) => !kept.has(k) && k !== "CharUID" && k !== "ItemEquipAllList");

describe("the fields the plugin journals of a gain", () => {
  it("hold everything the app reads there", () => {
    const read = fieldsRead("/pvp/finish", { RewardList: [{ RewardType: 0, ItemList: [], AssetList: [], CharList: [], PieceList: [] }] });
    for (const k of ["RewardList", "UseItemList", "AssetList", "CharData"]) expect(read.has(k)).toBe(true);
    expect(missing(read)).toEqual([]);
    // Prism change, when its request isn't hooked.
    expect(missing(fieldsRead("/item/prismChangeOption", { RewardList: [] }))).toEqual([]);
  });

  it("none that can name another player", () => {
    for (const k of ["PVPMatchInfo", "PVPRanking", "ChaseBossInfo", "ChaseInfo"]) expect(kept.has(k)).toBe(false);
  });
});
