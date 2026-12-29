// Gear › Pieces › Sort out (rules settled by sevih, 29/12): the group and the
// reason of each Chaos reactor and module, on made-up pieces.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GearPiece } from "@gear-solver/core";
import { toUiPiece, type UiPiece } from "../src/design/adapter.js";
import { isOffered, sortOut, type SortedPiece } from "../src/lib/inventory/sortOut.js";
import { SortOutView, type SortOutViewProps } from "../src/screens/inventory/SortOutView.js";

const base = { itemId: 1, setId: null, armorSetId: null, star: 6, breakthrough: 0, reforgeCount: 0, enhanceLevel: 0, singularityLevel: 0, ascended: false, locked: false, equippedBy: null, subs: [] };
const SSS = 1, S = 3, A = 6, B = 7, C = 8, D = 9, E = 10;
type Over = Partial<UiPiece> & { legendary?: boolean };
const ui = (g: object, { legendary, ...over }: Over): UiPiece => ({ ...toUiPiece({ ...base, ...g, rarity: legendary ? "unique" : "rare" } as unknown as GearPiece), uses: [], ...over });
const reactor = (uid: string, lines: Record<string, number | undefined>, over: Over = {}): UiPiece => ui({
  uid, slot: "chaosReactor", name: `R${uid}`, classLimit: null,
  main: Object.entries(lines).map(([stat, chaosGrade]) => ({ stat, value: 1, percent: true, source: "option", ...(chaosGrade ? { chaosGrade } : {}) })),
}, over);
const module = (uid: string, effect: string | null, grade: number | undefined, over: Over = {}): UiPiece => ui({
  uid, slot: "chaosModule", name: `M${uid}`, classLimit: null, main: [], chaosEffect: effect ? { effect, desc: `Effect ${effect}`, combatOnly: true, ...(grade ? { grade } : {}) } : null,
}, { classLimit: "Mage", ...over });

const EFFECTS = ["M1", "M2", "M3", "M4"];
const names = { effectsOf: (c: string) => (c === "Mage" ? EFFECTS.map((effect) => ({ effect, text: `Effect ${effect}` })) : []), heroName: (uid: string) => (uid === "h1" ? "Ame" : null) };
const sorted = (pieces: UiPiece[]) => { const s = sortOut(pieces, names)!; return new Map([...s.reactors, ...s.modules].map((r) => [r.piece.id, r])); };
const groupsOf = (pieces: UiPiece[]) => Object.fromEntries([...sorted(pieces)].map(([id, r]) => [id, r.group]));
const ids = (r: SortedPiece | undefined) => r?.better.map((b) => b.id);

