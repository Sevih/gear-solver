// Heroes, currencies, geas and Personal Gift levels followed in game (plugin
// 0.6.0): the journal folded into user_character, user_asset and user_gift.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createAccountJournalFollower, foldAccountEvents } from "../src/account-events.js";
import type { EquipEvent } from "../src/equip-events.js";

const HERO = "6015060044";
const hero = (over: Record<string, unknown> = {}) => ({
  CharUID: HERO, CharID: 2000123, Exp: 100, TransStar: 6, TrustExp: 10, First: 1, Second: 1, Ultimate: 1, ChainPassive: 1, LevelMaxStep: 0, ...over,
});
const snaps = () => ({
  user_character: {
    CharList: [hero(), { CharUID: "4050010905", CharID: 2000001, Exp: 5 }],
    CharPieceList: [{ CharID: 2000123, Quantity: 300 }],
    CharBreakPieceList: [{ CharID: 2000123, Quantity: 2 }],
    DeckList: [{ Num: 0 }],
  },
  user_asset: { AssetList: [{ AssetType: 0, Quantity: 1000 }, { AssetType: 8, Quantity: 50 }] },
  user_gift: { GiftList: [{ CharID: 0, GiftID: 1, Level: 10 }], PersonalGiftList: [{ CharID: 2000037, GiftID: 1001, Level: 1 }] },
});
const ev = (seq: number, path: string, res: unknown, req?: unknown): EquipEvent => ({ seq, path, res, ...(req ? { req } : {}) });

