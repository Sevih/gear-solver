import { describe, expect, it } from "vitest";
import { buildSlotUid, engineSlotUids } from "../src/lib/solver/buildSlots.js";

describe("buildSlots", () => {
  it("keeps an 8-uid result as it is", () => {
    const uids = ["W", "H", "B", "G", "S", "A", "EE", "T"];
    expect(engineSlotUids(uids)).toEqual(uids);
    expect(buildSlotUid(uids, "exclusive")).toBe("EE");
    expect(buildSlotUid(uids, "ooparts")).toBe("T");
  });
  it("a 7-uid result has no EE and its talisman last", () => {
    const uids = ["W", "", "", "", "", "A", "T"];
    expect(engineSlotUids(uids)).toEqual(["W", "", "", "", "", "A", "", "T"]);
    expect(buildSlotUid(uids, "exclusive")).toBe("");
    expect(buildSlotUid(uids, "ooparts")).toBe("T");
    expect(buildSlotUid(uids, "accessory")).toBe("A");
  });
  it("an EE and a talisman both left empty hold nothing", () => {
    expect(engineSlotUids(["W", "H", "B", "G", "S", "A", ""])).toEqual(["W", "H", "B", "G", "S", "A", "", ""]);
  });
  it("a slot outside the engine order holds nothing", () => {
    expect(buildSlotUid(["W", "H", "B", "G", "S", "A", "EE", "T"], "chaosReactor")).toBe("");
  });
});
