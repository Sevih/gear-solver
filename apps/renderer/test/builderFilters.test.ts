import { describe, expect, it } from "vitest";
import {
  INITIAL_FILTERS,
  buildSolveFilters,
  solverFiltersReducer,
  type SetChipReach,
  type SolverFilters,
} from "../src/lib/solver/builderFilters.js";
import type { RecoFilterPatch } from "../src/lib/reco/translateReco.js";
import { cloneFilters } from "../src/lib/storage/heroFilters.js";

const FULL_REACH: SetChipReach = { has2pc: true, has4pc: true, canForm2pc: true, canForm4pc: true };

const patch = (over: Partial<RecoFilterPatch> = {}): RecoFilterPatch => ({
  mainPicks: {},
  weaponEffectPicks: {},
  accessoryEffectPicks: {},
  talismanEffectPicks: {},
  setPlans: [],
  priority: {},
  ...over,
});

describe("solverFiltersReducer — mergePreset", () => {
  it("a set excluded by the user then required by the reco is no longer excluded", () => {
    const state: SolverFilters = { ...INITIAL_FILTERS, excludedSets: ["A", "X"] };
    const next = solverFiltersReducer(state, {
      type: "mergePreset",
      patch: patch({ setPlans: [[{ setId: "A", count: 4 }], [{ setId: "B", count: 2 }]] }),
    });
    expect(next.setPlans).toEqual([[{ setId: "A", count: 4 }], [{ setId: "B", count: 2 }]]);
    // X isn't in any plan → the user's exclusion stays.
    expect(next.excludedSets).toEqual(["X"]);
  });

  it("keeps the main picks of slots the reco doesn't specify, overlays the others", () => {
    const state: SolverFilters = {
      ...INITIAL_FILTERS,
      mainPicks: { talisman: { atk_pct: true }, weapon: { def_pct: true } },
    };
    const next = solverFiltersReducer(state, {
      type: "mergePreset",
      patch: patch({ mainPicks: { weapon: { chc: true } } }),
    });
    expect(next.mainPicks).toEqual({ talisman: { atk_pct: true }, weapon: { chc: true } });
  });

  it("a reco without set plans leaves one empty plan and every exclusion", () => {
    const state: SolverFilters = { ...INITIAL_FILTERS, excludedSets: ["X"] };
    const next = solverFiltersReducer(state, { type: "mergePreset", patch: patch() });
    expect(next.setPlans).toEqual([[]]);
    expect(next.excludedSets).toEqual(["X"]);
  });
});

