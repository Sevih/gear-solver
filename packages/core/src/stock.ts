/**
 * What the account has in stock besides its gear: every stack of
 * `/user/item` (materials, manuals, presents, chests…) and the gold of
 * `/user/asset`. Feeds the hero progress costs (Heroes tab).
 */
import { isGear } from "./parse.js";
import type { GameData } from "./gamedata.js";
import type { RawUserAsset, RawUserItem } from "./raw.js";

/** `AssetType` of gold in `AssetList` (client enum `ASSET_TYPE.AT_GOLD`). */
const ASSET_GOLD = 0;

export interface AccountStock {
  /** ItemID → quantity held, stacks of one id added up. Gear is left out. */
  items: Readonly<Record<string, number>>;
  /** Null when the capture has no `/user/asset` (or no gold line in it). */
  gold: number | null;
}

export function accountStock(userItem: RawUserItem, userAsset?: RawUserAsset | null, game?: GameData): AccountStock {
  const items: Record<string, number> = {};
  for (const it of userItem.ItemList) {
    const n = Number(it.Quantity) || 0;
    if (n <= 0 || isGear(it, game)) continue;
    items[String(it.ItemID)] = (items[String(it.ItemID)] ?? 0) + n;
  }
  const gold = userAsset?.AssetList?.find((a) => Number(a.AssetType) === ASSET_GOLD)?.Quantity;
  return { items, gold: gold == null || !Number.isFinite(Number(gold)) ? null : Number(gold) };
}
