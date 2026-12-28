// The one line above the Optimizer's results (sevih 18/12): what is
// optimized, the rule in a few words, the detail in its (?).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RuleHelp } from "../src/design/RuleHelp.js";
import { heroRuleNote, noRankNote, presetHead, PRESET_RANK_DETAIL, SCOPE_DETAIL } from "../src/lib/optimizerHeadline.js";
import { PRESET_KEPT_NOTE } from "../src/lib/presets/optimize.js";

describe("optimizer headline", () => {
  it("a preset: its name and rank, or unranked", () => {
    expect(presetHead("#18 Tank Hp", 21)).toBe("Optimizing preset #18 Tank Hp (rank 21)");
    expect(presetHead("#4", undefined)).toBe("Optimizing preset #4 (unranked)");
    expect(PRESET_KEPT_NOTE.rule).toBe("your last filters");
    expect(PRESET_RANK_DETAIL).toContain("ranked above");
  });

  it("a hero without a rank takes nothing under ≤ Lower: said there only", () => {
    expect(noRankNote("lower", undefined)).toContain("takes no piece");
    expect([noRankNote("lower", 3), noRankNote("all", undefined), noRankNote("none", undefined)]).toEqual([null, null, null]);
  });

  it("the hero alone: their filters, the pieces' scope, the sets", () => {
    expect(heroRuleNote("lower", [])).toEqual({
      rule: "your filters",
      details: ["The filters and priority you set for this hero, kept between sessions.", SCOPE_DETAIL.lower, "Sets open."],
    });
    expect(heroRuleNote("all", ["Attack 4pc", "Speed 2pc + Crit 2pc"]).details.slice(1)).toEqual([
      "Pieces: any, whoever wears them.", "Sets: Attack 4pc or Speed 2pc + Crit 2pc.",
    ]);
  });

  it("the (?) names the rule and carries every detail for a screen reader", () => {
    const h = renderToStaticMarkup(createElement(RuleHelp, { title: "same rules applied", details: ["A.", "B."] }));
    expect(h).toContain('aria-label="same rules applied: A. B."');
    expect(h).toContain("data-rule-help");
    expect(h).toContain(">?</span>");
  });
});
