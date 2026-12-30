// « Change what it requires » (sevih, 29/12): the preset at hand solved again
// with filters changed in the window, without leaving the pass.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GearPiece, Inventory } from "@gear-solver/core";
import { filterDefaults, type SolverFilters } from "../src/lib/solver/builderFilters.js";
import type { SolveBuild } from "../src/lib/solver/types.js";
import type { PresetEvalContext } from "../src/lib/presets/evaluate.js";
import type { PresetRow } from "../src/lib/presets/presetRows.js";
import { chcFloorFilters, runPresetsReoptimize, type ReoptimizeOutcome, type ReoptimizePass, type ReoptimizeTarget } from "../src/lib/presets/reoptimize.js";
import { createDecisionGate } from "../src/lib/presets/reoptimizeGate.js";
import { ReoptimizeEdit } from "../src/screens/presets/ReoptimizeEdit.js";
import { ReoptimizeWindow, type ReoptimizeHook } from "../src/screens/presets/ReoptimizeWindow.js";
import { GAME, INV } from "./abfInventory.js";

const piece = (uid: string, slot: string) => ({ uid, slot, itemId: 1, name: null, main: [], subs: [] }) as unknown as GearPiece;
const build = (uid: string): SolveBuild => ({
  pieceUids: [uid, "", "", "", "", "", "", ""], gemAllocation: { talisman: [], ee: [] },
  finalStats: {} as SolveBuild["finalStats"], ratings: {} as SolveBuild["ratings"], score: 1, cp: null, upg: 0,
});
const wanting = (weapon: string, over: Partial<SolverFilters> = {}): SolverFilters =>
  ({ ...filterDefaults("disable", false), priority: { spd: 1 }, weaponEffectPicks: { [weapon]: "required" }, ...over });
const target: ReoptimizeTarget = { presetNum: 1, presetName: "Dianne", heroUid: "a", rule: "dmg", kept: true };
const weaponOf = (f: SolverFilters) => Object.keys(f.weaponEffectPicks)[0]!;

function run(over: Partial<ReoptimizePass>) {
  const solved: SolverFilters[] = [];
  return runPresetsReoptimize({
    targets: [target], excluded: new Set(), presetPieces: new Map([[1, [piece("w1", "weapon")]]]),
    filtersOf: async (_t, edited) => { const f = edited ?? wanting("own"); return { filters: f, asked: f }; },
    solve: async (req) => { solved.push(req.filters); return { build: build(`w-${weaponOf(req.filters)}`), reason: null }; },
    decide: () => "skip", shouldStop: () => false, ...over,
  }).then((records) => ({ records, solved }));
}

describe("the pass", () => {
  it("solves the same preset again with the changed filters, then goes on; its own ones come back on null", async () => {
    const seen: ReoptimizeOutcome[] = [];
    const started: number[] = [];
    const answers = [{ retry: wanting("other") }, { retry: null }, { retry: wanting("other") }, "apply" as const, "skip" as const];
    const { records, solved } = await run({
      targets: [target, { ...target, presetNum: 2, heroUid: "b" }],
      decide: (o) => { seen.push(o); return answers.shift()!; }, onStart: (t) => started.push(t.presetNum),
    });
    expect(solved.map(weaponOf)).toEqual(["own", "other", "own", "other", "own"]);
    expect(seen.map((o) => o.edited ?? false)).toEqual([false, true, false, true, false]);
    expect(started).toEqual([1, 1, 1, 1, 2]);
    expect(records.map((r) => [r.presetNum, r.decision, r.build!.pieceUids[0]])).toEqual([[1, "apply", "w-other"], [2, "skip", "w-own"]]);
    expect(weaponOf(records[0]!.asked!)).toBe("other");
  });

  it("the outfit asked for shows even when it does worse than today's: no search without the minimums", async () => {
    const { records, solved } = await run({
      filtersOf: async (_t, edited) => { const f = edited ?? wanting("own", { statFilters: { spd: { min: 200 } } }); return { filters: f, asked: f }; },
      judge: () => ({ better: false, missed: [] }),
      decide: (o) => (o.edited ? "apply" : { retry: wanting("other", { statFilters: { spd: { min: 200 } } }) }),
    });
    expect(solved.map((f) => [weaponOf(f), f.statFilters.spd?.min])).toEqual([["own", 200], ["own", undefined], ["other", 200]]);
    expect(records[0]!.build!.pieceUids[0]).toBe("w-other");
  });

  it("nothing keeps 100 % CHC with them: solved without the floor, and said", async () => {
    const { records } = await run({
      filtersOf: async (_t, edited) => { const f = edited ?? wanting("own"); return { filters: f, floored: chcFloorFilters(f, 100, false)!, asked: f }; },
      solve: async (req) => (weaponOf(req.filters) === "other" && req.filters.statFilters.critRate?.min === 100
        ? { build: null, reason: "No result" } : { build: build(`w-${weaponOf(req.filters)}`), reason: null }),
      decide: (o) => (o.edited ? "apply" : { retry: wanting("other") }),
    });
    expect(records[0]).toMatchObject({ chcDropped: true, decision: "apply" });
  });

  it("stopped while it solves again: no decision for it", async () => {
    let stop = false;
    const { records } = await run({
      decide: () => ({ retry: wanting("other") }), shouldStop: () => stop,
      solve: async (req) => { stop = weaponOf(req.filters) === "other"; return { build: build("x"), reason: null }; },
    });
    expect(records).toEqual([]);
  });

  it("the gate hands the filters over, once", async () => {
    const gate = createDecisionGate(() => {});
    const f = wanting("other");
    const answer = gate.ask({} as ReoptimizeOutcome, 0, () => { throw new Error("not on a retry"); });
    expect([gate.retry(f), gate.retry(f)]).toEqual([true, false]);
    expect(await answer).toEqual({ retry: f });
  });
});

