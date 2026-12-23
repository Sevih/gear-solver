// The Chaos Rift answers folded into the player's state, on the shapes
// captured on 21/12 (a second Rift bought and played, in one session).
import { describe, expect, it } from "vitest";
import { parseChaosRift, parseRiftFights } from "../src/index.js";

const line = (path: string, res: unknown, at = "2026-12-21T07:00:00Z") => JSON.stringify({ at, path, res });
const info = (o: Record<string, unknown>) => ({ ChaosType: 0, SeasonID: 0, Level: 0, Wave: 0, PlayCount: 0, DailyEntryBuyCount: 0, DepthGaugeValue: 0, RewardList: null, ...o });
const DEPTHS = { ChaosType: 1, SeasonID: 1, GroupID: 58, HighestLevel: 2, BuffList: [{ BuffList: [], dungeonID: 76000104 }, { BuffList: [5, 6], dungeonID: 76000105 }] };
const rift = (GroupID: number, BuffList: unknown[] = []) => ({ ChaosType: 0, SeasonID: 1, GroupID, HighestLevel: 5, BuffList });
const START = line("/chaosRift/info", { ChaosRiftInfo: info({}), ChaosRiftDungeonList: [rift(40, [{ BuffList: [3, 2], dungeonID: 76000105 }]), DEPTHS] });

describe("parseChaosRift", () => {
  it("the login: both draws, their first effects, no run", () => {
    expect(parseChaosRift(START)).toEqual({
      draws: { rift: { group: 40, highest: 5, effects: { 76000105: ["3", "2"] } }, depths: { group: 58, highest: 2, effects: { 76000104: [], 76000105: ["5", "6"] } } },
      run: null, played: 0, bought: 0, gauge: 0, at: "2026-12-21T07:00:00Z",
    });
  });

  it("an entry bought and a start keep the draws they don't repeat", () => {
    const s = parseChaosRift([
      START,
      line("/chaosRift/buy/entrance", { ChaosRiftInfo: info({ PlayCount: 1, DailyEntryBuyCount: 1, DepthGaugeValue: 3 }), AssetDataList: [] }),
      line("/chaosRift/start", { ChaosRiftInfo: info({ SeasonID: 1, Level: 7, Wave: 1, PlayCount: 1, DailyEntryBuyCount: 1, DepthGaugeValue: 3 }), ChaosRiftDungeonList: [] }),
    ].join("\n"))!;
    expect(s).toMatchObject({ played: 1, bought: 1, gauge: 3, run: { kind: "rift", tier: 7, wave: 1 } });
    expect(s.draws.rift!.group).toBe(40);
  });

  it("a wave adds the effects it draws; the end brings the next draw, without the old effects", () => {
    const wave = line("/chaosRift/wave/finish", { ChaosRiftInfo: info({ SeasonID: 1, Level: 7, Wave: 2, DepthGaugeValue: 4 }), ChaosRiftDungeonList: [rift(40, [{ BuffList: [9], dungeonID: 76000107 }])] });
    expect(parseChaosRift(`${START}\n${wave}\n`)!.draws.rift!.effects).toEqual({ 76000105: ["3", "2"], 76000107: ["9"] });
    const end = line("/chaosRift/complete", { ChaosRiftInfo: info({ PlayCount: 2 }), ChaosRiftDungeonList: [rift(20, [{ BuffList: [10, 5], dungeonID: 76000104 }]), DEPTHS] });
    expect(parseChaosRift([START, wave, end].join("\n"))).toMatchObject({ run: null, played: 2, draws: { rift: { group: 20, effects: { 76000104: ["10", "5"] } } } });
    expect(parseChaosRift([START, wave, end].join("\n"))!.draws.rift!.effects).not.toHaveProperty("76000105");
  });

  it("a cut line, an answer without the record, an empty file", () => {
    expect(parseChaosRift(`${START}\n${START.slice(0, 40)}`)!.draws.rift!.group).toBe(40);
    expect(parseChaosRift(`${START}\n${line("/chaosRift/wave/finish", { ChaosRiftInfo: null })}`)!.run).toBeNull();
    for (const t of ["", "\n", "null", "{}"]) expect(parseChaosRift(t)).toBeNull();
  });
});

