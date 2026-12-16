/** H1 (sevih, 16/12): Heroes sorted by rank by default; the rank column only
 *  while editing ranks. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FilterBar, type RosterFilters } from "../src/screens/BuildsScreen.js";

const base: RosterFilters = { query: "", elements: new Set(), classes: new Set(), locks: "all", byRank: true };
const bar = (f: RosterFilters) => renderToStaticMarkup(createElement(FilterBar, { f, setF: () => {}, debug: false }));

describe("Heroes: rank", () => {
  it("rank is the default sort, the field hidden until Edit ranks", () => {
    const src = readFileSync(new URL("../src/screens/BuildsScreen.tsx", import.meta.url), "utf8");
    expect(src).toContain("byRank: filtersRaw.byRank ?? true");
    expect(src).toContain('() => ({ query: "", elements: new Set(), classes: new Set(), locks: "all", byRank: true })');
    expect(src).toMatch(/\{showRank && \(\s*<div[^>]*>\s*\{dragEnabled && <RankDragHandle/);
    expect(src).toContain("dragEnabled={!!filters.byRank && !!filters.editRanks}");
  });

  it("the sort bar: Rank checked, an Edit ranks toggle that becomes Done", () => {
    const html = bar(base);
    expect(html).toMatch(/role="radio" aria-checked="true"[^>]*title="Sort by rank/);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Edit ranks<\/button>/);
    expect(bar({ ...base, editRanks: true })).toMatch(/aria-pressed="true"[^>]*>Done<\/button>/);
  });
});