describe("solverFiltersReducer — Chaos picks", () => {
  const chaos = { reactor: [["atkPct"]], module: ["UO_MODULE_ATTACKER_01"] };

  it("a reco sets them, a reco without them clears them", () => {
    const withChaos = solverFiltersReducer(INITIAL_FILTERS, { type: "mergePreset", patch: patch({ chaos }) });
    expect(withChaos.chaos).toEqual(chaos);
    const without = solverFiltersReducer(withChaos, { type: "mergePreset", patch: patch() });
    expect(without.chaos).toBeUndefined();
  });

  it("clearChaos drops them, and the solve filters carry them only when set", () => {
    const set: SolverFilters = { ...INITIAL_FILTERS, chaos };
    expect(buildSolveFilters(set).chaos).toEqual(chaos);
    const cleared = solverFiltersReducer(set, { type: "clearChaos" });
    expect("chaos" in cleared).toBe(false);
    expect("chaos" in buildSolveFilters(cleared)).toBe(false);
  });

  it("edited by hand without a reco: reactor lines and module effects in order, empty → none", () => {
    const line = (s: SolverFilters, token: string) => solverFiltersReducer(s, { type: "toggleChaosReactorLine", token });
    const mod = (s: SolverFilters, effect: string) => solverFiltersReducer(s, { type: "toggleChaosModule", effect });

    // A line ticked goes last, one tier each: the order is the weight.
    let s = line(INITIAL_FILTERS, "atkPct");
    s = line(s, "critDmg");
    s = line(s, "dmgUp@elem");
    expect(s.chaos).toEqual({ reactor: [["atkPct"], ["critDmg"], ["dmgUp@elem"]], module: [] });
    expect(buildSolveFilters(s).chaos).toEqual(s.chaos);
    // Dragged: the new order, one line per tier.
    s = solverFiltersReducer(s, { type: "setChaosReactorOrder", tokens: ["dmgUp@elem", "atkPct", "critDmg"] });
    expect(s.chaos?.reactor).toEqual([["dmgUp@elem"], ["atkPct"], ["critDmg"]]);
    // Unticked: out, the others keep their order. An unknown token is never kept.
    s = line(s, "atkPct");
    expect(s.chaos?.reactor).toEqual([["dmgUp@elem"], ["critDmg"]]);
    expect(line(s, "speed").chaos?.reactor).toEqual(s.chaos?.reactor);

    s = mod(s, "UO_MODULE_ATTACKER_02");
    s = mod(s, "UO_MODULE_ATTACKER_01");
    expect(s.chaos?.module).toEqual(["UO_MODULE_ATTACKER_02", "UO_MODULE_ATTACKER_01"]);
    s = solverFiltersReducer(s, { type: "setChaosModuleOrder", effects: ["UO_MODULE_ATTACKER_01", "UO_MODULE_ATTACKER_02"] });
    expect(s.chaos?.module).toEqual(["UO_MODULE_ATTACKER_01", "UO_MODULE_ATTACKER_02"]);
    s = mod(s, "UO_MODULE_ATTACKER_02");
    expect(s.chaos?.module).toEqual(["UO_MODULE_ATTACKER_01"]);

    for (const t of ["dmgUp@elem", "critDmg"]) s = line(s, t);
    s = mod(s, "UO_MODULE_ATTACKER_01");
    expect("chaos" in s).toBe(false);
  });

  it("a hand edit keeps what a reco set; ticking a line keeps the reco's tiers", () => {
    const grouped = { reactor: [["atkPct", "critDmg"]], module: ["UO_MODULE_ATTACKER_01"] };
    const fromReco = solverFiltersReducer(INITIAL_FILTERS, { type: "mergePreset", patch: patch({ chaos: grouped }) });
    const edited = solverFiltersReducer(fromReco, { type: "toggleChaosReactorLine", token: "hpPct" });
    expect(edited.chaos).toEqual({ reactor: [["atkPct", "critDmg"], ["hpPct"]], module: ["UO_MODULE_ATTACKER_01"] });
  });

  it("setChaos (the Chaos panel's Load reco) replaces the Chaos part only", () => {
    const set = solverFiltersReducer({ ...INITIAL_FILTERS, priority: { atk: 3 } }, { type: "setChaos", chaos });
    expect(set.chaos).toEqual(chaos);
    expect(set.priority).toEqual({ atk: 3 });
    expect("chaos" in solverFiltersReducer(set, { type: "setChaos", chaos: undefined })).toBe(false);
  });
});

