// Optimizer toolbar rows: row 1 carries the hero, Score | CP, Solve and
// Filter results on the left, what each solve asks for on the right, then
// « More », which opens row 2: Options, Reforge, Maxed only, Transistone
// potential, Ratings, +15 passives, Empty slots, Context and "Reset filters". Rendered server-side.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { INITIAL_FILTERS, type SolverFilters } from "../src/lib/solver/builderFilters.js";
import { BuilderToolbar } from "../src/screens/builder/BuilderToolbar.js";

const noop = () => {};
/** « More » open or not, as the last launch left it. */
let more = true;
(globalThis as { localStorage?: Storage }).localStorage = { getItem: (k: string) => (k === "gs.builder.moreOpen" ? String(more) : null), setItem: () => {}, removeItem: () => {} } as unknown as Storage;

const POPOVERS = ["Stat filters", "Priority", "Sets", "Unique gear", "Chaos", "More"];
const POPOVER_GROUP = '<div class="ml-auto flex flex-wrap items-center gap-x-2 gap-y-1.5">';
const ROW2 = '<div class="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-white/8 pt-2">';

function toolbar(filterActive = false, filters: SolverFilters = INITIAL_FILTERS, solveBlocked: string | null = null) {
  return createElement(BuilderToolbar, {
    heroes: [], game: null, selectedUid: null, onSelect: noop, dmgSkill: null,
    armorSets: [],
    filters, dispatch: noop,
    solving: false, canSolve: true, solveBlocked, solveMode: "score", setSolveMode: noop, onSolve: noop, onCancelSolve: noop,
    recoLoading: false, priorityBanner: null, onLoadReco: noop, onUseCp: noop,
    canFilter: true, filterActive, onFilter: noop, onClearFilter: noop,
  });
}

function rows(...of: Parameters<typeof toolbar>): [string, string] {
  const html = renderToStaticMarkup(toolbar(...of));
  const i = html.indexOf(ROW2);
  expect(i).toBeGreaterThan(-1);
  return [html.slice(0, i), html.slice(i)];
}

/** Labels of the popover triggers, in order. */
const popovers = (html: string) => [...html.matchAll(/<button[^>]*aria-expanded="[^"]*"[^>]*>([^<]*)/g)].map((m) => m[1]);
/** Text of each plain button, in order. */
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);

describe("Optimizer toolbar — rows", () => {
  it("row 1: Score | CP, Solve, Filter, then what each solve asks for and More on the right", () => {
    const [row1] = rows();
    expect(row1).toContain('<div class="flex flex-wrap items-center gap-2">');
    expect(row1).toContain(POPOVER_GROUP);
    expect(popovers(row1)).toEqual(POPOVERS);
    // One group, no nested line: every trigger is a direct popover of the group.
    expect(row1.slice(row1.indexOf(POPOVER_GROUP) + POPOVER_GROUP.length)).not.toContain('<div class="flex items-center gap-2">');
    expect(row1.indexOf(">Filter results<")).toBeLessThan(row1.indexOf(">Stat filters<"));
    expect(buttons(row1).slice(0, 4)).toEqual(["Score", "CP", "Solve", "Filter results"]);
    // Triggers: h-8 (Score | CP, Solve and Filter keep h-9).
    for (const m of row1.matchAll(/<button[^>]*aria-expanded="[^"]*"[^>]*>/g)) expect(m[0]).toContain("h-8 ");
  });

  it("Solve is greyed out with the reason while Build team runs", () => {
    const solve = (html: string) => /<button[^>]*>Solve<\/button>/.exec(html)![0];
    expect(solve(rows()[0])).not.toContain('disabled=""');
    const off = solve(rows(false, INITIAL_FILTERS, "WB is being built")[0]);
    expect(off).toContain('disabled=""');
    expect(off).toContain('title="WB is being built"');
  });

  it("the ✕ of an active filter sits between Filter and the popovers", () => {
    const [row1] = rows(true);
    expect(row1.indexOf(">Filter results<")).toBeLessThan(row1.indexOf('<path d="M4 4l8 8M12 4l-8 8"></path>'));
    expect(row1.indexOf('<path d="M4 4l8 8M12 4l-8 8"></path>')).toBeLessThan(row1.indexOf(">Stat filters<"));
  });

  it("More folded: row 2 is gone, what it holds that is set stays said", () => {
    more = false;
    const html = renderToStaticMarkup(toolbar(false, { ...INITIAL_FILTERS, options: { ...INITIAL_FILTERS.options, reforgeMode: "ascended", onlyMaxed: true, emptySlots: ["helmet"] } }));
    more = true;
    expect(html).not.toContain(">Options<");
    expect(html).toMatch(/data-more-set=""[^>]*>Also set: Reforge \+\d+R\d · Maxed only · Empty slots 1</);
  });

  it("row 2: Options first, then Reforge, Maxed only, Transistone potential, Empty slots, Context, reset filters", () => {
    const [, row2] = rows();
    expect(popovers(row2)).toEqual(["Options", "Ratings", "+15 passives", "Empty slots", "Context"]);
    for (const m of row2.matchAll(/<button[^>]*aria-expanded="[^"]*"[^>]*>/g)) expect(m[0]).toContain("h-8 ");
    const order = [">Options<", ">Reforge<", "Maxed only", "Transistone potential", ">Empty slots<", ">Context<", ">Reset filters<"].map((t) => row2.indexOf(t));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(buttons(row2).at(-1)).toBe("Reset filters");
  });
});

describe("Optimizer toolbar — Unique gear and +15 passives counts", () => {
  /** The badge right after a trigger's label, null without one. */
  const badge = (html: string, label: string) =>
    html.match(new RegExp(`>${label.replace(/[+]/g, "\\+")}(?:<span[^>]*>(\\d+)</span>)?`))?.[1] ?? null;

  it("Unique gear counts the main stats and pieces of its three slots; +15 passives the picks of every group", () => {
    const filters: SolverFilters = {
      ...INITIAL_FILTERS,
      mainPicks: { weapon: { atkPct: true } },
      mainExcludes: { talisman: { defPct: true } },
      weaponEffectPicks: { "1001": "required" },
      accessoryEffectPicks: { "2001": "excluded", "2002": "required" },
      talismanEffectPicks: { "3001": "preferred", "3002": "required", "3003": "excluded" },
      passivePicks: {
        weapon: { "Increased DMG within Dimensional Singularity": { state: "required", minGrade: "A" } },
        accessory: {},
        armor: { "Reduced DMG Taken vs Fire": { state: "excluded", minGrade: "C" }, "Reduced DMG Taken from targets": { state: "required", minGrade: "C" } },
      },
    };
    const [row1, row2] = rows(false, filters);
    // 2 main stats + 6 pieces (no catalog: each key counts once).
    expect(badge(row1, "Unique gear")).toBe("8");
    expect(badge(row2, "+15 passives")).toBe("3");
    const empty = rows().join("");
    for (const label of ["Unique gear", "+15 passives"]) expect(badge(empty, label)).toBeNull();
  });

  it("Empty slots counts the slots and « Gems »", () => {
    const count = (options: Partial<SolverFilters["options"]>) =>
      badge(rows(false, { ...INITIAL_FILTERS, options: { ...INITIAL_FILTERS.options, ...options } })[1], "Empty slots");
    expect([count({}), count({ noGems: true }), count({ noGems: true, emptySlots: ["helmet"] })]).toEqual([null, "1", "2"]);
  });
});
