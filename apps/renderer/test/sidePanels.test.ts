/**
 * The Optimizer's right column (sevih, 16/12 14:45): each panel folds onto its
 * title, the whole column hides; both kept in `gs.builder.side`.
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { Panel } from "../src/screens/builder/Panel.js";
import { RecoStatusLines, RightSidebar } from "../src/screens/builder/RightSidebar.js";
import { SIDE_COLUMN, SIDE_PANELS, SidePanelsContext, allFolded, foldAll, toggleFold } from "../src/screens/builder/sidePanels.js";

const inSide = (folds: Record<string, boolean>, el: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(createElement(SidePanelsContext.Provider, { value: { folds, toggle: () => {} } }, el));

describe("side panel folds", () => {
  it("toggleFold flips one entry and keeps only the folded ones", () => {
    expect(toggleFold({}, "dmg")).toEqual({ dmg: true });
    expect(toggleFold({ dmg: true, column: true }, "dmg")).toEqual({ column: true });
  });

  it("fold all / unfold all keeps the column's state", () => {
    const every = new Set(SIDE_PANELS.map((p) => p.id));
    const all = foldAll({ [SIDE_COLUMN]: true, dmg: true }, true);
    expect(allFolded(all, every)).toBe(true);
    expect(all[SIDE_COLUMN]).toBe(true);
    expect(foldAll(all, false)).toEqual({ [SIDE_COLUMN]: true });
    expect(allFolded({ dmg: true }, every)).toBe(false);
  });

  it("R-154: « Fold all » reads only the panels on screen (Effects hides without a build)", () => {
    const shown = new Set(["stats", "subTick", "dmg", "library", "saved", "filterSets"]);
    const folds = { stats: true, subTick: true, dmg: true, library: true, saved: true, filterSets: true };
    expect(allFolded(folds, shown)).toBe(true);
    expect(allFolded(folds, new Set([...shown, "effects"]))).toBe(false);
    expect(allFolded({}, new Set())).toBe(false);
  });

  it("every panel of the list is wired in its component", () => {
    const src = ["StatsPanel", "BuildEffectsPanel", "SubValuePanel", "DmgPer1PctPanel", "RightSidebar"]
      .map((f) => readFileSync(new URL(`../src/screens/builder/${f}.tsx`, import.meta.url), "utf8")).join("\n");
    for (const p of SIDE_PANELS) expect(src).toContain(`foldId="${p.id}"`);
  });
});

describe("Panel with a foldId", () => {
  const panel = (foldId?: string) => createElement(Panel, { title: "Sub tick value", width: "w-full", foldId, action: createElement("b", null, "act"), children: createElement("i", null, "body") });

  it("in the column: a chevron, the body shown until folded, then only the title", () => {
    const open = inSide({}, panel("subTick"));
    expect(open).toContain('aria-label="Fold Sub tick value"');
    expect(open).toContain('aria-expanded="true"');
    expect(open).toContain("<i>body</i>");
    const folded = inSide({ subTick: true }, panel("subTick"));
    expect(folded).toContain('aria-label="Unfold Sub tick value"');
    expect(folded).toContain('data-folded="true"');
    expect(folded).not.toContain("<i>body</i>");
    expect(folded).not.toContain("<b>act</b>");
  });

  it("outside the column (a toolbar popover), or without a foldId: no chevron, the markup as before", () => {
    const html = renderToStaticMarkup(panel("subTick"));
    expect(html).not.toContain("Fold");
    expect(html).toContain("<i>body</i>");
    expect(inSide({ subTick: true }, panel())).toContain("<i>body</i>");
    expect(html).toMatch(/<header class="[^"]*"><span class="text-\[13px\]/);
  });

  it("the Library, Saved builds and Filter sets fold one by one", () => {
    const html = inSide({ saved: true }, createElement(RightSidebar, {
      canSave: false, onSaveBuild: () => {}, onSaveFilters: null, canGetPreset: false, onGetPreset: () => {}, recoBusy: false, recoStatus: null,
      savedBuilds: [], onRestoreBuild: () => {}, onRemoveBuild: () => {}, presets: [], onLoadPreset: () => {}, onRemovePreset: () => {},
    }));
    expect(html).toContain('data-fold="library"');
    expect(html).toMatch(/data-fold="saved" data-folded="true"/);
    expect(html).not.toContain("No saved builds for this hero.");
    expect(html).toContain("No filter sets for this hero.");
  });

  it("Save filters needs a hero, not a build", () => {
    const side = (onSaveFilters: (() => void) | null) => inSide({}, createElement(RightSidebar, {
      canSave: false, onSaveBuild: () => {}, onSaveFilters, canGetPreset: true, onGetPreset: () => {}, recoBusy: false, recoStatus: null,
      savedBuilds: [], onRestoreBuild: () => {}, onRemoveBuild: () => {}, presets: [], onLoadPreset: () => {}, onRemovePreset: () => {},
    }));
    const off = (html: string) => /<button[^>]*\sdisabled=""[^>]*>Save filters</.test(html);
    expect([off(side(null)), off(side(() => {}))]).toEqual([true, false]);
  });

  it("R-154: the reco result sits in the Library's body — folded, the Builder shows it under the toolbar; the preset's line is above the results", () => {
    const props = {
      canSave: false, onSaveBuild: () => {}, onSaveFilters: null, canGetPreset: true, onGetPreset: () => {}, recoBusy: false,
      recoStatus: { tone: "error" as const, text: "Reco fetch failed" },
      savedBuilds: [], onRestoreBuild: () => {}, onRemoveBuild: () => {}, presets: [], onLoadPreset: () => {}, onRemovePreset: () => {},
    };
    expect(inSide({}, createElement(RightSidebar, props))).toContain("Reco fetch failed");
    const folded = inSide({ library: true }, createElement(RightSidebar, props));
    expect(folded).not.toContain("Reco fetch failed");
    const out = renderToStaticMarkup(createElement(RecoStatusLines, { recoStatus: props.recoStatus }));
    expect(out).toMatch(/data-reco-status=""[^>]*text-rose-300\/80[^>]*>Reco fetch failed/);
    const src = readFileSync(new URL("../src/screens/builder/BuilderScreen.tsx", import.meta.url), "utf8");
    expect(src).toMatch(/\(sideHidden \|\| sideFolds\.library === true\) && recoStatus[\s\S]{0,200}<RecoStatusLines/);
    // The one line above the results (sevih 18/12), sidebar open or folded.
    expect(src).toMatch(/\{headline && \([\s\S]{0,200}data-optimizer-headline[\s\S]{0,400}<RuleHelp title=\{headline\.rule\}/);
  });
});