describe("solverFiltersReducer — cycleSetInPlan", () => {
  const cycle = (s: SolverFilters, setId: string, reach: SetChipReach = FULL_REACH) =>
    solverFiltersReducer(s, { type: "cycleSetInPlan", planIdx: 0, setId, reach });

  it("cycles 0 → 2 → 4 → 0", () => {
    const s1 = cycle(INITIAL_FILTERS, "A");
    expect(s1.setPlans).toEqual([[{ setId: "A", count: 2 }]]);
    const s2 = cycle(s1, "A");
    expect(s2.setPlans).toEqual([[{ setId: "A", count: 4 }]]);
    const s3 = cycle(s2, "A");
    expect(s3.setPlans).toEqual([[]]);
  });

  it("skips a step the inventory can't form", () => {
    const only4: SetChipReach = { ...FULL_REACH, has2pc: false };
    expect(cycle(INITIAL_FILTERS, "A", only4).setPlans).toEqual([[{ setId: "A", count: 4 }]]);
    const only2: SetChipReach = { ...FULL_REACH, canForm4pc: false };
    const s1 = cycle(INITIAL_FILTERS, "A", only2);
    expect(s1.setPlans).toEqual([[{ setId: "A", count: 2 }]]);
    expect(cycle(s1, "A", only2).setPlans).toEqual([[]]);
  });

  it("skips a step that would overflow the 4 armor slots", () => {
    const twoSets = cycle(cycle(INITIAL_FILTERS, "A"), "B");
    expect(twoSets.setPlans).toEqual([[{ setId: "A", count: 2 }, { setId: "B", count: 2 }]]);
    // A + B already use the 4 slots: C stays off, A can't go 4pc (→ off).
    expect(cycle(twoSets, "C").setPlans).toEqual(twoSets.setPlans);
    expect(cycle(twoSets, "A").setPlans).toEqual([[{ setId: "B", count: 2 }]]);
  });
});

describe("solverFiltersReducer — resetAll / loadPreset", () => {
  it("resetAll returns the initial filters", () => {
    const dirty: SolverFilters = {
      ...INITIAL_FILTERS,
      topPct: 10,
      excludedSets: ["X"],
      excludedHeroes: new Set(["h1"]),
      statFilters: { atk: { min: 1000 } },
    };
    expect(solverFiltersReducer(dirty, { type: "resetAll", to: INITIAL_FILTERS })).toBe(INITIAL_FILTERS);
  });

  it("loadPreset replaces the whole state", () => {
    const preset: SolverFilters = {
      ...INITIAL_FILTERS,
      topPct: 25,
      setPlans: [[{ setId: "A", count: 4 }]],
      excludedSets: ["X"],
      excludedHeroes: new Set(["h2"]),
      minQuality: "good",
    };
    const state: SolverFilters = { ...INITIAL_FILTERS, topPct: 90, excludedSets: ["Y"] };
    expect(solverFiltersReducer(state, { type: "loadPreset", filters: preset })).toBe(preset);
  });
});

describe("solverFiltersReducer — main exclusions", () => {
  const exclude = (s: SolverFilters, stat: string) =>
    solverFiltersReducer(s, { type: "toggleMainExclude", slot: "talisman", stat });
  const pick = (s: SolverFilters, stat: string) =>
    solverFiltersReducer(s, { type: "toggleMainPick", slot: "talisman", stat });

  it("toggleMainExclude sets then clears the exclusion", () => {
    const s1 = exclude(INITIAL_FILTERS, "atkPct");
    expect(s1.mainExcludes).toEqual({ talisman: { atkPct: true } });
    expect(exclude(s1, "atkPct").mainExcludes).toEqual({ talisman: {} });
  });

  it("excluding an acceptable main clears its acceptance", () => {
    const s1 = exclude(pick(INITIAL_FILTERS, "atkPct"), "atkPct");
    expect(s1.mainPicks.talisman).toEqual({});
    expect(s1.mainExcludes.talisman).toEqual({ atkPct: true });
  });

  it("accepting an excluded main clears its exclusion", () => {
    const s1 = pick(exclude(INITIAL_FILTERS, "atkPct"), "atkPct");
    expect(s1.mainPicks.talisman).toEqual({ atkPct: true });
    expect(s1.mainExcludes.talisman).toEqual({});
  });

  it("other stats and slots are left alone", () => {
    const state: SolverFilters = {
      ...INITIAL_FILTERS,
      mainPicks: { talisman: { hpPct: true }, weapon: { atkPct: true } },
      mainExcludes: { accessory: { pen: true } },
    };
    const s1 = exclude(state, "atkPct");
    expect(s1.mainPicks).toEqual({ talisman: { hpPct: true }, weapon: { atkPct: true } });
    expect(s1.mainExcludes).toEqual({ accessory: { pen: true }, talisman: { atkPct: true } });
  });

  it("a reco overlay keeps the exclusions", () => {
    const state: SolverFilters = { ...INITIAL_FILTERS, mainExcludes: { weapon: { atkPct: true } } };
    const next = solverFiltersReducer(state, { type: "mergePreset", patch: patch({ mainPicks: { weapon: { critDmg: true } } }) });
    expect(next.mainExcludes).toEqual({ weapon: { atkPct: true } });
  });

  it("cloneFilters copies the exclusions; a filter stored without the field gets {}", () => {
    const state: SolverFilters = { ...INITIAL_FILTERS, mainExcludes: { talisman: { atkPct: true } } };
    expect(cloneFilters(state).mainExcludes).toEqual({ talisman: { atkPct: true } });
    const { mainExcludes: _omit, ...legacy } = INITIAL_FILTERS;
    const restored = cloneFilters(legacy as SolverFilters);
    expect(restored.mainExcludes).toEqual({});
    // …and the reducer works on it.
    expect(exclude(restored, "atkPct").mainExcludes).toEqual({ talisman: { atkPct: true } });
  });
});

