import { describe, expect, it } from "vitest";
import { deltaCpLabel } from "../src/lib/deltaCp.js";

describe("deltaCpLabel — the ΔCP headline says its base", () => {
  it("reforge off: bare ΔCP, no tooltip (both sides as captured)", () => {
    expect(deltaCpLabel(1234, "disable", "Off")).toEqual({ text: `ΔCP +${(1234).toLocaleString("en-US")}`, title: null });
    expect(deltaCpLabel(-56.4, "disable", "Off").text).toBe("ΔCP -56");
    expect(deltaCpLabel(0, "disable", "Off").text).toBe("ΔCP 0");
  });

  it("reforge on: names the projected mode against the equipped gear as it is", () => {
    expect(deltaCpLabel(1234, "classic", "+10R6")).toEqual({
      text: `ΔCP +${(1234).toLocaleString("en-US")} vs equipped (build at +10R6)`,
      title: "The build is projected to +10R6; your equipped gear is counted as it is now.",
    });
    expect(deltaCpLabel(-12, "ascended", "+15R9").text).toBe("ΔCP -12 vs equipped (build at +15R9)");
  });

  it("a build solved without gems says so, with or without a reforge mode", () => {
    expect(deltaCpLabel(-12, "disable", "Off", true)).toEqual({
      text: "ΔCP -12 vs equipped (build without gems)", title: "The build counts no gem; your equipped gear counts its own.",
    });
    expect(deltaCpLabel(12, "disable", "Off", false, true)).toEqual({
      text: "ΔCP +12 vs equipped (build with Transistone)", title: expect.stringMatching(/Transistone/),
    });
    expect(deltaCpLabel(12, "classic", "+10R6", false, true).text).toBe("ΔCP +12 vs equipped (build at +10R6, with Transistone)");
    expect(deltaCpLabel(-12, "classic", "+10R6", true).text).toBe("ΔCP -12 vs equipped (build at +10R6, without gems)");
  });
});
