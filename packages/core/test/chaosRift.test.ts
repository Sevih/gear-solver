// The Chaos Rift answers folded into the player's state, on the shapes
// captured on 21/12 (a second Rift bought and played, in one session).
import { describe, expect, it } from "vitest";
import { parseChaosRift } from "../src/index.js";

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