describe("Reactors", () => {
  it("outclassed by a free one with the same lines, as good or better, which is named", () => {
    const all = sorted([reactor("1", { atkPct: B, defPct: D }), reactor("2", { atkPct: A, defPct: C, hpPct: E }), reactor("3", { atkPct: SSS })]);
    expect(all.get("1")).toMatchObject({ group: "outclassed", reason: "Outclassed: a free Reactor has the same lines, at the same rank or better." });
    expect(ids(all.get("1"))).toEqual(["2"]);
    expect(all.get("2")!.reason).toBe("Keep: no free Reactor is as good on the same lines.");
  });

  it("of two the same, one stays", () => {
    expect(groupsOf([reactor("1", { atkPct: A }), reactor("2", { atkPct: A })])).toEqual({ 1: "keep", 2: "outclassed" });
  });

  it("a better one in use doesn't count, nor a Legendary one to reroll", () => {
    const x = reactor("1", { atkPct: C, defPct: C });
    const used = sorted([x, reactor("2", { atkPct: S, defPct: S }, { locked: true })]);
    expect(used.get("1")).toMatchObject({ group: "keep", reason: "Keep: only a Reactor in use is better." });
    const weak = sorted([x, reactor("2", { atkPct: C, defPct: C }, { legendary: true })]);
    expect([weak.get("1")!.group, weak.get("2")!.group]).toEqual(["keep", "reroll"]);
    expect(weak.get("1")!.reason).toBe("Keep: only a Reactor to reroll is as good on the same lines.");
    // A Legendary one that stays does.
    expect(groupsOf([x, reactor("2", { atkPct: B, defPct: C }, { legendary: true })])).toEqual({ 1: "outclassed", 2: "keep" });
  });

  it("weak: every line D or E, Epic only; a Legendary with every line C or lower is to reroll", () => {
    expect(groupsOf([
      reactor("1", { atkPct: D, eff: E }), reactor("2", { defPct: D, effRes: C }),
      reactor("3", { hpPct: D, critDmg: C }, { legendary: true }), reactor("4", { dmgUp: E, dmgReduce: B }, { legendary: true }),
    ])).toEqual({ 1: "weak", 2: "keep", 3: "reroll", 4: "keep" });
  });

  it("a Legendary one is never offered, even outclassed", () => {
    const r = sorted([reactor("1", { atkPct: B }, { legendary: true }), reactor("2", { atkPct: A })]).get("1")!;
    expect(r).toMatchObject({ group: "keep", reason: "Keep: Legendary, its lines can be rerolled." });
  });

  it("an unread line or rank: kept, and outclasses nothing", () => {
    expect(groupsOf([reactor("1", { atkPct: undefined }), reactor("2", { atkPct: E, defPct: undefined }), reactor("3", {}), reactor("4", { atkPct: C })]))
      .toEqual({ 1: "keep", 2: "keep", 3: "keep", 4: "keep" });
  });
});

describe("Protected", () => {
  it("worn, locked, used or holding an Astral Prism, whatever the rolls, and says which", () => {
    const why = (over: Over) => { const r = sorted([reactor("1", { atkPct: E }, over)]).get("1")!; expect(r.group).toBe("protected"); return r.reason; };
    expect(why({ status: "equipped", equippedBy: "h1" })).toBe("Protected: worn by Ame.");
    expect(why({ locked: true, uses: ["Preset #3 Boss", "Team A"] })).toBe("Protected: locked; in Preset #3 Boss, Team A.");
    expect(why({ prisms: [{ icon: null, title: "x" }] })).toBe("Protected: holds an Astral Prism.");
  });

  it("nothing is sorted while the uses of one piece aren't known", () => {
    const { uses: _uses, ...unread } = reactor("1", { atkPct: E });
    expect(sortOut([unread, reactor("2", { atkPct: E })], names)).toBeNull();
  });
});