describe("the window", () => {
  const inventory = { gear: [piece("w1", "weapon"), piece("w2", "weapon")], characters: [], presets: [] } as unknown as Inventory;
  const row = { preset: { num: 1, name: "Dianne" }, presentPieces: [inventory.gear[0]], pieces: [], chaosPieces: [], wearerUids: [], missingCount: 0, sharedCount: 0, empty: false } as unknown as PresetRow;
  const ctx = { inventory, game: null, heroes: new Map(), savedBuilds: {} } as PresetEvalContext;
  const render = (over: Partial<ReoptimizeOutcome>, keepFilters = true, ownOrder = false) => renderToStaticMarkup(createElement(ReoptimizeWindow, {
    game: null, ownOrder, hero: () => null,
    hook: {
      runId: 1, blocked: null, onStart: () => {}, onApply: () => {}, onSkip: () => {}, onStop: () => {}, onClose: () => {}, onRetry: () => {}, onKeepFilters: () => {},
      pass: { targets: [target], index: 0, phase: "deciding", current: { ...target, priority: {}, build: build("w2"), reason: null, lost: [], sameHero: false, ...over }, records: [], queued: [], stopping: false, keepFilters, rows: [row], ctx },
    } satisfies ReoptimizeHook,
  }));

  it("an order that isn't the presets' own is said", () => {
    expect(render({}, true, true)).toContain("Your own order, not the presets");
    expect(render({})).not.toContain("data-own-order");
  });

  it("a module without the effect asked for is said (R-600)", () => {
    const note = "No free module has the effect asked for: another one was taken";
    expect(render({ build: { ...build("w2"), moduleMissed: "other" } })).toContain(note);
    expect(render({})).not.toContain(note);
  });

  it("a reco that couldn't be loaded is said on the preset (R-610)", () => {
    const note = "reco couldn&#x27;t be loaded: solved from its current pieces alone";
    expect(render({ recoFailed: true })).toContain(note);
    expect(render({})).not.toContain(note);
  });

  it("the button on a solved preset, with or without an outfit; not on one that wasn't solved", () => {
    expect(render({ asked: wanting("own") })).toContain("Change what it requires…");
    expect(render({ asked: wanting("own"), build: null, reason: "No result" })).toContain("Change what it requires…");
    expect(render({ sameHero: true, build: null })).not.toContain("Change what it requires…");
  });

  it("solved with changed filters: said, « Your filters » gone, keeping them is asked, on unless unticked", () => {
    const html = render({ asked: wanting("other"), edited: true });
    expect(html).toContain("data-reoptimize-edited");
    expect(html).not.toContain("data-reoptimize-kept");
    expect(html).toContain("Back to its own filters");
    expect(html).toMatch(/<input type="checkbox"[^>]*checked[^>]*>\s*On Apply, keep these filters/);
    expect(render({ asked: wanting("other"), edited: true }, false)).toMatch(/<input type="checkbox"(?![^>]*checked)[^>]*>\s*On Apply, keep these filters/);
    expect(render({ asked: wanting("own") })).not.toContain("On Apply, keep these filters");
  });
});

