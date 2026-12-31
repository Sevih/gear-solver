/** H1 (sevih, 16/12): Heroes sorted by rank by default. Since 16/12 17:22 the
 *  hero ranks come from the presets (`heroRanksOf`): the Heroes tab shows
 *  them, read-only — no rank field, no drag, no Edit ranks. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FilterBar, type RosterFilters } from "../src/screens/BuildsScreen.js";

const base: RosterFilters = { query: "", elements: new Set(), classes: new Set(), locks: "all", byRank: true };
const bar = (f: RosterFilters) => renderToStaticMarkup(createElement(FilterBar, { f, setF: () => {}, debug: false }));

describe("Heroes: rank", () => {
  const src = readFileSync(new URL("../src/screens/BuildsScreen.tsx", import.meta.url), "utf8");
  it("rank is the default sort; the rank is shown, never edited", () => {
    expect(src).toContain("byRank: filtersRaw.byRank ?? true");
    expect(src).toContain('() => ({ query: "", elements: new Set(), classes: new Set(), locks: "all", byRank: true })');
    for (const gone of ["RankInput", "RankDragHandle", "onSetRank", "onDropRank", "editRanks", "onHeroPriorityChange"]) expect(src).not.toContain(gone);
    expect(src).toMatch(/\{rank != null && <span title=\{HERO_RANK_TITLE\}>Rank \{rank\}<\/span>\}/);
    expect(src).toContain("Set it in Settings › Presets & heroes");
  });

  it("the sort bar: Rank checked, its help points to the presets, no Edit ranks", () => {
    const html = bar(base);
    expect(html).toMatch(/role="radio" aria-checked="true"[^>]*title="Sort by rank[^"]*Settings › Presets &amp; heroes"/);
    expect(html).not.toContain("Edit ranks");
  });
});