describe("Modules", () => {
  /** Two of each effect at C or better, so the class is short of nothing. */
  const full = EFFECTS.flatMap((e, i) => [module(`${i}1`, e, C), module(`${i}2`, e, C)]);

  it("extra from the third on: best rank, then in use, then Legendary, then the oldest", () => {
    const all = sorted([...full, module("90", "M1", A), module("91", "M1", D, { locked: true }), module("92", "M1", C, { legendary: true }), module("93", "M1", D)]);
    const m1 = [...all.values()].filter((r) => r.piece.chaos!.effect === "M1").map((r) => [r.piece.id, r.group]);
    expect(m1).toEqual([["90", "keep"], ["92", "keep"], ["01", "extra"], ["02", "extra"], ["91", "protected"], ["93", "extra"]]);
    expect(all.get("93")).toMatchObject({ reason: "Extra: you have 5 others with this effect, as good or better." });
    expect(ids(all.get("93"))).toEqual(["90", "92", "01", "02", "91"]);
    expect(all.get("90")!.reason).toBe("Keep: one of your 2 best with this effect.");
  });

  it("another class or another effect is not a copy", () => {
    expect(groupsOf([module("1", "M1", E), module("2", "M1", E), module("3", "M1", E, { classLimit: "Striker" }), module("4", "M2", E)]))
      .toEqual({ 1: "keep", 2: "keep", 3: "keep", 4: "keep" });
  });

  it("Legendary extras are kept to reroll, the worst first, as many as the class is short of", () => {
    const rich = [...full.filter((p) => !["31", "32", "21"].includes(p.id)), module("80", "M4", D)];
    const leg = [module("91", "M1", D, { legendary: true }), module("92", "M1", E, { legendary: true }), module("93", "M2", E, { legendary: true }), module("94", "M2", D, { legendary: true })];
    const all = sorted([...rich, ...leg]);
    // Short of one M3 and two M4 (a D doesn't count).
    expect(leg.map((p) => all.get(p.id)!.group)).toEqual(["extra", "reroll", "reroll", "reroll"]);
    expect([...all.values()].filter((r) => r.group === "reroll").map((r) => r.reason).sort()).toEqual([
      "To reroll: Mage has no “Effect M4” at rank C or better.",
      "To reroll: Mage is short of a second “Effect M3” at rank C or better.",
      "To reroll: Mage is short of a second “Effect M4” at rank C or better.",
    ]);
  });

  it("three of an effect don't make up for another; short of nothing, a Legendary one is extra", () => {
    const extra = module("91", "M1", E, { legendary: true });
    expect(groupsOf([...full, extra])["91"]).toBe("extra");
    expect(groupsOf([...full.slice(0, 6), module("88", "M1", C), extra])["91"]).toBe("reroll");
  });

  it("an unread effect or rank is kept; so is a Legendary extra when the class's effects aren't known", () => {
    expect(groupsOf([module("1", null, undefined), module("2", "M1", undefined)])).toEqual({ 1: "keep", 2: "keep" });
    const s = ["1", "2", "3"].map((id) => module(id, "S1", C, { classLimit: "Striker", legendary: true }));
    expect(groupsOf(s)).toEqual({ 1: "keep", 2: "keep", 3: "keep" });
  });
});

describe("the tab", () => {
  const draw = (over: Partial<SortOutViewProps> = {}) => renderToStaticMarkup(createElement(SortOutView, {
    sorted: sortOut([reactor("1", { atkPct: E }), reactor("2", { atkPct: A }, { locked: true })], names), unread: "not read", kind: "reactors", onKind: () => {},
    selection: new Set<string>(), onToggleSelect: () => {}, onSelectMany: () => {}, selectedId: null, onShow: () => {}, ...over,
  }));

  it("a box on a free piece only, none ticked; the groups in order", () => {
    const html = draw();
    expect(html.match(/type="checkbox"/g)).toHaveLength(1);
    expect(html).not.toContain("checked");
    expect(html.indexOf('data-sort-group="weak"')).toBeLessThan(html.indexOf('data-sort-group="protected"'));
    expect(draw({ selection: new Set(["1"]) })).toContain("checked");
  });

  it("says why when nothing can be sorted", () => {
    expect(draw({ sorted: null })).toBe('<p role="alert" class="py-3 text-[12px] text-amber-200">not read</p>');
  });

  it("lineups never read: an alert first, with the modes and the screens to open; the sort goes on", () => {
    expect(draw()).not.toContain('role="alert"');
    const html = draw({ lineupsNeverRead: ["World Boss", "Guild Raid"] });
    expect(html.indexOf('role="alert"')).toBeLessThan(html.indexOf("Reactors"));
    const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(text).toContain("a piece you use there can be offered here");
    expect(text).toContain("World Boss : the World Boss screen Guild Raid : the Guild Raid&#x27;s team screen");
    expect(html).toContain("data-sort-group");
  });

  it("Outclassed, Weak and Extra only are offered", () => {
    expect((["outclassed", "weak", "extra", "reroll", "keep", "protected"] as const).filter(isOffered)).toEqual(["outclassed", "weak", "extra"]);
  });
});