describe("parseRiftFights (plugin 0.9.0)", () => {
  const start = (DungeonID: unknown, Deck: unknown, at: string) => JSON.stringify({ at, path: "/chaosRift/wave/start", req: { DungeonID, Deck } });
  const deck = (...CharList: string[]) => ({ Num: 0, BattlePower: 614809, DeckName: "RmxleA==", CharList });
  const wave = (Wave: number, path = "/chaosRift/wave/finish", o = {}) => line(path, { ChaosRiftInfo: info({ SeasonID: 1, Level: 1, Wave, ...o }), ChaosRiftDungeonList: [] });
  const RUN = [START, wave(1, "/chaosRift/start")];

  const fightsOf = (text: string) => parseRiftFights(text).fights;

  it("each team sent into a wave, won when the wave moves on, the last wave too", () => {
    const text = [...RUN, start(76000102, deck("11", "12", "13", "14"), "t1"), wave(2), start(76000107, deck("15", "12"), "t2"), wave(3), start(76000106, deck("11"), "t3"), wave(4)].join("\n");
    expect(fightsOf(text)).toEqual([
      { at: "t1", boss: "76000102", num: 0, name: "Flex", heroes: ["11", "12", "13", "14"], won: true },
      { at: "t2", boss: "76000107", num: 0, name: "Flex", heroes: ["15", "12"], won: true },
      { at: "t3", boss: "76000106", num: 0, name: "Flex", heroes: ["11"], won: true },
    ]);
  });

  it("lost, left or going: not won", () => {
    const won = (...l: string[]) => fightsOf([...RUN, ...l].join("\n")).map((f) => f.won);
    const one = start(76000102, deck("11"), "t1"), two = start(76000102, deck("11"), "t2");
    expect(won(one)).toEqual([false]);
    expect(won(one, wave(1))).toEqual([false]);
    expect(won(one, line("/chaosRift/wave/finish", {}))).toEqual([false]);
    // Left, then won at the second try: only the second.
    expect(won(one, two, wave(2))).toEqual([false, true]);
    // The run given up, another begun.
    expect(won(one, wave(0, "/chaosRift/complete"), wave(1, "/chaosRift/start"), two, wave(2))).toEqual([false, true]);
  });

  it("no hero, no boss, no team: left out, and its win goes to no one", () => {
    const bad = [start(76000102, deck("0", "", "0"), "t1"), start(0, deck("11"), "t2"), start(76000102, null, "t3"), start(76000102, { CharList: "x" }, "t4"), JSON.stringify({ at: "t5", path: "/chaosRift/wave/start" })];
    for (const b of bad) expect(fightsOf([...RUN, b, wave(2)].join("\n"))).toEqual([]);
    expect(fightsOf([...RUN, start(76000102, deck("11"), "t0"), bad[0], wave(2)].join("\n"))).toMatchObject([{ at: "t0", won: false }]);
    expect(fightsOf([...RUN, start(76000102, deck("11", "0", "11", ""), "t1")].join("\n"))[0]!.heroes).toEqual(["11"]);
  });

  it("the waves won in the run: whose, and those nobody saw", () => {
    const runOf = (...l: string[]) => parseRiftFights(l.join("\n")).run;
    const one = start(76000102, deck("11", "12"), "t1"), two = start(76000107, deck("11"), "t2");
    expect(runOf(START)).toBeNull();
    expect(runOf(...RUN, one)).toEqual({ before: 0, won: [], unknown: 0 });
    expect(runOf(...RUN, one, wave(2), two, wave(3))).toEqual({ before: 0, won: [["11", "12"], ["11"]], unknown: 0 });
    expect(runOf(...RUN, wave(2), two, wave(3))).toEqual({ before: 0, won: [["11"]], unknown: 1 });
    // A login in the middle of the run: the waves before the file.
    expect(runOf(wave(2, "/chaosRift/info"), two, wave(3))).toEqual({ before: 1, won: [["11"]], unknown: 0 });
    expect(runOf(...RUN, one, wave(2), wave(0, "/chaosRift/complete"))).toBeNull();
    expect(runOf(...RUN, one, wave(2), wave(0, "/chaosRift/complete"), wave(1, "/chaosRift/start"))).toEqual({ before: 0, won: [], unknown: 0 });
  });

  it("the state reads past the starts", () => {
    expect(parseChaosRift([...RUN, start(76000102, deck("11"), "t1")].join("\n"))).toEqual(parseChaosRift(RUN.join("\n")));
  });
});