describe("foldAccountEvents", () => {
  it("a hero gesture: the whole hero by CharUID, the gold, other heroes and lists as they were", () => {
    const { next, applied } = foldAccountEvents(snaps(), [
      ev(1, "/character/levelup", { Character: hero({ Exp: 9_984_065 }), ItemList: [] }),
      ev(2, "/character/skillEnchant", { Character: hero({ Exp: 9_984_065, First: 5 }), Asset_0: 900, ItemList: [] }),
    ]);
    expect(next.user_character!.CharList).toEqual([hero({ Exp: 9_984_065, First: 5 }), { CharUID: "4050010905", CharID: 2000001, Exp: 5 }]);
    expect(next.user_character!.DeckList).toEqual([{ Num: 0 }]);
    expect(next.user_asset!.AssetList).toEqual([{ AssetType: 0, Quantity: 900 }, { AssetType: 8, Quantity: 50 }]);
    expect(applied).toBe(2); // the hero (end state, not each step) and the gold
  });

  it("a Core Fusion and the affinity gestures: the hero in CharData (plugin 0.7.0)", () => {
    const { next, applied } = foldAccountEvents(snaps(), [
      ev(1, "/character/fusion", { CharData: hero({ FusionCharID: 2700123, FusionLevel: 2 }), RewardList: [] }),
      ev(2, "/character/interactionGift", { CharData: hero({ FusionCharID: 2700123, FusionLevel: 2, TrustExp: 900 }), DailyGiftCharUIDList: [HERO] }),
    ]);
    expect((next.user_character!.CharList as unknown[])[0]).toEqual(hero({ FusionCharID: 2700123, FusionLevel: 2, TrustExp: 900 }));
    expect(applied).toBe(1);
  });

  it("the preparation screen's teams: each team sent replaces its own, an empty position as \"0\"", () => {
    const deck = (Num: number, CharList: string[], DeckName = "") => ({ Num, BattlePower: 100 + Num, DeckName, CharList });
    const s = snaps();
    (s.user_character as Record<string, unknown>).DeckList = [deck(0, ["1", "2", "3", "4"], "RmxleA=="), deck(1, ["5", "0", "0", "0"])];
    const { next, applied } = foldAccountEvents(s, [
      ev(1, "/user/deckUpdate", {}, { DeckList: [deck(1, ["5", "6", "", "0"], "RWFydGg=")] }),
      ev(2, "/user/deckUpdate", {}, { DeckList: [deck(7, ["9", "0", "0", "0"]), { Num: 0 }] }),
      ev(3, "/user/deckUpdate", {}),
    ]);
    expect(next.user_character!.DeckList).toEqual([
      deck(0, ["1", "2", "3", "4"], "RmxleA=="), deck(1, ["5", "6", "0", "0"], "RWFydGg="), deck(7, ["9", "0", "0", "0"]),
    ]);
    expect(applied).toBe(2);
  });

  it("a team the plugin read in the client (0.10.5) keeps the name it has", () => {
    const s = snaps();
    (s.user_character as Record<string, unknown>).DeckList = [{ Num: 0, BattlePower: 100, DeckName: "RmxleA==", CharList: ["1", "2", "3", "4"] }];
    const { next } = foldAccountEvents(s, [ev(1, "/user/deckUpdate", {}, { DeckList: [{ Num: 0, CharList: ["1", "9", "0", "4"], BattlePower: 5 }] })]);
    expect((next.user_character!.DeckList as Array<Record<string, unknown>>)[0]).toMatchObject({ Num: 0, CharList: ["1", "9", "0", "4"], BattlePower: 5, DeckName: "RmxleA==" });
  });

  it("transcendence, pieces transformed, limit break: the pieces left", () => {
    const { next } = foldAccountEvents(snaps(), [
      ev(1, "/character/transcendent", { Asset_0: 800, Character: hero({ TransStar: 7 }), CharacterPiece: { CharID: 2000123, Quantity: 150 }, RewardList: [] }),
      ev(2, "/character/pieceTransform", { CharacterPiece: [{ CharID: 2000011, Quantity: 25 }], Asset_8: 3731 }),
      ev(3, "/character/levelExtend", { Character: hero({ LevelMaxStep: 1 }), ItemList: [], Asset_0: 700, CharBreakPieceInfo: { CharID: 2000123, Quantity: 0 } }),
    ]);
    expect(next.user_character!.CharPieceList).toEqual([{ CharID: 2000123, Quantity: 150 }, { CharID: 2000011, Quantity: 25 }]);
    expect(next.user_character!.CharBreakPieceList).toEqual([{ CharID: 2000123, Quantity: 0 }]);
    expect(next.user_asset!.AssetList).toEqual([{ AssetType: 0, Quantity: 700 }, { AssetType: 8, Quantity: 3731 }]);
    expect((next.user_character!.CharList as Array<Record<string, unknown>>)[0]).toMatchObject({ TransStar: 6, LevelMaxStep: 1 });
  });

  it("a reward's currencies count only from its RT_TOTAL entry (RT_NORMAL are gains)", () => {
    const { next } = foldAccountEvents(snaps(), [
      ev(1, "/dungeon/useSweepTicket", { RewardList: [{ RewardType: 1, AssetList: [{ AssetType: 0, Quantity: 5 }] }, { RewardType: 0, AssetList: [{ AssetType: 0, Quantity: 1200 }] }] }),
    ]);
    expect(next.user_asset!.AssetList).toEqual([{ AssetType: 0, Quantity: 1200 }, { AssetType: 8, Quantity: 50 }]);
  });

  it("a World Boss run: the currencies of its grade and clear rewards, the clear's total last (plugin 0.8.0)", () => {
    const total = (AssetType: number, Quantity: number) => ({ RewardType: 0, AssetList: [{ AssetType, Quantity }] });
    const { next } = foldAccountEvents(snaps(), [
      ev(1, "/worldBoss/complete", { GradeRewardList: [total(0, 1500), total(8, 60)], ClearRewardList: [total(0, 1800)] }),
    ]);
    expect(next.user_asset!.AssetList).toEqual([{ AssetType: 0, Quantity: 1800 }, { AssetType: 8, Quantity: 60 }]);
  });

  it("gift/enchant: the request's level, Personal Gift by hero, geas at CharID 0", () => {
    const { next } = foldAccountEvents(snaps(), [
      ev(1, "/gift/enchant", { AssetList: [], UseItemList: [] }, { GiftID: 1001, Level: 2, CharID: 2000037 }),
      ev(2, "/gift/enchant", { AssetList: [], UseItemList: [] }, { GiftID: 1006, Level: 1, CharID: 2000037 }),
      ev(3, "/gift/enchant", { AssetList: [], UseItemList: [] }, { GiftID: 1, Level: 11, CharID: 0 }),
      ev(4, "/gift/enchant", { AssetList: [] }),
    ]);
    expect(next.user_gift!.PersonalGiftList).toEqual([{ CharID: 2000037, GiftID: 1001, Level: 2 }, { CharID: 2000037, GiftID: 1006, Level: 1 }]);
    expect(next.user_gift!.GiftList).toEqual([{ CharID: 0, GiftID: 1, Level: 11 }]);
  });

  describe("a hero obtained", () => {
    const won = (over: Record<string, unknown> = {}) => hero({ CharUID: "7000000001", CharID: 2000200, Exp: 0, TransStar: 3, TrustExp: 0, ...over });
    const reward = (RewardType: number, CharList: unknown[], PieceList: unknown[] = []) => ({ RewardType, ItemList: [], CharList, PieceList, AssetList: [] });
    const uids = (n: ReturnType<typeof foldAccountEvents>) => (n.next.user_character!.CharList as Array<{ CharUID: string }>).map((c) => c.CharUID);
    const before = [HERO, "4050010905"];

    it.each([
      ["a recruit", "/recruit/recruit", { RewardList: [reward(11, [won({ CharUID: 0 })]), reward(0, [won()])] }],
      ["a selection", "/recruit/selectionConfirm", { RewardList: [reward(11, [won({ CharUID: "0" })]), reward(0, [won()])] }],
      ["a mail", "/mail/getItem", { RewardList: [reward(1, [won({ Exp: 9 })]), reward(0, [won()])] }],
      ["a mission", "/mission/reward", { RewardList: [reward(0, [won()])] }],
      ["a box (its RT_NORMAL)", "/item/useBox", { Item: null, RewardList: [reward(1, [won()])] }],
      ["the shop", "/shop/buy", { RewardList: null, GetCharacter: won(), GetPiece: null }],
    ])("%s: added at the end with the values received, once", (_, path, res) => {
      const r = foldAccountEvents(snaps(), [ev(1, path, res)]);
      expect(r.next.user_character!.CharList).toEqual([...snaps().user_character.CharList, won()]);
      expect(r.applied).toBe(1);
      expect(foldAccountEvents(r.next, [ev(1, path, res)]).applied).toBe(0);
    });

    it("then raised: the gestures after it are followed", () => {
      const r = foldAccountEvents(snaps(), [
        ev(1, "/recruit/recruit", { RewardList: [reward(0, [won()])] }),
        ev(2, "/character/levelup", { Character: won({ Exp: 500 }) }),
      ]);
      expect((r.next.user_character!.CharList as unknown[]).at(-1)).toEqual(won({ Exp: 500 }));
    });

    it("traded for its pieces: the hero and the pieces left (plugin 0.10.3)", () => {
      const summon = ev(1, "/character/summon", { Character: won(), CharacterPiece: { CharID: 2000200, Quantity: 20 } });
      const r = foldAccountEvents(snaps(), [summon, ev(2, "/character/levelup", { Character: won({ Exp: 500 }) })]);
      expect((r.next.user_character!.CharList as unknown[]).slice(2)).toEqual([won({ Exp: 500 })]);
      expect(r.next.user_character!.CharPieceList).toContainEqual({ CharID: 2000200, Quantity: 20 });
      expect(foldAccountEvents(r.next, [summon, ev(2, "/character/levelup", { Character: won({ Exp: 500 }) })]).applied).toBe(0);
      // No hero in the answer: the pieces alone.
      expect(uids(foldAccountEvents(snaps(), [ev(1, "/character/summon", { Character: null, CharacterPiece: { CharID: 2000200, Quantity: 20 } })]))).toEqual(before);
    });

    it("traded for its pieces with an older plugin (not journaled): there at its first gesture", () => {
      expect(uids(foldAccountEvents(snaps(), [ev(1, "/character/levelup", { Character: won({ Exp: 500 }) })]))).toEqual([...before, "7000000001"]);
    });

    it("already owned: the pieces only, no second hero", () => {
      const r = foldAccountEvents(snaps(), [
        ev(1, "/recruit/recruit", { RewardList: [reward(11, [won({ CharUID: 0, CharID: 2000123 })]), reward(0, [won({ CharUID: 0, CharID: 2000123 })], [{ CharID: 2000123, Quantity: 310 }])] }),
        ev(2, "/recruit/recruit", { RewardList: [reward(0, [won({ CharID: 2000123 })])] }),
      ]);
      expect(uids(r)).toEqual(before);
      expect(r.next.user_character!.CharPieceList).toEqual([{ CharID: 2000123, Quantity: 310 }]);
    });

    it.each(["/dungeon/useSweepTicket", "/character/trustEnchant"])("%s: a hero already owned keeps its values, a new one is added (R-436)", (path) => {
      const gesture = path === "/character/trustEnchant" ? { Character: hero({ TrustExp: 900 }) } : {};
      const r = foldAccountEvents(snaps(), [ev(1, path, { ...gesture, RewardList: [reward(0, [hero({ Exp: 0, TransStar: 3 }), won()])] })]);
      const [first, , added] = r.next.user_character!.CharList as unknown[];
      expect(first).toEqual(hero(path === "/character/trustEnchant" ? { TrustExp: 900 } : {}));
      expect(added).toEqual(won());
    });

    it("a mail, a mission: a hero already owned takes the values received", () => {
      for (const path of ["/mail/getItem", "/mission/reward"]) {
        const r = foldAccountEvents(snaps(), [ev(1, path, { RewardList: [reward(0, [hero({ Exp: 5000, TransStar: 7 })])] })]);
        expect((r.next.user_character!.CharList as unknown[])[0]).toEqual(hero({ Exp: 5000, TransStar: 7 }));
      }
    });

    it.each(["Exp", "TransStar", "First", "Second", "Ultimate", "ChainPassive", "CharID"])("without its %s: not added", (key) => {
      const c: Record<string, unknown> = won();
      delete c[key];
      expect(uids(foldAccountEvents(snaps(), [ev(1, "/recruit/recruit", { RewardList: [reward(0, [c])] })]))).toEqual(before);
    });

    it("a GetCharacter outside the shop isn't read", () => {
      expect(uids(foldAccountEvents(snaps(), [ev(1, "/event/other", { GetCharacter: won() })]))).toEqual(before);
    });

    it("won twice in one pull: one hero", () => {
      expect(uids(foldAccountEvents(snaps(), [ev(1, "/recruit/recruit", { RewardList: [reward(0, [won(), won({ CharUID: "7000000002" })])] })]))).toEqual([...before, "7000000001"]);
    });

    it("an answer of another shape, or a value missing: nothing", () => {
      const noStar: Record<string, unknown> = won();
      delete noStar.TransStar;
      const read = snaps();
      const r = foldAccountEvents(read, [
        ev(1, "/recruit/recruit", { RewardList: [reward(0, [noStar, null, "x", won({ CharUID: "abc" }), won({ CharID: 0 })])] }),
        ev(2, "/recruit/recruit", { RewardList: [reward(11, [won()])] }),
        ev(3, "/recruit/recruit", { RewardList: { CharList: [won()] } }),
        ev(4, "/pvp/start", { CharList: [won()] }),
      ]);
      expect(r.applied).toBe(0);
      expect(r.next.user_character).toBe(read.user_character);
    });

    it("no hero list in the snapshot: the pieces followed, no list made up", () => {
      const s = { user_character: { CharPieceList: [] } };
      const r = foldAccountEvents(s, [ev(1, "/recruit/recruit", { RewardList: [reward(0, [won()], [{ CharID: 0, Quantity: 1 }])] })]);
      expect(r.next.user_character).toEqual({ CharPieceList: [{ CharID: 0, Quantity: 1 }] });
    });
  });

  it("a second CharUID for a hero already there isn't added; an absent snapshot stays absent; idempotent", () => {
    const events = [
      ev(1, "/character/levelup", { Character: hero({ CharUID: "999", Exp: 1 }) }),
      ev(2, "/character/levelup", { Character: hero({ Exp: 500 }), Asset_0: 900 }),
      ev(3, "/character/skillEnchant", { Character: hero({ Exp: 500, First: 2 }), Asset_0: 800 }),
    ];
    const first = foldAccountEvents({ ...snaps(), user_asset: null }, events);
    expect(first.next.user_character!.CharList as unknown[]).toHaveLength(2);
    expect(first.next.user_asset).toBeNull();
    expect(foldAccountEvents(first.next, events).applied).toBe(0);
    // The gold took two values (900, then 800): the replay goes through 900
    // again, but ends where the snapshot is — nothing changed, nothing touched.
    const full = foldAccountEvents(snaps(), events).next;
    const again = foldAccountEvents(full, events);
    expect(again.applied).toBe(0);
    expect(again.next.user_asset).toBe(full.user_asset);
    expect(again.next.user_character).toBe(full.user_character);
  });

  it("a key back to the value read counts nothing", () => {
    const read = snaps();
    const r = foldAccountEvents(read, [ev(1, "/x", { Asset_0: 5 }), ev(2, "/y", { Asset_0: 1000 })]);
    expect(r.applied).toBe(0);
    expect(r.next.user_asset).toBe(read.user_asset);
  });

  it("gift/restore: the geas empty, the enchants before it no longer count, those after do; Personal Gift untouched", () => {
    const { next } = foldAccountEvents(snaps(), [
      ev(1, "/gift/enchant", { AssetList: [] }, { GiftID: 2, Level: 5, CharID: 0 }),
      ev(2, "/gift/restore", { AssetList: [], RewardList: [{ RewardType: 0, AssetList: [{ AssetType: 0, Quantity: 4000 }] }] }),
      ev(3, "/gift/enchant", { AssetList: [] }, { GiftID: 3, Level: 1, CharID: 0 }),
    ]);
    expect(next.user_gift!.GiftList).toEqual([{ CharID: 0, GiftID: 3, Level: 1 }]);
    expect(next.user_gift!.PersonalGiftList).toEqual([{ CharID: 2000037, GiftID: 1001, Level: 1 }]);
    expect(next.user_asset!.AssetList).toEqual([{ AssetType: 0, Quantity: 4000 }, { AssetType: 8, Quantity: 50 }]);
  });
});

