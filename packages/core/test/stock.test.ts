import { describe, expect, it } from "vitest";
import { accountStock, type GameData, type RawItem, type RawUserItem } from "../src/index.js";

const item = (ItemID: number, Quantity: number, SubOptionList: unknown[] = []): RawItem =>
  ({ ItemUID: `${ItemID}-${Quantity}`, ItemID, Quantity, SubOptionList }) as unknown as RawItem;
const bag = (...ItemList: RawItem[]): RawUserItem => ({ ItemList });
const game = { equipment: { "101": { slot: "weapon" } } } as unknown as GameData;

describe("accountStock", () => {
  it("adds up the stacks of one id and leaves the gear out", () => {
    const s = accountStock(bag(item(20201, 400), item(20201, 58), item(30204, 1417), item(101, 1)), null, game);
    expect(s.items).toEqual({ "20201": 458, "30204": 1417 });
  });

  it("drops an empty stack", () => {
    expect(accountStock(bag(item(20201, 0)), null, game).items).toEqual({});
  });

  it("reads gold from the asset list, null when the capture has none", () => {
    const assets = { AssetList: [{ AssetType: 1, Quantity: 22 }, { AssetType: 0, Quantity: 212349156 }] };
    expect(accountStock(bag(), assets, game).gold).toBe(212349156);
    expect(accountStock(bag(), null, game).gold).toBeNull();
    expect(accountStock(bag(), { AssetList: [{ AssetType: 1, Quantity: 22 }] }, game).gold).toBeNull();
  });
});