describe("solverFiltersReducer — +15 passive picks", () => {
  const DS = "Increased DMG within Dimensional Singularity";
  const cycle = (s: SolverFilters, group: "weapon" | "accessory" | "armor" = "weapon") =>
    solverFiltersReducer(s, { type: "cyclePassivePick", group, family: DS });

  it("starts empty in the three groups", () => {
    expect(INITIAL_FILTERS.passivePicks).toEqual({ weapon: {}, accessory: {}, armor: {} });
  });

  it("cycles off → required at C → excluded → off", () => {
    const s1 = cycle(INITIAL_FILTERS);
    expect(s1.passivePicks.weapon).toEqual({ [DS]: { state: "required", minGrade: "C" } });
    const s2 = cycle(s1);
    expect(s2.passivePicks.weapon).toEqual({ [DS]: { state: "excluded", minGrade: "C" } });
    expect(cycle(s2).passivePicks.weapon).toEqual({});
    // The other groups are left alone, the initial state untouched.
    expect(s1.passivePicks.armor).toEqual({});
    expect(INITIAL_FILTERS.passivePicks.weapon).toEqual({});
  });

  it("setPassiveMinGrade sets a required family's grade, no-op otherwise; a cycle back resets it to C", () => {
    const req = cycle(INITIAL_FILTERS, "armor");
    const graded = solverFiltersReducer(req, { type: "setPassiveMinGrade", group: "armor", family: DS, grade: "A" });
    expect(graded.passivePicks.armor[DS]).toEqual({ state: "required", minGrade: "A" });
    const excluded = cycle(graded, "armor");
    expect(excluded.passivePicks.armor[DS]).toEqual({ state: "excluded", minGrade: "C" });
    expect(solverFiltersReducer(excluded, { type: "setPassiveMinGrade", group: "armor", family: DS, grade: "S" })).toBe(excluded);
    expect(solverFiltersReducer(INITIAL_FILTERS, { type: "setPassiveMinGrade", group: "weapon", family: DS, grade: "S" })).toBe(INITIAL_FILTERS);
  });

  it("buildSolveFilters passes the picks through; a reco overlay keeps them", () => {
    const graded = solverFiltersReducer(cycle(INITIAL_FILTERS), { type: "setPassiveMinGrade", group: "weapon", family: DS, grade: "S+" });
    expect(buildSolveFilters(graded).passivePicks).toEqual({ weapon: { [DS]: { state: "required", minGrade: "S+" } }, accessory: {}, armor: {} });
    expect(solverFiltersReducer(graded, { type: "mergePreset", patch: patch() }).passivePicks).toBe(graded.passivePicks);
  });

  it("cloneFilters gives a filter stored without the field no pick", () => {
    const { passivePicks: _omit, ...legacy } = INITIAL_FILTERS;
    expect(cloneFilters(legacy as SolverFilters).passivePicks).toEqual({ weapon: {}, accessory: {}, armor: {} });
  });
});