describe("createAccountJournalFollower", () => {
  it("folds the journal into the snapshots once, then stays idle; a login's empty journal changes nothing", () => {
    const dir = mkdtempSync(join(tmpdir(), "gs-account-"));
    const s = snaps();
    for (const [name, v] of Object.entries(s)) writeFileSync(join(dir, `${name}.json`), JSON.stringify(v));
    const line = (e: EquipEvent) => `${JSON.stringify(e)}\n`;
    writeFileSync(join(dir, "equip-events.ndjson"), line(ev(1, "/character/levelup", { Character: hero({ Exp: 777 }), Asset_0: 1 })));
    const f = createAccountJournalFollower(dir);
    expect(f.sync()).toBe(2);
    const read = (n: string) => JSON.parse(readFileSync(join(dir, `${n}.json`), "utf-8"));
    expect(read("user_character").CharList[0].Exp).toBe(777);
    expect(read("user_asset").AssetList[0].Quantity).toBe(1);
    expect(f.sync()).toBe(0);
    // A restart reads its state back and replays nothing new.
    expect(createAccountJournalFollower(dir).sync()).toBe(0);
    writeFileSync(join(dir, "equip-events.ndjson"), "");
    writeFileSync(join(dir, "user_gift.json"), JSON.stringify(s.user_gift));
    expect(f.sync()).toBe(0);
    expect(read("user_character").CharList[0].Exp).toBe(777);
  });
});