describe("the reactor and the module, before and after", () => {
  const chaos = (uid: string, slot: string, over: object) => ({ ...piece(uid, slot), rarity: "unique", star: 6, ...over }) as unknown as GearPiece;
  const module = (uid: string, desc: string, grade: number, prisms = 0) => chaos(uid, "chaosModule", {
    chaosEffect: { effect: "UO", desc, combatOnly: true, grade },
    ...(prisms ? { prisms: Array.from({ length: prisms }, () => ({ itemId: 1, stat: "atkPct", value: 5, percent: true, level: 1, content: "BT_STAT_SINGULARITY" })) } : {}),
  });
  /** The window on a preset with `today`, `next` proposed instead. */
  const draw = (today: GearPiece[], next: GearPiece, over: Partial<ReoptimizeOutcome> = {}) => {
    const gear = [piece("w1", "weapon"), ...today, next];
    const inventory = { gear, characters: [], presets: [] } as unknown as Inventory;
    const row = { preset: { num: 1, name: "Dianne" }, presentPieces: [gear[0]], pieces: [], chaosPieces: today.map((g) => ({ piece: g })), wearerUids: [], missingCount: 0, sharedCount: 0, empty: false } as unknown as PresetRow;
    return renderToStaticMarkup(createElement(ReoptimizeWindow, {
      game: null, hero: () => null,
      hook: {
        runId: 1, blocked: null, onStart: () => {}, onApply: () => {}, onSkip: () => {}, onStop: () => {}, onClose: () => {},
        pass: { targets: [target], index: 0, phase: "deciding", current: { ...target, priority: {}, build: { ...build("w1"), chaosUids: [next.uid] }, reason: null, lost: [], sameHero: false, ...over }, records: [], queued: [], stopping: false, keepFilters: true, rows: [row], ctx: { inventory, game: null, heroes: new Map(), savedBuilds: {} } as PresetEvalContext },
      } satisfies ReoptimizeHook,
    })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replaceAll("&#x27;", "'");
  };
  const MOVE = /Today's Module holds [^.]*\./;

  it("each with its rank and what it does, « None » on an empty slot", () => {
    const reactor = chaos("r1", "chaosReactor", { main: [{ stat: "atkPct", value: 14, percent: true, source: "option", chaosGrade: 4 }] });
    const text = draw([reactor, module("m1", "Old effect", 8)], module("m2", "New effect", 1));
    expect(text).toContain("Reactor AAA Attack +14% Module C Old effect");
    expect(text).toContain("Reactor None Module SSS New effect");
    expect(text).not.toMatch(MOVE);
  });

  it("the Astral Prisms of today's module are said, once, to move onto the new one", () => {
    const next = module("m2", "New effect", 1);
    expect(draw([module("m1", "Old effect", 5, 3)], next).match(new RegExp(MOVE, "g"))).toEqual(["Today's Module holds 3 Astral Prisms: move them to this one in the game."]);
    expect(draw([module("m1", "Old effect", 5, 1)], next)).toContain("holds 1 Astral Prism: move it to this one");
    // The new one has as many; the same module stays; an earlier preset took it.
    expect(draw([module("m1", "Old effect", 5, 3)], module("m2", "New effect", 1, 3))).not.toMatch(MOVE);
    const kept = module("m1", "Old effect", 5, 3);
    expect(draw([kept], kept)).not.toMatch(MOVE);
    expect(draw([module("m1", "Old effect", 5, 3)], next, { lost: [{ uid: "m1", by: "Boss" }] })).not.toMatch(MOVE);
  });
});

describe("the editor", () => {
  const html = (base: SolverFilters) => renderToStaticMarkup(createElement(ReoptimizeEdit, { base, heroUid: "H", inventory: INV, game: GAME, onSolve: () => {}, onCancel: () => {} }));
  it("opens on the preset's weapon, accessory and Talisman, the sets beside, and never writes to what it was given", () => {
    const base = wanting("own");
    const before = JSON.stringify(base);
    const out = html(base);
    for (const text of ["Unique gear", "Weapon", "Accessory", "Talisman", ">Sets<", ">Solve again<", ">Cancel<"]) expect(out).toContain(text);
    expect(JSON.stringify(base)).toBe(before);
  });
});
