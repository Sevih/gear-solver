/**
 * Solver regression tests — the load-bearing math the hot loop relies on.
 *
 * Why these specifically:
 *  - `allocateGems`' delta + the `gemOverride` path in `aggregateGearBuckets`
 *    is the perf-critical optimization that replaced per-combo
 *    `resolveStat × 10 gems × N combos`. A silent regression here would
 *    inflate stats vs in-game without crashing.
 *  - `computeCheapRatings` is keyed off `FinalStats.crc/chd` being in
 *    DISPLAY percent form (35 = 35%). Drift between display and decimal
 *    would silently 100x the rating values.
 *  - `STAT_TO_PRIORITY` mapping engine→user keys: without it, half the
 *    priority panel doesn't influence ranking (rolls with `critRate` key
 *    don't see priority `crc`).
 *  - `TopKHeap` keeps the top-K by score; min-heap regression silently
 *    drops better builds in favor of worse ones.
 */
import { describe, expect, it } from "vitest";
import type { GameData, GearPiece, Inventory, RolledStat, StatType } from "@gear-solver/core";
import {
  aggregateGearBuckets, aggregatePrefixBuckets, computeFinalStats, computeFinalStatsFromPrefix,
  computeSetBonuses, type FinalStatsBaseline, type GemOverride, type ScalingMap,
} from "../src/lib/composeBuild.js";
import type { StatScaling } from "@gear-solver/core";
import { collapseTalismanVariants, compareBuilds, maxedFloorOf, meetsMaxedFloor, pieceReforgePlan, projectPieceForReforge, simulateReforges, solveChunk, TopKHeap, type SolveContext } from "../src/lib/solver/engine.js";
import { toUiPiece } from "../src/design/adapter.js";
import type { SolveBuild, SolveFilters, SolveMode, SolveRequest } from "../src/lib/solver/types.js";
import { calcBattlePower, makeCpEvaluator } from "../src/lib/solver/cp.js";
import { teamSolveScope, type SolveScope } from "../src/lib/teams/teamContext.js";
import { allocateGems, buildGemPool, gemSlotsOf, scoreGemPool, type ScoredGem } from "../src/lib/solver/gems.js";
import { computeCheapRatings, computeScore, STAT_NORMS, STAT_TO_PRIORITY } from "../src/lib/solver/ratings.js";

/* ─────────────────────────────────────────────────────────────────────────
 * Test fixtures — minimal GameData covering the gem IDs and option lookups
 * the assertions touch. Real `data/derived/options.json` has 20+k entries;
 * we only need the gem block (15001..15054) for the override math.
 * ───────────────────────────────────────────────────────────────────────── */
const gemOpt = (st: string, ap: string, v: number) => ({ st, ap, v });

const game = {
  options: {
    // ATK% gems (15001..15046, every 9 IDs = next level)
    "15001": gemOpt("ST_ATK", "OAT_RATE", 3),     // Lv1: +0.3% ATK
    "15037": gemOpt("ST_ATK", "OAT_RATE", 24),    // Lv5: +2.4% ATK
    // CHC gems
    "15004": gemOpt("ST_CRITICAL_RATE", "OAT_ADD", 2),   // Lv1: +0.2% CHC
    "15049": gemOpt("ST_CRITICAL_RATE", "OAT_ADD", 30),  // Lv6: +3.0% CHC
    // DMG_BOOST gems
    "15053": gemOpt("ST_DMG_BOOST", "OAT_ADD", 40),      // Lv6: +4.0% DMG+
  },
  equipment: {},
  sets: {},
  equipmentPassives: {},
  multiTierPassives: {},
  gems: {},
  singularityOptions: {},
  eePassives: {},
  characters: {},
  enhance: { enhanceFactor: 0, tierFactor: 0, maxEnhanceLevel: 10,
    singularity: { activation: 0, steps: [] }, expCurves: {} },
  buffs: {},
  expCharacter: [],
  charLevelMax: {},
  codexCurve: [],
  archiveBonus: [],
  trustCharacter: [],
  trustBuffs: [],
} as unknown as GameData;

/** Helper: build a minimal Talisman piece with the given gem IDs socketed.
 *  The parser stores gems in `subs` (resolved by `toRolled` from SubOptionList),
 *  so we mirror that: each gem's resolved (stat, value, percent) becomes a sub. */
function talismanWithGems(gemIds: number[]): GearPiece {
  const subs: RolledStat[] = gemIds.filter((id) => id !== 0).map((id) => {
    const def = (game.options as Record<string, { st: string; ap: string; v: number }>)[String(id)]!;
    const isRate = def.ap === "OAT_RATE";
    // Mirror parse.ts's resolveOption: percent = (rate || addPercent flag).
    // For CHC OAT_ADD, addPercent is true (it's a percent stat), so value/10.
    // For ATK OAT_RATE, isRate=true, value/10.
    // For DMG_BOOST OAT_ADD, addPercent=true, value/10.
    const percent = isRate || def.st === "ST_CRITICAL_RATE" || def.st === "ST_DMG_BOOST";
    const stat = (isRate
      ? (def.st === "ST_ATK" ? "atkPct" : def.st === "ST_CRITICAL_RATE" ? "critRate" : "dmgUp")
      : (def.st === "ST_ATK" ? "atk" : def.st === "ST_CRITICAL_RATE" ? "critRate" : "dmgUp")) as StatType;
    return { stat, value: percent ? def.v / 10 : def.v, percent, ticks: 1, reforgeTicks: 0 };
  });
  return {
    uid: "test-tali", itemId: 10203, slot: "ooparts", setId: null, armorSetId: null,
    rarity: "unique", star: 6, name: "Test Talisman", classLimit: null,
    breakthrough: 0, reforgeCount: 0, enhanceLevel: 5, singularityLevel: 0,
    ascended: false, locked: false, equippedBy: null,
    main: [], subs, gemSlots: gemIds,
  };
}

/* ─────────────────────────────────────────────────────────────────────────
 * GEMS — pool building, scoring, allocation, delta aggregation
 * ───────────────────────────────────────────────────────────────────────── */

/** Default unfiltered gem-pool opts — equivalent to the pre-B3 behavior
 *  (all gear in the inventory contributes regardless of equippedBy). Used
 *  by tests that aren't exercising the eligibility filter itself. */
const ALL_GEMS: Parameters<typeof buildGemPool>[1] = {
  heroUid: "hero-a",
  equippedScope: "all",
  heroPriority: {},
  excludedHeroes: new Set(),
};

describe("buildGemPool", () => {
  it("counts each OptionID across all owned Talisman/EE pieces", () => {
    const inv = {
      gear: [
        talismanWithGems([15001, 15004, 15001, 0, 0]),      // 2× ATK lv1, 1× CHC lv1
        talismanWithGems([15049, 15049, 15053, 0, 0]),      // 2× CHC lv6, 1× DMG+ lv6
        { ...talismanWithGems([15037]), slot: "exclusive" as const, uid: "test-ee" }, // EE: 1× ATK lv5
      ],
      characters: [],
      presets: [],
    } as Inventory;
    const pool = buildGemPool(inv, ALL_GEMS);
    expect(pool.get(15001)).toBe(2);
    expect(pool.get(15004)).toBe(1);
    expect(pool.get(15049)).toBe(2);
    expect(pool.get(15053)).toBe(1);
    expect(pool.get(15037)).toBe(1);
    expect(pool.get(99999)).toBeUndefined(); // not socketed
  });

  it("the bag's gems count, less the copies promised elsewhere (sevih, 30/12)", () => {
    const inv = { gear: [talismanWithGems([15001, 15004])], characters: [], presets: [], looseGems: { 15001: 3, 15053: 2, 15049: 0 } } as Inventory;
    expect(Object.fromEntries(buildGemPool(inv, ALL_GEMS))).toEqual({ 15001: 4, 15004: 1, 15053: 2 });
    expect(Object.fromEntries(buildGemPool(inv, { ...ALL_GEMS, reservedIds: [15053, 15053, 15001] }))).toEqual({ 15001: 3, 15004: 1 });
  });

  it("ignores gemSlots=0 (empty sockets)", () => {
    const inv = {
      gear: [talismanWithGems([0, 0, 0, 0, 0])],
      characters: [],
      presets: [],
    } as Inventory;
    expect(buildGemPool(inv, ALL_GEMS).size).toBe(0);
  });

  it("respects includeEquippedOnOthers — other-hero gems excluded by default", () => {
    // Without the filter, the solver could propose gems that physically
    // require unequipping another hero's Talisman/EE.
    const mine = { ...talismanWithGems([15001, 15004]), uid: "t-mine", equippedBy: "hero-a" };
    const someone = { ...talismanWithGems([15049, 15053]), uid: "t-other", equippedBy: "hero-b" };
    const unequipped = { ...talismanWithGems([15037]), uid: "t-free", equippedBy: null };
    const inv = { gear: [mine, someone, unequipped], characters: [], presets: [] } as Inventory;
    const opts = { heroUid: "hero-a", equippedScope: "none" as const, heroPriority: {}, excludedHeroes: new Set<string>() };
    const pool = buildGemPool(inv, opts);
    expect(pool.get(15001)).toBe(1); // hero-a's own gems
    expect(pool.get(15004)).toBe(1);
    expect(pool.get(15037)).toBe(1); // unequipped gem
    expect(pool.get(15049)).toBeUndefined(); // hero-b excluded
    expect(pool.get(15053)).toBeUndefined();
  });

  it("excludes gems on explicitly-excluded heroes even when includeEquippedOnOthers is on", () => {
    const a = { ...talismanWithGems([15001]), uid: "t-a", equippedBy: "hero-a" };
    const b = { ...talismanWithGems([15004]), uid: "t-b", equippedBy: "hero-b" };
    const c = { ...talismanWithGems([15037]), uid: "t-c", equippedBy: "hero-c" };
    const inv = { gear: [a, b, c], characters: [], presets: [] } as Inventory;
    const opts = {
      heroUid: "hero-a",
      equippedScope: "all" as const,
      heroPriority: {},
      excludedHeroes: new Set(["hero-c"]),
    };
    const pool = buildGemPool(inv, opts);
    expect(pool.get(15001)).toBe(1);
    expect(pool.get(15004)).toBe(1); // hero-b included (not excluded)
    expect(pool.get(15037)).toBeUndefined(); // hero-c excluded
  });

  it("selected hero is exempt from excludedHeroes — own gems always kept", () => {
    // The "Don't take from…" HeroPicker lists every character (including the selected
    // hero), so the user can tick himself. The gear pool's `allow()` exempts
    // him; the gem pool must mirror that or the solver becomes inconsistent.
    const mine = { ...talismanWithGems([15001, 15004]), uid: "t-mine", equippedBy: "hero-a" };
    const inv = { gear: [mine], characters: [], presets: [] } as Inventory;
    const opts = {
      heroUid: "hero-a",
      equippedScope: "all" as const,
      heroPriority: {},
      excludedHeroes: new Set(["hero-a"]), // user ticked himself by mistake
    };
    const pool = buildGemPool(inv, opts);
    expect(pool.get(15001)).toBe(1);
    expect(pool.get(15004)).toBe(1);
  });

  it("equippedScope 'lower' takes gems from strictly-lower-priority heroes only", () => {
    // rank 1 = highest priority. Target hero-a is rank 5; a bigger rank number
    // (9) is LOWER priority (fair game); a smaller rank (2) is HIGHER priority
    // (off-limits). Own + free gear always in.
    const mine = { ...talismanWithGems([15001]), uid: "t-mine", equippedBy: "hero-a" };
    const lower = { ...talismanWithGems([15004]), uid: "t-low", equippedBy: "hero-low" };
    const higher = { ...talismanWithGems([15049]), uid: "t-high", equippedBy: "hero-high" };
    const free = { ...talismanWithGems([15037]), uid: "t-free", equippedBy: null };
    const inv = { gear: [mine, lower, higher, free], characters: [], presets: [] } as Inventory;
    const pool = buildGemPool(inv, {
      heroUid: "hero-a",
      equippedScope: "lower",
      heroPriority: { "hero-a": 5, "hero-low": 9, "hero-high": 2 },
      excludedHeroes: new Set(),
    });
    expect(pool.get(15001)).toBe(1); // own
    expect(pool.get(15037)).toBe(1); // free
    expect(pool.get(15004)).toBe(1); // rank 9 = lower priority → allowed
    expect(pool.get(15049)).toBeUndefined(); // rank 2 = higher priority → off-limits
  });

  it("worklist claim overrides ownership — a FREE piece claimed by a higher-rank hero is off-limits", () => {
    // hero-high's queued build reserved the free talisman; solving hero-a
    // (lower rank) under "lower" scope must not touch it — the claim behaves
    // exactly like equipment on hero-high. A claim by a LOWER-rank hero stays
    // fair game (hero-a would outrank the reservation, same as stealing gear).
    const claimedByHigher = { ...talismanWithGems([15049]), uid: "t-resv-high", equippedBy: null };
    const claimedByLower = { ...talismanWithGems([15004]), uid: "t-resv-low", equippedBy: null };
    const inv = { gear: [claimedByHigher, claimedByLower], characters: [], presets: [] } as Inventory;
    const pool = buildGemPool(inv, {
      heroUid: "hero-a",
      equippedScope: "lower",
      heroPriority: { "hero-a": 5, "hero-low": 9, "hero-high": 2 },
      excludedHeroes: new Set(),
      worklistClaims: { "t-resv-high": "hero-high", "t-resv-low": "hero-low" },
    });
    expect(pool.get(15049)).toBeUndefined(); // reserved by rank 2 → off-limits
    expect(pool.get(15004)).toBe(1);         // reserved by rank 9 → still takeable
  });

  it("worklist claim by the solving hero itself keeps the piece in (own gear invariant)", () => {
    const mineByClaim = { ...talismanWithGems([15001]), uid: "t-claim-self", equippedBy: null };
    const inv = { gear: [mineByClaim], characters: [], presets: [] } as Inventory;
    const pool = buildGemPool(inv, {
      heroUid: "hero-a",
      equippedScope: "none",
      heroPriority: {},
      excludedHeroes: new Set(),
      worklistClaims: { "t-claim-self": "hero-a" },
    });
    expect(pool.get(15001)).toBe(1); // claimed for the solving hero → own gear
  });

  it("reservedPieceUids (team context): those pieces' gems are out whoever wears them, the hero included; without it, unchanged", () => {
    const mine = { ...talismanWithGems([15001]), uid: "t-mine", equippedBy: "hero-a" };
    const member1 = { ...talismanWithGems([15004]), uid: "t-m1", equippedBy: "hero-b" };
    const outside = { ...talismanWithGems([15049]), uid: "t-out", equippedBy: "hero-x" };
    const freeEe = { ...talismanWithGems([15037]), slot: "exclusive" as const, uid: "ee-free", equippedBy: null };
    const inv = { gear: [mine, member1, outside, freeEe], characters: [], presets: [] } as Inventory;
    const without = buildGemPool(inv, ALL_GEMS);
    expect([...without.keys()].sort()).toEqual([15001, 15004, 15037, 15049]);
    const reserved = buildGemPool(inv, { ...ALL_GEMS, reservedPieceUids: new Set(["t-m1", "ee-free", "t-mine"]) });
    expect([...reserved.keys()]).toEqual([15049]); // only the hero outside the team
    expect(buildGemPool(inv, { ...ALL_GEMS, reservedPieceUids: new Set() })).toEqual(without);
  });

  it("« Never use » pieces: their gems are out, but for the hero's own EE, which every build keeps", () => {
    const never = { ...talismanWithGems([15001]), uid: "t-never", equippedBy: null };
    const ownEe = { ...talismanWithGems([15004]), slot: "exclusive" as const, uid: "ee-own", equippedBy: "hero-a" };
    const inv = { gear: [never, ownEe], characters: [], presets: [] } as Inventory;
    const excludedPieceUids = new Set(["t-never", "ee-own"]);
    const scope = teamSolveScope({ excludedPieceUids } as unknown as SolveScope, null);
    expect(scope.gemReservedPieceUids).toBe(excludedPieceUids);
    expect([...buildGemPool(inv, { ...ALL_GEMS, reservedPieceUids: scope.gemReservedPieceUids! }).keys()]).toEqual([15004]);
  });
});

describe("scoreGemPool", () => {
  it("scores by priority × value / ROLL_NORMS, sorted desc", () => {
    const pool = new Map([[15001, 1], [15037, 1], [15004, 1]]);
    // priority: ATK=3 (high), CHC=0 (neutral)
    const scored = scoreGemPool(pool, { atk: 3 }, game);
    // ROLL_NORMS[atkPct] = 40
    //   ATK lv5 (15037) score = 3 × 2.4 / 40 = 0.18 — wins
    //   ATK lv1 (15001) score = 3 × 0.3 / 40 = 0.0225
    //   CHC lv1 (15004) score = 0 (no priority on crc)
    expect(scored[0]!.id).toBe(15037);
    expect(scored[1]!.id).toBe(15001);
    expect(scored[2]!.id).toBe(15004);
    expect(scored[2]!.score).toBe(0);
  });

  it("normalizes cross-stat — equal priority keeps both gems in the same ballpark", () => {
    // ATK% gem Lv5 (24% raw → 2.4 display) vs CHC gem Lv6 (30 raw → 3.0 display flat).
    // Without per-roll normalization, raw-value ranking would put CHC 8× over ATK
    // (or with STAT_NORMS sized for endgame: ATK 50× under CHC). With ROLL_NORMS
    // (atkPct=40, critRate=20) the ratio stays sane.
    const pool = new Map([[15037, 1], [15049, 1]]);
    const scored = scoreGemPool(pool, { atk: 1, critRate: 1 }, game);
    // ATK: 1 × 2.4 / 40 = 0.06
    // CHC: 1 × 3.0 / 20 = 0.15 — CHC wins (more impactful per-roll at endgame)
    // ratio ~2.5× — both gems would be picked, ranking reflects realistic value
    expect(scored[0]!.id).toBe(15049);
    expect(scored[1]!.id).toBe(15037);
    const ratio = scored[0]!.score / scored[1]!.score;
    expect(ratio).toBeGreaterThan(1);
    expect(ratio).toBeLessThan(5);
  });

  it("returns empty score=0 for unknown gem IDs", () => {
    const pool = new Map([[99999, 1]]);
    expect(scoreGemPool(pool, { atk: 1 }, game)).toEqual([]);
  });

  it("expands pool multiplicity — 3 copies → 3 scored entries", () => {
    const pool = new Map([[15037, 3]]);
    const scored = scoreGemPool(pool, { atk: 1 }, game);
    expect(scored).toHaveLength(3);
    expect(scored.every((g) => g.id === 15037)).toBe(true);
  });

  it("priority empty → all scores collapse to 0 (default — SOLVE-mode semantics)", () => {
    const pool = new Map([[15037, 1], [15049, 1], [15053, 1]]);
    const scored = scoreGemPool(pool, {}, game);
    expect(scored.every((g) => g.score === 0)).toBe(true);
  });

  it("a stat the non-empty priority leaves out scores 0 (priority dominates)", () => {
    const pool = new Map([[15053, 1]]); // DMG+ Lv6 — would top raw scoring
    const scored = scoreGemPool(pool, { atk: 3 }, game);
    expect(scored[0]!.score).toBe(0); // priority.dmgUp undefined → 0
  });
});

describe("allocateGems", () => {
  it("fills Talisman first, then EE, in score-desc order", () => {
    const scored = [
      { id: 15053, stat: "dmgUp", value: 4, percent: true, score: 100 },
      { id: 15049, stat: "critRate", value: 3, percent: true, score: 50 },
      { id: 15037, stat: "atkPct", value: 2.4, percent: true, score: 25 },
    ];
    const out = allocateGems(scored, 2, 1).alloc;
    expect(out.talisman).toEqual([15053, 15049]);
    expect(out.ee).toEqual([15037]);
  });

  it("stops at score ≤ 0 (skipping zero-priority gems)", () => {
    const scored = [
      { id: 15053, stat: "dmgUp", value: 4, percent: true, score: 100 },
      { id: 15049, stat: "critRate", value: 3, percent: true, score: 0 }, // stop here
      { id: 15037, stat: "atkPct", value: 2.4, percent: true, score: 25 },
    ];
    const out = allocateGems(scored, 2, 2).alloc;
    expect(out.talisman).toEqual([15053, 0]); // 1 picked, 1 padded
    expect(out.ee).toEqual([0, 0]);
  });

  it("pads with zeros to match slot count", () => {
    const out = allocateGems([], 4, 5).alloc;
    expect(out.talisman).toHaveLength(4);
    expect(out.ee).toHaveLength(5);
    expect(out.talisman.every((x) => x === 0)).toBe(true);
  });
});

describe("allocateGems — delta", () => {
  it("aggregates per-stat into {flat, pct} buckets", () => {
    const scored = [
      { id: 15053, stat: "dmgUp", value: 4, percent: true, score: 10 },
      { id: 15037, stat: "atkPct", value: 2.4, percent: true, score: 5 },
      { id: 15037, stat: "atkPct", value: 2.4, percent: true, score: 5 }, // 2 copies stack
    ];
    const { delta } = allocateGems(scored, 2, 1);
    expect(delta).not.toBeNull();
    expect(delta!.pct.atkPct).toBeCloseTo(4.8);
    expect(delta!.pct.dmgUp).toBe(4);
    expect(delta!.flat).toEqual({});
  });

  it("returns null when no positive-scoring gems available", () => {
    const scored = [
      { id: 15001, stat: "atkPct", value: 0.3, percent: true, score: 0 },
    ];
    expect(allocateGems(scored, 5, 5).delta).toBeNull();
  });

  it("respects slot total cap (talismanSlots + eeSlots)", () => {
    const scored = Array.from({ length: 10 }, (_, i) => ({
      id: 15053, stat: "dmgUp", value: 4, percent: true, score: 100 - i,
    }));
    const { delta } = allocateGems(scored, 2, 1); // cap = 3
    expect(delta!.pct.dmgUp).toBe(12); // 3 × 4
  });

  it("end-to-end: SOLVE CP without priority yields a non-null delta (no silent skip)", () => {
    // Pre-fix bug: SOLVE CP without priority → all gem scores = 0 → delta
    // = null → solver kept currently-socketed gems → "max CP" actually
    // optimized everything EXCEPT gems. The engine now feeds the CP weights
    // (`cpStatWeights`, one entry per stat) as the gem priority.
    const pool = new Map([[15053, 1], [15037, 1]]);
    const scored = scoreGemPool(pool, { atk: 1, dmgUp: 1 }, game);
    const { delta } = allocateGems(scored, 5, 5);
    expect(delta).not.toBeNull();
    expect(Object.keys(delta!.pct).length).toBeGreaterThan(0);
  });
});

describe("gemSlotsOf", () => {
  it("returns 5 when enhanceLevel ≥ 5, else 4", () => {
    expect(gemSlotsOf(talismanWithGems([0]))).toBe(5); // enhanceLevel=5 in fixture
    expect(gemSlotsOf({ ...talismanWithGems([0]), enhanceLevel: 4 })).toBe(4);
    expect(gemSlotsOf({ ...talismanWithGems([0]), enhanceLevel: 0 })).toBe(4);
  });

  it("returns 0 for non-gem slots and null pieces", () => {
    expect(gemSlotsOf(null)).toBe(0);
    expect(gemSlotsOf({ ...talismanWithGems([0]), slot: "weapon" })).toBe(0);
  });
});

/* ─────────────────────────────────────────────────────────────────────────
 * COMPOSE BUILD — gem override equivalence
 *
 * The optimization replaces "iterate piece.subs (which holds current gems)"
 * with "use a pre-aggregated {flat, pct} delta". For the SAME gems, both
 * paths must produce identical buckets. This is the load-bearing invariant
 * — break it and every solver-side stat silently drifts.
 * ───────────────────────────────────────────────────────────────────────── */

describe("aggregateGearBuckets — gem override equivalence", () => {
  it("override delta matching socketed gems == no override (subs path)", () => {
    const tali = talismanWithGems([15037, 15049, 15053]); // ATK% 2.4, CHC 3, DMG+ 4

    const noOverride = aggregateGearBuckets([tali], game);

    // Build the equivalent override delta by hand (or via allocateGems).
    const override: GemOverride = {
      flat: {},
      pct: { atkPct: 2.4, critRate: 3, dmgUp: 4 },
    };
    const withOverride = aggregateGearBuckets([tali], game, override);

    expect(withOverride.flat).toEqual(noOverride.flat);
    expect(withOverride.pct).toEqual(noOverride.pct);
    expect(withOverride.buffPct).toEqual(noOverride.buffPct);
  });

  it("override skips the talisman's own subs (no double-counting)", () => {
    const tali = talismanWithGems([15037]); // ATK% 2.4 socketed
    // Override with EMPTY delta → result should NOT include the socketed gem.
    const override: GemOverride = { flat: {}, pct: {} };
    const out = aggregateGearBuckets([tali], game, override);
    expect(out.pct.atkPct).toBeUndefined();
  });

  it("override doesn't affect non-gem slots' subs (weapons/armor/etc.)", () => {
    const weapon: GearPiece = {
      uid: "w", itemId: 1, slot: "weapon", setId: null, armorSetId: null,
      rarity: "unique", star: 6, name: "", classLimit: null,
      breakthrough: 0, reforgeCount: 0, enhanceLevel: 0, singularityLevel: 0,
      ascended: false, locked: false, equippedBy: null,
      main: [], subs: [{ stat: "atkPct", value: 5, percent: true }],
    };
    // Even with a gem override active, weapon's atkPct sub must contribute.
    const override: GemOverride = { flat: {}, pct: { critRate: 100 } };
    const out = aggregateGearBuckets([weapon], game, override);
    expect(out.pct.atkPct).toBe(5);
    expect(out.pct.critRate).toBe(100); // override layered on top
  });
});

/* ─────────────────────────────────────────────────────────────────────────
 * SET BONUSES — hoisting guard. The solver computes the set-bonus list ONCE
 * outside its talisman loop and passes it to aggregateGearBuckets. These
 * tests pin that the precomputed-list path is byte-for-byte equivalent to the
 * internal recompute, and that computeSetBonuses tolerates the sparse pieces
 * array the hoist hands it (talisman slot not yet filled).
 * ───────────────────────────────────────────────────────────────────────── */
describe("aggregateGearBuckets — precomputed set bonuses (hoist equivalence)", () => {
  const gameWithSet = {
    ...game,
    sets: {
      S1: {
        name: "Sharp",
        levels: [
          { level: 1, p2: { st: "ST_ATK", ap: "OAT_RATE", v: 150 }, p4: { st: "ST_NONE", ap: "", v: null } },
          { level: 2, p2: { st: "ST_ATK", ap: "OAT_RATE", v: 200 }, p4: { st: "ST_NONE", ap: "", v: null } },
        ],
      },
    },
  } as unknown as GameData;

  const armor = (slot: string, setId: string | null): GearPiece => ({
    uid: `p-${slot}-${setId}`, itemId: 1, slot: slot as GearPiece["slot"], setId: null, armorSetId: setId,
    rarity: "unique", star: 6, name: "", classLimit: null,
    breakthrough: 0, reforgeCount: 0, enhanceLevel: 15, singularityLevel: 0,
    ascended: false, locked: false, equippedBy: null,
    main: [{ stat: "atk", value: 50, percent: false }],
    subs: [{ stat: "atkPct", value: 3, percent: true }, { stat: "critRate", value: 4, percent: true }],
  });

  it("precomputed set-bonus list == internal recompute (2pc active)", () => {
    const pieces = [armor("helmet", "S1"), armor("armor", "S1"), talismanWithGems([15037])];
    const internal = aggregateGearBuckets(pieces, gameWithSet);
    const pre = computeSetBonuses(pieces, gameWithSet.sets);
    const hoisted = aggregateGearBuckets(pieces, gameWithSet, undefined, pre);
    expect(hoisted.flat).toEqual(internal.flat);
    expect(hoisted.pct).toEqual(internal.pct);
    expect(hoisted.buffPct).toEqual(internal.buffPct);
    // sanity: the 2pc Sharp bonus actually landed — atkPct = 3 + 3 (piece subs)
    // + 150/10 (set 2pc OAT_RATE) + 2.4 (talisman ATK% gem 15037) = 23.4
    expect(internal.pct.atkPct).toBeCloseTo(23.4, 5);
  });

  it("equivalence holds with a gem override layered on too", () => {
    const pieces = [armor("helmet", "S1"), armor("armor", "S1"), talismanWithGems([15037])];
    const override: GemOverride = { flat: {}, pct: { atkPct: 2.4 } };
    const pre = computeSetBonuses(pieces, gameWithSet.sets);
    const internal = aggregateGearBuckets(pieces, gameWithSet, override);
    const hoisted = aggregateGearBuckets(pieces, gameWithSet, override, pre);
    expect(hoisted.flat).toEqual(internal.flat);
    expect(hoisted.pct).toEqual(internal.pct);
    expect(hoisted.buffPct).toEqual(internal.buffPct);
  });

  it("computeSetBonuses tolerates a sparse pieces array (hole at the talisman slot)", () => {
    const sparse: GearPiece[] = new Array(3);
    sparse[0] = armor("helmet", "S1");
    sparse[1] = armor("armor", "S1");
    // index 2 (talisman) is intentionally a hole — the solver hoists the call
    // before that slot is filled on the first iteration.
    expect(() => computeSetBonuses(sparse, gameWithSet.sets)).not.toThrow();
    // Same output as the dense [helmet, armor] array (the hole adds nothing).
    expect(computeSetBonuses(sparse, gameWithSet.sets))
      .toEqual(computeSetBonuses([armor("helmet", "S1"), armor("armor", "S1")], gameWithSet.sets));
  });
});

describe("computeFinalStatsFromPrefix — incremental bucket accumulator equivalence", () => {
  // The solver aggregates the 6 invariant pieces (weapon..accessory) ONCE per
  // accessory iteration, then clones + tops up with the talisman + EE per combo.
  // It MUST be bit-identical to folding the full [w,h,a,g,b,acc,tali,ee] array
  // in slot order — the in-game `Math.trunc` in composeMultStat is unforgiving
  // of ULP drift, and no stat-lock would catch a 1-off here.
  const gameWithSet = {
    ...game,
    sets: {
      S1: { name: "Sharp", levels: [
        { level: 1, p2: { st: "ST_ATK", ap: "OAT_RATE", v: 153 }, p4: { st: "ST_NONE", ap: "", v: null } },
        { level: 2, p2: { st: "ST_ATK", ap: "OAT_RATE", v: 200 }, p4: { st: "ST_NONE", ap: "", v: null } },
      ] },
    },
  } as unknown as GameData;

  const sc = (baseValue: number): StatScaling => ({
    baseValue, evoValue: 0, awakValue: 0, awakPct: 0, transcendPct: 0, codexPct: 0, buffPct: 0, buffValue: 0,
  });
  // Awkward bases so the trunc lands near a boundary — maximizes the chance a
  // reordered ULP would flip a stat by 1 if the order weren't preserved.
  const baseline: FinalStatsBaseline = { spd: 103, chc: 5.3, chd: 51.7, pen: 0, dmgInc: 0, dmgRed: 0 };
  const scaling: ScalingMap = { atk: sc(1337), def: sc(733), hp: sc(7919), eff: sc(101), res: sc(97) };

  // Each slot dumps fractional %ATK (and other) rolls onto the SAME buckets, so
  // the running sum has many additions whose order must match exactly.
  const pc = (slot: string, setId: string | null, main: RolledStat[], subs: RolledStat[]): GearPiece => ({
    uid: `p-${slot}`, itemId: 1, slot: slot as GearPiece["slot"], setId: null, armorSetId: setId,
    rarity: "unique", star: 6, name: "", classLimit: null,
    breakthrough: 0, reforgeCount: 0, enhanceLevel: 15, singularityLevel: 0,
    ascended: false, locked: false, equippedBy: null, main, subs,
  });
  const atkp = (v: number): RolledStat => ({ stat: "atkPct", value: v, percent: true });
  const flatAtk = (v: number): RolledStat => ({ stat: "atk", value: v, percent: false });

  const weapon = pc("weapon", null, [atkp(61.8)], [atkp(3.3), flatAtk(47)]);
  const helmet = pc("helmet", "S1", [flatAtk(50)], [atkp(2.7), { stat: "hp", value: 533, percent: false }]);
  const armorP = pc("armor", "S1", [], [atkp(7.1), { stat: "def", value: 111, percent: false }]);
  const gloves = pc("gloves", "S1", [], [atkp(4.9), { stat: "critRate", value: 5.7, percent: true }]);
  const boots = pc("boots", "S1", [], [atkp(6.3), { stat: "spd", value: 13, percent: false }]);
  const accessory = pc("accessory", null, [{ stat: "critDmg", value: 37.4, percent: true }], [atkp(1.9)]);
  const talisman = pc("ooparts", null, [], [atkp(2.4), { stat: "atk", value: 200, percent: false }]);
  const ee = pc("exclusive", null, [{ stat: "atkPct", value: 8.8, percent: true, fromBuff: true } as RolledStat], [atkp(1.1)]);

  const prefix = [weapon, helmet, armorP, gloves, boots, accessory];

  for (const withEe of [false, true]) {
    for (const override of [undefined, { flat: { atk: 12 }, pct: { atkPct: 2.4, critRate: 3 } } as GemOverride]) {
      it(`matches the full-array compose (ee=${withEe}, override=${!!override})`, () => {
        const full = withEe ? [...prefix, talisman, ee] : [...prefix, talisman];
        const setBonuses = computeSetBonuses(full, gameWithSet.sets);
        const fromFull = computeFinalStats(baseline, scaling, full, gameWithSet, override, setBonuses);
        const fromPrefix = computeFinalStatsFromPrefix(
          baseline, scaling, aggregatePrefixBuckets(prefix), talisman, withEe ? ee : null, override, setBonuses,
        );
        // Strict deep equality — every truncated stat must match to the integer.
        expect(fromPrefix).toEqual(fromFull);
      });
    }
  }
});

/* ─────────────────────────────────────────────────────────────────────────
 * RATINGS — formula validation + Score normalization
 * ───────────────────────────────────────────────────────────────────────── */

describe("computeCheapRatings", () => {
  it("expected damage = ATK × (1 + pCrit × (CHD/100 − 1)) — weighted crit, not assume-100%", () => {
    // Pre-fix bug: dmg = ATK × pCrit × CHD/100, which implicitly priced
    // non-crits at 0. Now: ATK 1000, CHC 50%, CHD 200% →
    //   pCrit = 0.5, chdMult = 2.0, drFactor = 1 + 0.5 × (2 − 1) = 1.5
    //   penMult = 1 (PEN=0), dmg = 1000 × 1.5 × 1 = 1500
    const fs = { atk: 1000, def: 0, hp: 0, spd: 100, critRate: 50, critDmg: 200,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    const r = computeCheapRatings(fs);
    expect(r.dmg).toBe(1500);
    expect(r.dmgs).toBe(150000); // dmg × spd
    // Max crit damage assumes 100% CHC: ATK × CHD/100 = 1000 × 2.0 = 2000.
    expect(r.mcd).toBe(2000);
  });

  it("offensive ratings scale off the hero's damage stat (atk default, def/hp override)", () => {
    // Distinct atk/def/hp so the chosen base stat is unambiguous. CHC 0, CHD
    // 100, no dmgUp/pen → drFactor = mcdFactor = 1, penMult = 1, so each rating
    // equals the chosen base stat directly.
    const fs = { atk: 1000, def: 500, hp: 8000, spd: 100, critRate: 0, critDmg: 100,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    expect(computeCheapRatings(fs).dmg).toBe(1000);          // default atk
    expect(computeCheapRatings(fs, "atk").dmg).toBe(1000);
    expect(computeCheapRatings(fs, "def").dmg).toBe(500);    // Caren-style
    expect(computeCheapRatings(fs, "hp").dmg).toBe(8000);    // HP-scaler
    // dmgh stays the fixed HP-scaling reference regardless of dmgStat.
    expect(computeCheapRatings(fs, "def").dmgh).toBe(8000);
    // mcds derives from the same base stat (× spd, mcdFactor = chd/100 = 1).
    expect(computeCheapRatings(fs, "def").mcds).toBe(50000); // 500 × 100
  });

  it("CHC=0 still produces damage (every hit is a non-crit at ×1.0)", () => {
    // Pre-fix bug: ATK × 0 × anything = 0 → builds with no CHC ranked at
    // dmg=0 in the table, masking real damage potential.
    const fs = { atk: 1000, def: 0, hp: 0, spd: 100, critRate: 0, critDmg: 300,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    expect(computeCheapRatings(fs).dmg).toBe(1000); // drFactor = 1.0
  });

  it("dmgUp folds into the DR rate (per §3.2 attacker's DMGBoost)", () => {
    // ATK 1000, CHC 0, CHD 100 (irrelevant — no crit), dmgUp 20 → drFactor =
    // 1 + 0 + 0.20 = 1.20 → dmg = 1200.
    const base = { atk: 1000, def: 0, hp: 0, spd: 100, critRate: 0, critDmg: 100,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    expect(computeCheapRatings({ ...base, dmgUp: 20 }).dmg).toBeCloseTo(1200);
  });

  it("dmgRed is a DEFENDER stat — doesn't reduce a build's own offensive output", () => {
    // Subtle bug in the v1 ratings rewrite: dmgRed got subtracted from the
    // attacker's drFactor, as if a build's own DEF-stat would shrink its
    // damage. dmgRed only matters when the build TAKES damage (→ ehp).
    const base = { atk: 1000, def: 0, hp: 0, spd: 100, critRate: 0, critDmg: 100,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    expect(computeCheapRatings({ ...base, dmgReduce: 0 }).dmg).toBe(
      computeCheapRatings({ ...base, dmgReduce: 50 }).dmg,
    );
  });

  it("DR_FLOOR clamps at 30% — DR rate / dmgRed never zeros the rating", () => {
    // §3.2: `rate = Max(rate, 300)`. Pushed via a deeply negative dmgUp
    // (synthetic case — in normal builds dmgUp is ≥ 0).
    const fs = { atk: 1000, def: 0, hp: 0, spd: 100, critRate: 0, critDmg: 100,
      eff: 0, effRes: 0, dmgUp: -200, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    expect(computeCheapRatings(fs).dmg).toBeCloseTo(300); // 1000 × 0.3
  });

  it("PEN multiplier vs TARGET_DEF=2000 — PEN 50% → ×1.5, PEN 100% → ×3.0", () => {
    // Without PEN, mit = 1000/(2000+1000) = 0.333. PEN 100% drops effDef to
    // 0 → mit = 1.0, ratio = 3.0. PEN 50% → effDef = 1000, mit = 0.5,
    // ratio = 1.5. Critical: pre-fix the rating ignored PEN entirely.
    const base = { atk: 1000, def: 0, hp: 0, spd: 100, critRate: 0, critDmg: 100,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    const noPen = computeCheapRatings(base).dmg;
    expect(computeCheapRatings({ ...base, pen: 50 }).dmg).toBeCloseTo(noPen * 1.5);
    expect(computeCheapRatings({ ...base, pen: 100 }).dmg).toBeCloseTo(noPen * 3.0);
  });

  it("PEN > 100% wasted (PPR caps at 100% per §1.2)", () => {
    const base = { atk: 1000, def: 0, hp: 0, spd: 100, critRate: 0, critDmg: 100,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    expect(computeCheapRatings({ ...base, pen: 100 }).dmg).toBe(
      computeCheapRatings({ ...base, pen: 130 }).dmg,
    );
  });

  it("dmg / mcd follow skillFactor (best hit), dmgs / mcds follow turnFactor (rotation)", () => {
    // CHC 50 %, CHD 200 % → drFactor 1.5, mcdFactor 2.0; PEN 0 → penMult 1.
    const fs = { atk: 1000, def: 0, hp: 0, spd: 100, critRate: 50, critDmg: 200,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    const r = computeCheapRatings(fs, "atk", undefined, false, 2, 1.5);
    expect(r.dmg).toBeCloseTo(3000);           // 1000 × 1.5 × 2
    expect(r.mcd).toBeCloseTo(4000);           // 1000 × 2.0 × 2
    expect(r.dmgs).toBeCloseTo(225000);        // 1000 × 1.5 × 1.5 × 100
    expect(r.mcds).toBeCloseTo(300000);        // 1000 × 2.0 × 1.5 × 100
    expect(r.dmgh).toBe(computeCheapRatings(fs).dmgh); // 100 %-factor reference, untouched
    // turnFactor defaults to skillFactor (callers that pass only one factor).
    expect(computeCheapRatings(fs, "atk", undefined, false, 2).dmgs).toBeCloseTo(300000);
  });

  it("the order of a hero's builds is identical for any positive skill / turn factor", () => {
    const mk = (atk: number, spd: number, critRate: number, critDmg: number, pen: number) =>
      ({ atk, def: 0, hp: 0, spd, critRate, critDmg, eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen, critDmgReduce: 0 });
    const builds = [mk(3000, 150, 100, 250, 0), mk(3600, 120, 60, 200, 30), mk(2800, 190, 80, 180, 10), mk(3300, 140, 30, 300, 50)];
    const order = (sf: number, tf: number, key: "dmg" | "dmgs" | "mcd" | "mcds") =>
      builds.map((b, i) => [i, computeCheapRatings(b, "atk", undefined, false, sf, tf)[key]] as const)
        .sort((a, b) => b[1] - a[1]).map(([i]) => i);
    for (const key of ["dmg", "dmgs", "mcd", "mcds"] as const) {
      const ref = order(1, 1, key);
      for (const [sf, tf] of [[0.86, 2.5], [2.004, 1.735], [3, 0.5]] as const) expect(order(sf, tf, key), `${key} ${sf}/${tf}`).toEqual(ref);
    }
  });

  it("dmgh applies the same crit + PEN math as dmg, but scaled on HP", () => {
    // HP-scaling skills (Aer S3, Caren heal-as-damage) still hit DEF and
    // benefit from PEN; only the source stat changes.
    const fs = { atk: 0, def: 0, hp: 10000, spd: 100, critRate: 50, critDmg: 200,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 50, critDmgReduce: 0 };
    // drFactor = 1 + 0.5 × (2 − 1) = 1.5, penMult = 1.5, dmgh = 10000 × 1.5 × 1.5 = 22500
    expect(computeCheapRatings(fs).dmgh).toBeCloseTo(22500);
  });

  it("EHP matches the in-game mitigation: HP × (1 + DEF/1000)", () => {
    // Pre-fix bug: `DEF/300 + 1` over-credited DEF by ~3.3×. At DEF=600
    // the OLD rating produced 30000 (factor 3.0); the IN-GAME factor is
    // 1.6 → 16000.
    const fs = { atk: 0, def: 600, hp: 10000, spd: 100, critRate: 0, critDmg: 100,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    expect(computeCheapRatings(fs).ehp).toBe(16000);
  });

  it("EHP includes dmgRed as a defender-side multiplier: HP × DEF_factor / max(0.3, 1 − dmgRed/100)", () => {
    // dmgRed reduces incoming DR rate per §3.2 (`rate -= DMGReduceRate;
    // rate = Max(rate, 300)`). 50% dmgRed → take 50% damage → EHP × 2.0.
    // 100%+ dmgRed clamps at the floor → take 30% damage → EHP × 3.33.
    const base = { atk: 0, def: 0, hp: 10000, spd: 100, critRate: 0, critDmg: 100,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    expect(computeCheapRatings(base).ehp).toBe(10000); // 1× factor at dmgRed=0
    expect(computeCheapRatings({ ...base, dmgReduce: 50 }).ehp).toBeCloseTo(20000);
    expect(computeCheapRatings({ ...base, dmgReduce: 100 }).ehp).toBeCloseTo(10000 / 0.3); // floored
  });
});

describe("computeScore", () => {
  it("normalizes against STAT_NORMS — high priority on small-magnitude stat beats low priority on big stat", () => {
    const fs = { atk: 4000, def: 0, hp: 0, spd: 0, critRate: 100, critDmg: 0,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    // priority: atk=1, crc=3
    // atk contrib = 1 × 4000 / 4000 = 1.0 → ×100 = 100
    // crc contrib = 3 × 100 / 100 = 3.0 → ×100 = 300
    // total = 400
    expect(computeScore(fs, { atk: 1, critRate: 3 })).toBe(400);
  });

  it("negative priority subtracts", () => {
    const fs = { atk: 4000, def: 0, hp: 0, spd: 0, critRate: 0, critDmg: 0,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    expect(computeScore(fs, { atk: -1 })).toBe(-100);
  });

  it("returns 0 when priority is empty", () => {
    const fs = { atk: 9999, def: 0, hp: 0, spd: 0, critRate: 0, critDmg: 0,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    expect(computeScore(fs, {})).toBe(0);
  });

  it("is not rounded — it is the sort key (two builds a fraction apart don't tie)", () => {
    const fs = (atk: number) => ({ atk, def: 0, hp: 0, spd: 0, critRate: 0, critDmg: 0,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 });
    expect(computeScore(fs(4010), { atk: 1 })).toBeCloseTo(100.25);
    expect(computeScore(fs(4010), { atk: 1 })).toBeGreaterThan(computeScore(fs(4005), { atk: 1 }));
  });
});

/* ─────────────────────────────────────────────────────────────────────────
 * REFORGE — predict the max-rolled state of a piece given remaining
 * reforges and the user's priority. Greedy heuristic, capped at LV6/sub.
 * ───────────────────────────────────────────────────────────────────────── */

/** Helper: build a generic gear piece (non-talisman) with the given
 *  star + reforgeCount + subs. Used to test the reforge simulator
 *  without the talisman/EE gem-slot apparatus. */
function piece(star: number, reforgeCount: number, subs: RolledStat[]): GearPiece {
  return {
    uid: "p", itemId: 1, slot: "weapon", setId: null, armorSetId: null,
    rarity: "unique", star, name: "", classLimit: null,
    breakthrough: 4, reforgeCount, enhanceLevel: 15, singularityLevel: 0,
    ascended: false, locked: false, equippedBy: null,
    main: [], subs,
  };
}

describe("simulateReforges", () => {
  it("returns the same piece when no reforges remain", () => {
    const p = piece(6, 6, [{ stat: "atkPct", value: 12, percent: true, ticks: 4 }]);
    expect(simulateReforges(p, { atk: 3 })).toBe(p);
  });

  it("returns the same piece when subs is empty", () => {
    const p = piece(6, 0, []);
    expect(simulateReforges(p, { atk: 3 })).toBe(p);
  });

  it("funnels all remaining reforges into the highest-priority sub", () => {
    // 6★, 0 reforged → 6 remaining. ATK% sub has perTick = 12/4 = 3.
    // CHC sub has perTick = 4/4 = 1. With atk priority 3, every reforge
    // goes to ATK (weighted 9 vs 0 for CHC) until the LV6 cap (4 → 6 = 2 ticks),
    // then to CHC for remaining (weighted 0 but raw perTick highest among
    // available — actually any sub with capacity wins on the tie).
    const p = piece(6, 0, [
      { stat: "atkPct", value: 12, percent: true, ticks: 4 },
      { stat: "critRate", value: 4, percent: true, ticks: 4 },
    ]);
    const sim = simulateReforges(p, { atk: 3 });
    const atk = sim.subs.find((s) => s.stat === "atkPct")!;
    expect(atk.ticks).toBe(6); // capped
    expect(atk.value).toBeCloseTo(18); // +2 ticks × 3 perTick
    const crc = sim.subs.find((s) => s.stat === "critRate")!;
    expect(crc.ticks).toBe(6); // remaining 4 reforges flow here
  });

  it("respects the LV6 per-sub cap (can't push beyond)", () => {
    // sub already at LV6 → no reforge applied to it even with priority.
    const p = piece(6, 0, [{ stat: "atkPct", value: 18, percent: true, ticks: 6 }]);
    const sim = simulateReforges(p, { atk: 3 });
    expect(sim.subs[0]!.ticks).toBe(6); // unchanged
    expect(sim.subs[0]!.value).toBe(18); // unchanged
  });

  it("with empty priority and no weights, picks the largest tick relative to its roll norm", () => {
    const p = piece(3, 0, [
      { stat: "atkPct", value: 6, percent: true, ticks: 2 },   // perTick 3 / norm 40 = 0.075
      { stat: "critRate", value: 2, percent: true, ticks: 2 }, // perTick 1 / norm 20 = 0.05
    ]);
    const sim = simulateReforges(p, {});
    const atk = sim.subs.find((s) => s.stat === "atkPct")!;
    // 3 reforges, ATK has 4 ticks of headroom → all 3 go to ATK.
    expect(atk.ticks).toBe(5);
    expect(atk.value).toBeCloseTo(15); // 6 + 3 × 3
  });

  it("with empty priority, flat HP no longer takes every tick (revue M9)", () => {
    // The replayed case: 180 HP a tick against ~4 % for the others. Comparing
    // raw per-tick values sent all 5 ticks to HP (180 → 1080).
    const p = piece(6, 0, [
      { stat: "critRate", value: 4, percent: true, ticks: 1 },
      { stat: "critDmg", value: 4.4, percent: true, ticks: 1 },
      { stat: "hp", value: 180, percent: false, ticks: 1 },
      { stat: "atkPct", value: 4, percent: true, ticks: 1 },
    ]);
    const sim = simulateReforges(p, {}, 6);
    const by = (k: string) => sim.subs.find((s) => s.stat === k)!;
    // Per-roll norms: CRC 4/20 = 0.2 beats HP 180/1500 = 0.12 → CRC fills to LV6.
    expect(by("critRate").ticks).toBe(6);
    expect(by("hp").ticks).toBe(2);
    expect(by("hp").value).toBe(360);
  });

  it("with empty priority, follows the CP tick weights when given", () => {
    const p = piece(6, 0, [
      { stat: "hp", value: 180, percent: false, ticks: 1 },
      { stat: "atkPct", value: 4, percent: true, ticks: 1 },
      { stat: "critDmg", value: 4.4, percent: true, ticks: 1 },
    ]);
    // ATK% worth the most CP per tick, then CHD; HP ~nothing.
    const sim = simulateReforges(p, {}, 7, { "atkPct%": 50, "critDmg%": 20, hp: 0.01 });
    const by = (k: string) => sim.subs.find((s) => s.stat === k)!;
    expect(by("atkPct").ticks).toBe(6); // 5 ticks to the cap
    expect(by("critDmg").ticks).toBe(3); // the 2 left
    expect(by("hp").ticks).toBe(1);
  });

  it("an explicit priority ignores the tick weights", () => {
    const p = piece(6, 0, [
      { stat: "hp", value: 180, percent: false, ticks: 1 },
      { stat: "atkPct", value: 4, percent: true, ticks: 1 },
    ]);
    const sim = simulateReforges(p, { hp: 1 }, 6, { "atkPct%": 50, hp: 0 });
    expect(sim.subs.find((s) => s.stat === "hp")!.ticks).toBe(6);
  });

  it("does not mutate the original piece", () => {
    const subs: RolledStat[] = [{ stat: "atkPct", value: 12, percent: true, ticks: 4 }];
    const p = piece(6, 0, subs);
    simulateReforges(p, { atk: 3 });
    expect(p.subs[0]!.ticks).toBe(4); // untouched
    expect(p.subs[0]!.value).toBe(12);
  });

  it("REJECTS talisman pieces — their `subs` are gems, not reforgeable rolls", () => {
    // Pre-fix bug: simulateReforges would bump gem values (a mechanic that
    // doesn't exist in-game), then SOLVE + priority-vide path read those
    // inflated gems as the talisman's actual stat contribution → wrong CP.
    const tali: GearPiece = {
      ...piece(6, 0, [{ stat: "atkPct", value: 2.4, percent: true, ticks: 1 }]),
      slot: "ooparts",
    };
    const out = simulateReforges(tali, { atk: 3 });
    expect(out).toBe(tali); // same reference — no work done
    expect(out.subs[0]!.value).toBe(2.4); // unchanged
  });

  it("REJECTS EE (exclusive) pieces for the same reason", () => {
    const ee: GearPiece = {
      ...piece(6, 0, [{ stat: "critRate", value: 3, percent: true, ticks: 1 }]),
      slot: "exclusive",
    };
    const out = simulateReforges(ee, { critRate: 3 });
    expect(out).toBe(ee);
    expect(out.subs[0]!.value).toBe(3);
  });
});

/* ─────────────────────────────────────────────────────────────────────────
 * ASCENDED PROJECTION — the reforge preview must also grant the unconditional
 * Singularity passive (DMG+ on weapon/accessory, DMG- on armor). Without it,
 * an ascended preview understates the piece's endgame on the card AND in the
 * score/CP (the buff routes through `buffPct.dmgUp` / `buffPct.dmgReduce`).
 * ───────────────────────────────────────────────────────────────────────── */
// Enhance table with zero scaling factors → `projectMainToCeiling` is a no-op
// (so the main-stat axis doesn't muddy the Singularity assertions); the reforge
// + Singularity steps are what we exercise here.
const FLAT_ENHANCE = { enhanceFactor: 0, tierFactor: 0, maxEnhanceLevel: 15, singularity: { activation: 0, steps: [] }, expCurves: {} };
const ENH_GAME = { enhance: FLAT_ENHANCE } as unknown as GameData;

// Best-grade unconditional Singularity values the ascended preview should grant
// (display %, = max `v`/10 in singularity-options.json: DMG+ v=500, DMG- v=250).
// Mirrors `SINGULARITY_CEILING` in engine.ts; the engine comment cross-refs the
// data table as the source of truth.
const CEIL_DMGUP = 50;
const CEIL_DMGREDUCE = 25;

function gearPiece(slot: string, opts: { ascended?: boolean; main?: RolledStat[]; subs?: RolledStat[] } = {}): GearPiece {
  return {
    uid: "g", itemId: 1, slot, setId: null, armorSetId: null, rarity: "unique",
    star: 6, name: "", classLimit: null, breakthrough: 0, reforgeCount: 6,
    enhanceLevel: 10, singularityLevel: 0, ascended: opts.ascended ?? false,
    locked: false, equippedBy: null, main: opts.main ?? [], subs: opts.subs ?? [],
  } as GearPiece;
}

describe("projectPieceForReforge — ascended Singularity passive", () => {
  it("grants the max unconditional DMG+ to a weapon", () => {
    const out = projectPieceForReforge(gearPiece("weapon"), ENH_GAME, "ascended", {});
    const sing = out.main.find((m) => m.source === "singularity");
    expect(sing).toBeDefined();
    expect(sing!.stat).toBe("dmgUp");
    expect(sing!.value).toBe(CEIL_DMGUP); // 50%
    expect(sing!.percent).toBe(true);
    expect(sing!.fromBuff).toBe(true);
    expect(sing!.combatOnly).toBe(false);
  });

  it("grants DMG+ to an accessory and DMG- to the four armor pieces", () => {
    const acc = projectPieceForReforge(gearPiece("accessory"), ENH_GAME, "ascended", {});
    expect(acc.main.find((m) => m.source === "singularity")?.stat).toBe("dmgUp");
    for (const slot of ["helmet", "armor", "gloves", "boots"]) {
      const out = projectPieceForReforge(gearPiece(slot), ENH_GAME, "ascended", {});
      const sing = out.main.find((m) => m.source === "singularity");
      expect(sing?.stat).toBe("dmgReduce");
      expect(sing?.value).toBe(CEIL_DMGREDUCE); // 25%
    }
  });

  it("does NOT add the passive in classic mode (only +15 ascended ascends)", () => {
    const out = projectPieceForReforge(gearPiece("weapon"), ENH_GAME, "classic", {});
    expect(out.main.some((m) => m.source === "singularity")).toBe(false);
  });

  it("does NOT add the passive in +10R9 (ascended10) — it unlocks only at +15", () => {
    // Ascending grants the +3 reforges but NOT the Singularity passive; that's
    // a +15-only unlock. So +10R9 must stay passive-free like +10R6.
    const out = projectPieceForReforge(gearPiece("weapon"), ENH_GAME, "ascended10", {});
    expect(out.main.some((m) => m.source === "singularity")).toBe(false);
  });

  it("never overwrites a real rolled Singularity passive on an already-ascended piece", () => {
    const real: RolledStat = { stat: "dmgUp", value: 31, percent: true, fromBuff: true, source: "singularity" };
    const out = projectPieceForReforge(gearPiece("weapon", { ascended: true, main: [real] }), ENH_GAME, "ascended", {});
    const sings = out.main.filter((m) => m.source === "singularity");
    expect(sings).toHaveLength(1);
    expect(sings[0]!.value).toBe(31); // kept the real roll, not the 50% ceiling
  });

  it("leaves Talisman / EE untouched (they don't ascend)", () => {
    expect(projectPieceForReforge(gearPiece("ooparts"), ENH_GAME, "ascended", {}).main).toHaveLength(0);
    expect(projectPieceForReforge(gearPiece("exclusive"), ENH_GAME, "ascended", {}).main).toHaveLength(0);
  });
});

/* ─────────────────────────────────────────────────────────────────────────
 * REFORGE BUDGET PER MODE — the R count baked into each label. classic = R6,
 * the two ascended modes = R9 (ascension's +3). +10R9 differs from +10R6 ONLY
 * by these 3 extra reforge ticks (same +10 main, no passive).
 * ───────────────────────────────────────────────────────────────────────── */
describe("projectPieceForReforge — reforge budget per mode", () => {
  // 4 subs at LV1 (cap 6 → 5 ticks of headroom each = 20 total), so the only
  // limit on distributed reforges is the mode's fixed budget. Empty priority +
  // equal per-tick → ties resolve by capacity; total added ticks == budget.
  const fourSubs = (): RolledStat[] => [
    { stat: "atkPct", value: 1, percent: true, ticks: 1 },
    { stat: "critRate", value: 1, percent: true, ticks: 1 },
    { stat: "critDmg", value: 1, percent: true, ticks: 1 },
    { stat: "effRes", value: 1, percent: true, ticks: 1 },
  ];
  // reforgeCount 0 → the whole budget is `remaining` (simulateReforges spends
  // `budget − piece.reforgeCount`), so the distributed total equals the budget.
  const totalReforge = (mode: "classic" | "ascended10" | "ascended") =>
    projectPieceForReforge({ ...gearPiece("weapon", { subs: fourSubs() }), reforgeCount: 0 }, ENH_GAME, mode, {})
      .subs.reduce((n, s) => n + (s.reforgeTicks ?? 0), 0);

  it("classic (+10R6) distributes 6 ticks", () => expect(totalReforge("classic")).toBe(6));
  it("ascended10 (+10R9) distributes 9 ticks — ascension's +3", () => expect(totalReforge("ascended10")).toBe(9));
  it("ascended (+15R9) distributes 9 ticks", () => expect(totalReforge("ascended")).toBe(9));
});

/* ─────────────────────────────────────────────────────────────────────────
 * EACH PIECE AT ITS OWN CEILING — only a 6★ `unique` piece ascends
 * (`CItem.IsSingularityActivate`); anything else stops at +10, at its own
 * reforge budget (star under 6★, 6 for a 6★), with no Singularity passive.
 * ───────────────────────────────────────────────────────────────────────── */
describe("projectPieceForReforge — each piece at its own ceiling", () => {
  // Real enhance factors (non-zero) so the +10 → +15 main-stat step shows.
  const REAL_ENH_GAME = {
    enhance: { enhanceFactor: 0.1, tierFactor: 0.05, maxEnhanceLevel: 10, singularity: { activation: 0.1, steps: [0.02, 0.02, 0.02, 0.02, 0.02] }, expCurves: {} },
  } as unknown as GameData;
  const fourSubs = (): RolledStat[] => [
    { stat: "atkPct", value: 1, percent: true, ticks: 1 },
    { stat: "critRate", value: 1, percent: true, ticks: 1 },
    { stat: "critDmg", value: 1, percent: true, ticks: 1 },
    { stat: "effRes", value: 1, percent: true, ticks: 1 },
  ];
  const at = (o: Partial<GearPiece>): GearPiece =>
    ({ ...gearPiece("weapon", { subs: fourSubs(), main: [{ stat: "atk", value: 600, percent: false, source: "option" }] }), reforgeCount: 0, ...o });
  const reforged = (p: GearPiece): number => p.subs.reduce((n, s) => n + (s.reforgeTicks ?? 0), 0);

  it("a 5★ in +10R6 gets its 5 reforges", () => {
    const out = projectPieceForReforge(at({ star: 5 }), REAL_ENH_GAME, "classic", {});
    expect(out.reforgeCount).toBe(5);
    expect(reforged(out)).toBe(5);
  });

  it("a 5★ in +15R9 stays +10 with 5 reforges and no passive", () => {
    const out = projectPieceForReforge(at({ star: 5 }), REAL_ENH_GAME, "ascended", {});
    expect(out.enhanceLevel).toBe(10);
    expect(out.ascended).toBe(false);
    expect(out.reforgeCount).toBe(5);
    expect(reforged(out)).toBe(5);
    expect(out.main.some((m) => m.source === "singularity")).toBe(false);
    expect(out.main[0]!.value).toBe(600); // already +10: main untouched
  });

  it("a 6★ `rare` in +15R9 stays +10 with 6 reforges and no passive", () => {
    const out = projectPieceForReforge(at({ rarity: "rare" }), REAL_ENH_GAME, "ascended", {});
    expect(out.enhanceLevel).toBe(10);
    expect(out.ascended).toBe(false);
    expect(out.reforgeCount).toBe(6);
    expect(out.main.some((m) => m.source === "singularity")).toBe(false);
  });

  it("a 6★ `rare` in +10R9 gets 6 reforges, not 9", () => {
    expect(projectPieceForReforge(at({ rarity: "rare" }), REAL_ENH_GAME, "ascended10", {}).reforgeCount).toBe(6);
  });

  it("a 6★ `unique` in +15R9 still goes to +15, 9 reforges, with the passive", () => {
    const out = projectPieceForReforge(at({}), REAL_ENH_GAME, "ascended", {});
    expect(out.enhanceLevel).toBe(15);
    expect(out.ascended).toBe(true);
    expect(out.reforgeCount).toBe(9);
    expect(out.main.some((m) => m.source === "singularity")).toBe(true);
    expect(out.main[0]!.value).toBeGreaterThan(600);
  });

  it("pieceReforgePlan reads the game's budget: star under 6★, 6, or 9 for a 6★ `unique` that ascends", () => {
    expect(pieceReforgePlan(at({ star: 4 }), "ascended10").budget).toBe(4);
    expect(pieceReforgePlan(at({}), "classic").budget).toBe(6);
    expect(pieceReforgePlan(at({}), "ascended10").budget).toBe(9);
    expect(pieceReforgePlan(at({ star: 5 }), "ascended").ceiling).toEqual({ enhanceLevel: 10, ascended: false, singularityLevel: 0 });
  });
});

describe("maxedFloorOf / meetsMaxedFloor — the 'Maxed only' investment floor", () => {
  // The talisman's own enhance ceiling (`enhance.maxEnhanceLevel` in the contract).
  const TALISMAN_MAX = 10;
  // A piece at a given (enhance, reforgeCount) state.
  const at = (enhanceLevel: number, reforgeCount: number): GearPiece =>
    ({ ...gearPiece("weapon"), enhanceLevel, reforgeCount });

  it("toggle off or reforge 'disable' → no gate (pieces in their current state)", () => {
    expect(maxedFloorOf(false, "ascended")).toBeNull();
    expect(maxedFloorOf(true, "disable")).toBeNull();
    expect(meetsMaxedFloor(at(0, 0), "weapon", null, TALISMAN_MAX)).toBe(true); // +0 piece admitted
  });

  it("+10R6: admits +10r6 and better, rejects below on either axis", () => {
    const floor = maxedFloorOf(true, "classic")!;
    expect(meetsMaxedFloor(at(10, 6), "weapon", floor, TALISMAN_MAX)).toBe(true);  // exactly the floor
    expect(meetsMaxedFloor(at(15, 9), "weapon", floor, TALISMAN_MAX)).toBe(true);  // "or better"
    expect(meetsMaxedFloor(at(9, 6), "weapon", floor, TALISMAN_MAX)).toBe(false);  // enhance short
    expect(meetsMaxedFloor(at(10, 5), "weapon", floor, TALISMAN_MAX)).toBe(false); // reforges short
  });

  it("+10R9: needs 9 reforges done — a +10r6 non-ascended piece is out", () => {
    const floor = maxedFloorOf(true, "ascended10")!;
    expect(meetsMaxedFloor(at(10, 9), "weapon", floor, TALISMAN_MAX)).toBe(true);  // ascended-for-reforges
    expect(meetsMaxedFloor(at(15, 9), "weapon", floor, TALISMAN_MAX)).toBe(true);
    expect(meetsMaxedFloor(at(10, 6), "weapon", floor, TALISMAN_MAX)).toBe(false);
  });

  it("+15R9: only +15 with 9 reforges", () => {
    const floor = maxedFloorOf(true, "ascended")!;
    expect(meetsMaxedFloor(at(15, 9), "weapon", floor, TALISMAN_MAX)).toBe(true);
    expect(meetsMaxedFloor(at(10, 9), "weapon", floor, TALISMAN_MAX)).toBe(false); // +10 ascended, not +15
    expect(meetsMaxedFloor(at(15, 6), "weapon", floor, TALISMAN_MAX)).toBe(false);
  });

  it("talisman is gated on enhance only (gems replace reforge), at most on its +10 ceiling", () => {
    // +15R9: a talisman has no Singularity and stops at +10 — a +15 floor
    // emptied its pool, so every +15R9 "Maxed only" solve returned 0 builds.
    const floor = maxedFloorOf(true, "ascended")!;
    expect(meetsMaxedFloor(at(10, 0), "ooparts", floor, TALISMAN_MAX)).toBe(true);
    expect(meetsMaxedFloor(at(9, 0), "ooparts", floor, TALISMAN_MAX)).toBe(false);
    // The armor still needs the real +15.
    expect(meetsMaxedFloor(at(10, 9), "helmet", floor, TALISMAN_MAX)).toBe(false);
    // +10R6: the talisman floor is +10, below its ceiling.
    const classic = maxedFloorOf(true, "classic")!;
    expect(meetsMaxedFloor(at(10, 0), "ooparts", classic, TALISMAN_MAX)).toBe(true);
    expect(meetsMaxedFloor(at(9, 0), "ooparts", classic, TALISMAN_MAX)).toBe(false);
  });

  // The floor is the piece's own ceiling in the mode (`pieceReforgePlan`).
  const of = (o: Partial<GearPiece>, enhanceLevel: number, reforgeCount: number): GearPiece =>
    ({ ...gearPiece("weapon"), ...o, enhanceLevel, reforgeCount });

  it("a 5★ is maxed at +10 with its own 5 reforges", () => {
    const floor = maxedFloorOf(true, "classic")!;
    expect(meetsMaxedFloor(of({ star: 5 }, 10, 5), "weapon", floor, TALISMAN_MAX)).toBe(true);
    expect(meetsMaxedFloor(of({ star: 5 }, 10, 4), "weapon", floor, TALISMAN_MAX)).toBe(false);
    expect(meetsMaxedFloor(of({ star: 5 }, 9, 5), "weapon", floor, TALISMAN_MAX)).toBe(false);
  });

  it("a 6★ that can't ascend (not `unique`) is maxed at +10 R6 in every mode", () => {
    const floor = maxedFloorOf(true, "ascended")!;
    expect(meetsMaxedFloor(of({ rarity: "rare" }, 10, 6), "weapon", floor, TALISMAN_MAX)).toBe(true);
    expect(meetsMaxedFloor(of({ rarity: "rare" }, 10, 5), "weapon", floor, TALISMAN_MAX)).toBe(false);
    // A 6★ `unique` still needs the mode's state: +10 R6 is short of +10R9.
    expect(meetsMaxedFloor(of({}, 10, 6), "weapon", maxedFloorOf(true, "ascended10")!, TALISMAN_MAX)).toBe(false);
  });

  it("a piece with no star (absent from the contract) keeps the mode's floor", () => {
    const floor = maxedFloorOf(true, "classic")!;
    expect(meetsMaxedFloor(of({ star: null }, 10, 6), "weapon", floor, TALISMAN_MAX)).toBe(true);
    expect(meetsMaxedFloor(of({ star: null }, 10, 0), "weapon", floor, TALISMAN_MAX)).toBe(false);
  });
});

/* ─────────────────────────────────────────────────────────────────────────
 * TOP-K HEAP — guards that the heap keeps the K highest-scoring builds
 * across a stream of pushes. Silent regressions would drop better builds
 * for worse ones — only visible by comparing solve outputs side-by-side,
 * so we test it directly.
 * ───────────────────────────────────────────────────────────────────────── */

/** Helper: build a placeholder SolveBuild with just the heap key set. */
function buildWithScore(score: number, cp = 0): SolveBuild {
  return {
    pieceUids: [],
    gemAllocation: { talisman: [], ee: [] },
    finalStats: { atk: 0, def: 0, hp: 0, spd: 0, critRate: 0, critDmg: 0,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 },
    ratings: { hps: 0, ehp: 0, ehps: 0, dmg: 0, dmgs: 0, mcd: 0, mcds: 0, dmgh: 0 },
    score, cp, upg: 0,
  };
}

describe("TopKHeap", () => {
  it("keeps top-K by score in SOLVE mode", () => {
    const heap = new TopKHeap(3, "score");
    [5, 10, 3, 7, 1, 8, 2].forEach((s) => heap.push(buildWithScore(s)));
    const out = heap.toSorted();
    expect(out.map((b) => b.score)).toEqual([10, 8, 7]);
  });

  it("keeps top-K by cp in SOLVE CP mode", () => {
    const heap = new TopKHeap(2, "cp");
    [50, 100, 30, 70].forEach((cp) => heap.push(buildWithScore(999, cp)));
    expect(heap.toSorted().map((b) => b.cp)).toEqual([100, 70]);
  });

  it("never grows beyond K capacity", () => {
    const heap = new TopKHeap(5, "score");
    for (let i = 0; i < 100; i++) heap.push(buildWithScore(i));
    expect(heap.toSorted()).toHaveLength(5);
    expect(heap.toSorted().map((b) => b.score)).toEqual([99, 98, 97, 96, 95]);
  });

  it("returns fewer than K when fewer pushes happened", () => {
    const heap = new TopKHeap(10, "score");
    [5, 3, 8].forEach((s) => heap.push(buildWithScore(s)));
    expect(heap.toSorted().map((b) => b.score)).toEqual([8, 5, 3]);
  });

  it("ex aequo builds are ordered by pieceUids, whatever the push order", () => {
    const tied = (uid: string) => ({ ...buildWithScore(100), pieceUids: [uid, "t"] });
    const a = new TopKHeap(2, "score");
    ["c", "a", "b"].forEach((u) => a.push(tied(u)));
    const b = new TopKHeap(2, "score");
    ["b", "c", "a"].forEach((u) => b.push(tied(u)));
    expect(a.toSorted().map((x) => x.pieceUids[0])).toEqual(["a", "b"]);
    expect(b.toSorted().map((x) => x.pieceUids[0])).toEqual(["a", "b"]);
  });

  it("compareBuilds — the merge order: objective first, pieceUids on a tie", () => {
    const b = (s: number, uid: string) => ({ ...buildWithScore(s), pieceUids: [uid] });
    const sorted = [b(100.2, "a"), b(100.4, "z"), b(100.2, "b")].sort((x, y) => compareBuilds(x, y, "score"));
    expect(sorted.map((x) => x.pieceUids[0])).toEqual(["z", "a", "b"]);
  });

  it("CP mode treats null cp as -Infinity (never wins a slot)", () => {
    const heap = new TopKHeap(2, "cp");
    heap.push({ ...buildWithScore(0, 100), cp: null });
    heap.push(buildWithScore(0, 50));
    heap.push(buildWithScore(0, 30));
    // The null-cp build should be excluded; only the two with real cp.
    const out = heap.toSorted();
    expect(out.map((b) => b.cp)).toEqual([50, 30]);
  });
});

describe("TopKHeap — talisman variants capped per worker", () => {
  /** Build with a given 6-gear signature + talisman uid (talisman is LAST). */
  const bld = (gear: string, talisman: string, score: number): SolveBuild =>
    ({ ...buildWithScore(score), pieceUids: [...gear.split(","), talisman] });

  it("variants of one gear combo no longer crowd a distinct combo out of the top-K", () => {
    const pushAll = (heap: TopKHeap) => {
      heap.push(bld("w1,h,a,g,b,acc", "t1", 90));
      heap.push(bld("w1,h,a,g,b,acc", "t2", 85));
      heap.push(bld("w1,h,a,g,b,acc", "t3", 80));
      heap.push(bld("w2,h,a,g,b,acc", "t1", 70));
    };
    // Without the cap the K=2 heap keeps two variants of w1; the merge-time
    // collapse then folds them to one and w2 is gone.
    const uncapped = new TopKHeap(2, "score");
    pushAll(uncapped);
    expect(collapseTalismanVariants(uncapped.toSorted(), 1).map((b) => b.score)).toEqual([90]);
    // With the same cap at the heap, w2 survives the worker's cut.
    const capped = new TopKHeap(2, "score", 1);
    pushAll(capped);
    expect(capped.toSorted().map((b) => b.score)).toEqual([90, 70]);
  });

  it("a better variant replaces the worst of its signature, not another combo", () => {
    const heap = new TopKHeap(3, "score", 2);
    heap.push(bld("w1,h,a,g,b,acc", "t1", 50));
    heap.push(bld("w1,h,a,g,b,acc", "t2", 60));
    heap.push(bld("w2,h,a,g,b,acc", "t1", 40));
    heap.push(bld("w1,h,a,g,b,acc", "t3", 70)); // w1 full → evicts its 50, keeps w2's 40
    heap.push(bld("w1,h,a,g,b,acc", "t4", 55)); // below w1's worst (60) → rejected
    expect(heap.toSorted().map((b) => `${b.pieceUids[0]}:${b.score}`)).toEqual(["w1:70", "w1:60", "w2:40"]);
  });

  it("same result as the uncapped heap + merge collapse when nothing is lost", () => {
    const builds = [
      bld("w1,h,a,g,b,acc", "t1", 90), bld("w2,h,a,g,b,acc", "t1", 88), bld("w1,h,a,g,b,acc", "t2", 85),
      bld("w3,h,a,g,b,acc", "t1", 80), bld("w1,h,a,g,b,acc", "t3", 75), bld("w1,h,a,g,b,acc", "t4", 70),
      bld("w2,h,a,g,b,acc", "t2", 65),
    ];
    const uncapped = new TopKHeap(100, "score");
    const capped = new TopKHeap(100, "score", 3);
    for (const b of [...builds].reverse()) { uncapped.push(b); capped.push(b); }
    expect(capped.toSorted()).toEqual(collapseTalismanVariants(uncapped.toSorted(), 3));
  });
});

describe("STAT_TO_PRIORITY", () => {
  it("collapses flat/% variants to their canonical axis key (now unified on engine names)", () => {
    // Post-unification: the only non-identity mappings are the flat/% collapses;
    // the former crit/dmg/res renames are gone (critRate stays critRate, etc.).
    expect(STAT_TO_PRIORITY.atkPct).toBe("atk");
    expect(STAT_TO_PRIORITY.defPct).toBe("def");
    expect(STAT_TO_PRIORITY.hpPct).toBe("hp");
    expect(STAT_TO_PRIORITY.critRate).toBe("critRate");
    expect(STAT_TO_PRIORITY.critDmg).toBe("critDmg");
    expect(STAT_TO_PRIORITY.effRes).toBe("effRes");
    expect(STAT_TO_PRIORITY.dmgReduce).toBe("dmgReduce");
    expect(STAT_TO_PRIORITY.critDmgReduce).toBe("critDmgReduce");
  });

  it("user keys round-trip to themselves", () => {
    for (const userKey of Object.keys(STAT_NORMS)) {
      // The corresponding engine key (if it differs) maps back to userKey.
      // We don't enforce a full bijection; just check it doesn't accidentally
      // remap user keys to something else.
      const mapped = STAT_TO_PRIORITY[userKey] ?? userKey;
      expect(STAT_NORMS[mapped]).toBeDefined();
    }
  });
});

/* ─────────────────────────────────────────────────────────────────────────
 * CP — defensive clamps in the in-game CalcBattlePower mirror.
 * ───────────────────────────────────────────────────────────────────────── */

describe("calcBattlePower", () => {
  const baseStats = {
    atk: 1000, def: 500, hp: 10000, spd: 100,
    critRate: 50, critDmg: 150, eff: 100, effRes: 100,
    dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0,
  };
  const args = (skills: { first: number; second: number; ultimate: number; chainPassive: number }) => ({
    stats: baseStats,
    showUIStar: 0, starPlus: 0,
    skills,
    ee: null, ooparts: null,
    fused: false,
  });

  it("all skills at Lv1 contribute no CP; first=0 is clamped, never negative", () => {
    // Every skill starts at Lv1 in-game and counts as (level − 1) × 100, so a
    // fresh all-Lv1 character adds 0 skill CP (verified on Flamberge: all-Lv1
    // → in-game 6085 with skillSum 0). A parse glitch giving first=0 must clamp
    // to 0, not subtract 100.
    const cpAllLv1 = calcBattlePower(args({ first: 1, second: 1, ultimate: 1, chainPassive: 1 }));
    const cpZero = calcBattlePower(args({ first: 0, second: 0, ultimate: 0, chainPassive: 0 }));
    expect(cpAllLv1).toBe(cpZero);
  });

  it("each skill level above 1 adds 100 CP (symmetric across all four)", () => {
    // Flamberge: S1 Lv1/2/3 → CP 6085/6185/6285 (+100 per level from Lv1).
    const base = calcBattlePower(args({ first: 1, second: 1, ultimate: 1, chainPassive: 1 }));
    const s1Lv3 = calcBattlePower(args({ first: 3, second: 1, ultimate: 1, chainPassive: 1 }));
    expect(s1Lv3).toBe(base + 200); // (3−1) × 100
    const allLv5 = calcBattlePower(args({ first: 5, second: 5, ultimate: 5, chainPassive: 5 }));
    expect(allLv5).toBe(base + 1600); // 4 × (5−1) × 100
  });

  it("critDmgRed (ECDR) contributes to the defR multiplier", () => {
    // Pre-fix bug: ecdrRaw was hardcoded to 0, so CDR was free CP for the
    // user but invisible to the solver — builds stacking CDR were silently
    // undervalued vs equivalent crit/atk builds.
    const skills = { first: 4, second: 0, ultimate: 0, chainPassive: 0 };
    const noCdr = calcBattlePower({ ...args(skills), stats: { ...baseStats, critDmgReduce: 0 } });
    const withCdr = calcBattlePower({ ...args(skills), stats: { ...baseStats, critDmgReduce: 40 } });
    expect(withCdr).toBeGreaterThan(noCdr);
  });

  it("makeCpEvaluator is bit-identical to calcBattlePower (hot-loop CP path)", () => {
    // The solver's SOLVE-CP hot loop uses a prepared evaluator that captures
    // the constant star/skill/EE/fusion bonuses once. It MUST return exactly
    // the same integer as the all-inline calcBattlePower for every combo, or
    // SOLVE CP would rank/round differently than the validated formula.
    const ee = { enhanceLevel: 12 } as Parameters<typeof calcBattlePower>[0]["ee"];
    const oo = { enhanceLevel: 9, star: 6 } as Parameters<typeof calcBattlePower>[0]["ooparts"];
    const consts = { showUIStar: 5, starPlus: 2, skills: { first: 5, second: 3, ultimate: 4, chainPassive: 2 }, ee, fused: true };
    const evalCp = makeCpEvaluator(consts);
    // Sweep a range of stat profiles — crit cap, high CHD, PEN, CDR, off-stat.
    const profiles = [
      baseStats,
      { ...baseStats, critRate: 100, critDmg: 300, pen: 60 },
      { ...baseStats, critRate: 130, critDmg: 80, dmgUp: 40, dmgReduce: 30, critDmgReduce: 25 },
      { ...baseStats, atk: 4321, def: 1234, hp: 56789, spd: 257, eff: 312, effRes: 287 },
      { ...baseStats, atk: 0, def: 0, hp: 0, spd: 0, critRate: 0, critDmg: 0, eff: 0, effRes: 0 },
    ];
    for (const stats of profiles) {
      expect(evalCp(stats, oo)).toBe(calcBattlePower({ ...consts, stats, ooparts: oo }));
      expect(evalCp(stats, null)).toBe(calcBattlePower({ ...consts, stats, ooparts: null }));
    }
  });
});

/* ─────────────────────────────────────────────────────────────────────────
 * CRC overflow — CRC > 100 is wasted in-game; ratings and the score must
 * cap to 100% to avoid rewarding non-existent crit rate.
 * ───────────────────────────────────────────────────────────────────────── */

describe("crc clamp at 100%", () => {
  it("computeCheapRatings clamps CRC at 100% in dmg / dmgs (in-game cap)", () => {
    // Pre-fix bug: 115% CRC was credited as 1.15× damage even though the
    // 15% overflow is wasted in-game.
    const at100 = { atk: 1000, def: 0, hp: 0, spd: 100, critRate: 100, critDmg: 200,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    const at115 = { ...at100, critRate: 115 };
    expect(computeCheapRatings(at100).dmg).toBe(computeCheapRatings(at115).dmg);
    expect(computeCheapRatings(at100).dmgs).toBe(computeCheapRatings(at115).dmgs);
  });

  it("computeScore clamps CRC at 100% — overflow doesn't inflate the score", () => {
    const fs100 = { atk: 0, def: 0, hp: 0, spd: 0, critRate: 100, critDmg: 0,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    const fs150 = { ...fs100, critRate: 150 };
    expect(computeScore(fs100, { critRate: 3 })).toBe(computeScore(fs150, { critRate: 3 }));
  });

  it("computeScore clamps PEN at 100% too — registry capAt100, same as the damage model", () => {
    // Pre-fix bug: only critRate was hardcoded; a 115% PEN build earned +15%
    // phantom score on points the damage model (PPR §1.2) treats as wasted.
    const fs100 = { atk: 0, def: 0, hp: 0, spd: 0, critRate: 0, critDmg: 0,
      eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 100, critDmgReduce: 0 };
    const fs115 = { ...fs100, pen: 115 };
    expect(computeScore(fs100, { pen: 3 })).toBe(computeScore(fs115, { pen: 3 }));
    // Uncapped axes still score their overflow (sanity: the clamp is cap-gated).
    const chd250 = { ...fs100, pen: 0, critDmg: 250 };
    const chd300 = { ...chd250, critDmg: 300 };
    expect(computeScore(chd300, { critDmg: 3 })).toBeGreaterThan(computeScore(chd250, { critDmg: 3 }));
  });
});

describe("computeCheapRatings — noCrit heroes", () => {
  // A no-crit hero can never land a crit, so CHC/CHD must not move its
  // offensive ratings (Rhona / K.Tamamo / G.Nella).
  const fs = { atk: 1000, def: 0, hp: 0, spd: 100, critRate: 80, critDmg: 250,
    eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };

  it("dmg ignores crit → equals the bare non-crit hit (ATK × penMult)", () => {
    // pCrit forced to 0 → drFactor = 1.0 → dmg = ATK = 1000, regardless of CHC/CHD.
    expect(computeCheapRatings(fs, "atk", undefined, true).dmg).toBe(1000);
    // Crit-capable hero with the SAME stats scores higher (crit upside cashed in).
    expect(computeCheapRatings(fs, "atk", undefined, false).dmg).toBeGreaterThan(1000);
  });

  it("mcd collapses to the non-crit hit (no 100%-crit ceiling to reach)", () => {
    const r = computeCheapRatings(fs, "atk", undefined, true);
    expect(r.mcd).toBe(r.dmg);   // mcdFactor === drFactor when noCrit
    expect(r.mcd).toBe(1000);
  });

  it("CHC/CHD are inert for a noCrit hero — varying them doesn't change dmg", () => {
    const lowCrit = { ...fs, critRate: 0, critDmg: 100 };
    const highCrit = { ...fs, critRate: 100, critDmg: 300 };
    expect(computeCheapRatings(lowCrit, "atk", undefined, true).dmg)
      .toBe(computeCheapRatings(highCrit, "atk", undefined, true).dmg);
  });

  it("dmgUp still applies (it's not a crit term)", () => {
    // drFactor = 1 + dmgUp/100 = 1.2 → dmg = 1200 even with no crit.
    expect(computeCheapRatings({ ...fs, dmgUp: 20 }, "atk", undefined, true).dmg).toBeCloseTo(1200);
  });
});

/* ─────────────────────────────────────────────────────────────────────────
 * REFORGE BUDGET — 6★ ascended (Singularity) pieces get +3 reforges
 * on top of the regular star count.
 * ───────────────────────────────────────────────────────────────────────── */

describe("simulateReforges — 6★ ascended budget", () => {
  it("6★ ascended grants +3 reforges on top of the 6 default → 9 total", () => {
    // Pre-fix bug: max budget was always `star` (6), under-using 3 ticks
    // of headroom on the standard endgame piece.
    const p: GearPiece = {
      ...piece(6, 0, [
        { stat: "atkPct", value: 4, percent: true, ticks: 1 },   // perTick = 4, room → cap at 6
        { stat: "critRate", value: 1, percent: true, ticks: 1 }, // perTick = 1
      ]),
      ascended: true,
    };
    const sim = simulateReforges(p, { atk: 3 });
    const atk = sim.subs.find((s) => s.stat === "atkPct")!;
    const crc = sim.subs.find((s) => s.stat === "critRate")!;
    // 9 reforges: ATK absorbs 5 (1→6 cap), CHC absorbs 4 (1→5)
    expect(atk.ticks).toBe(6);
    expect(crc.ticks).toBe(5);
  });

  it("6★ non-ascended sticks to the 6-reforge budget", () => {
    const p = piece(6, 0, [
      { stat: "atkPct", value: 4, percent: true, ticks: 1 },
      { stat: "critRate", value: 1, percent: true, ticks: 1 },
    ]); // ascended: false by default in `piece()`
    const sim = simulateReforges(p, { atk: 3 });
    const atk = sim.subs.find((s) => s.stat === "atkPct")!;
    const crc = sim.subs.find((s) => s.stat === "critRate")!;
    // 6 reforges only: ATK absorbs 5 → cap at 6; CHC absorbs 1 → 2
    expect(atk.ticks).toBe(6);
    expect(crc.ticks).toBe(2);
  });

  it("budget override forces the given budget regardless of real star", () => {
    // The override wins over the piece's own budget (the reforge projection
    // passes `pieceReforgePlan`'s, which never exceeds the piece's own).
    const p = piece(3, 0, [
      { stat: "atkPct", value: 4, percent: true, ticks: 1 },   // → cap at 6 (5 ticks)
      { stat: "critRate", value: 1, percent: true, ticks: 1 }, // → absorbs the other 4
    ]);
    const sim = simulateReforges(p, { atk: 3 }, 9);
    const atk = sim.subs.find((s) => s.stat === "atkPct")!;
    const crc = sim.subs.find((s) => s.stat === "critRate")!;
    expect(atk.ticks).toBe(6);
    expect(crc.ticks).toBe(5); // 9 total − 4 into atk
  });
});

describe("toUiPiece — reforge max", () => {
  it("reads the game's budget: 9 for a 6★ ascended, the star otherwise", () => {
    expect(toUiPiece({ ...piece(6, 7, []), ascended: true }).reforge).toEqual({ n: 7, max: 9 });
    expect(toUiPiece(piece(6, 6, [])).reforge.max).toBe(6);
    expect(toUiPiece(piece(5, 2, [])).reforge.max).toBe(5);
  });
});

describe("collapseTalismanVariants — talisman-noise dedup at merge", () => {
  /** Build with a given 6-gear signature + talisman uid (talisman is LAST). */
  const bld = (gear: string, talisman: string, score: number): SolveBuild =>
    ({ ...buildWithScore(score), pieceUids: [...gear.split(","), talisman] });

  it("keeps at most k builds per 6-gear signature, in sorted order", () => {
    // Same gear combo × 5 talismans (sorted desc) — only the best 3 survive.
    const sorted = [90, 80, 70, 60, 50].map((s, i) => bld("w,h,a,g,b,acc", `t${i}`, s));
    const out = collapseTalismanVariants(sorted, 3);
    expect(out.map((b) => b.score)).toEqual([90, 80, 70]);
  });

  it("different gear signatures don't collapse into each other", () => {
    const sorted = [
      bld("w1,h,a,g,b,acc", "t1", 90),
      bld("w2,h,a,g,b,acc", "t1", 85), // different weapon → own signature
      bld("w1,h,a,g,b,acc", "t2", 80),
    ];
    const out = collapseTalismanVariants(sorted, 1);
    expect(out.map((b) => b.score)).toEqual([90, 85]); // one per signature
  });

  it("k ≤ 0 disables the collapse", () => {
    const sorted = [bld("w,h,a,g,b,acc", "t1", 90), bld("w,h,a,g,b,acc", "t2", 80)];
    expect(collapseTalismanVariants(sorted, 0)).toBe(sorted);
  });
});

describe("computeCheapRatings — best-skill factor", () => {
  const base = { atk: 1000, def: 500, hp: 8000, spd: 100, critRate: 50, critDmg: 200,
    eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };

  it("scales dmg/dmgs/mcd/mcds by the factor, leaves dmgh / hps / ehp / ehps untouched", () => {
    const one = computeCheapRatings(base, "atk", undefined, false, 1);
    const r = computeCheapRatings(base, "atk", undefined, false, 1.67);
    expect(r.dmg).toBeCloseTo(one.dmg * 1.67);
    expect(r.dmgs).toBeCloseTo(one.dmgs * 1.67);
    expect(r.mcd).toBeCloseTo(one.mcd * 1.67);
    expect(r.mcds).toBeCloseTo(one.mcds * 1.67);
    expect(r.dmgh).toBe(one.dmgh);
    expect(r.hps).toBe(one.hps);
    expect(r.ehp).toBe(one.ehp);
    expect(r.ehps).toBe(one.ehps);
  });

  it("defaults to ×1 — every existing call site keeps its numbers", () => {
    expect(computeCheapRatings(base)).toEqual(computeCheapRatings(base, "atk", undefined, false, 1));
  });

  it("applies AFTER dmgStat / dmgSec / noCrit (multiplies the whole base)", () => {
    const sec = [{ stat: "hp" as const, ratio: 0.03 }];
    const one = computeCheapRatings(base, "def", sec, true, 1);
    const r = computeCheapRatings(base, "def", sec, true, 2);
    expect(r.dmg).toBeCloseTo(one.dmg * 2);
    expect(r.mcd).toBe(r.dmg); // noCrit: mcd == dmg still holds under the factor
  });

  it("never moves the single-hero ranking: same order of builds for any positive factor", () => {
    const builds = [
      { ...base, atk: 1200, critRate: 30, critDmg: 180, pen: 0 },
      { ...base, atk: 1000, critRate: 80, critDmg: 250, pen: 10 },
      { ...base, atk: 900, critRate: 100, critDmg: 300, pen: 30, spd: 130 },
      { ...base, atk: 1500, critRate: 5, critDmg: 150, pen: 0, spd: 90 },
      { ...base, atk: 1100, critRate: 60, critDmg: 220, pen: 50, dmgUp: 15 },
    ];
    const order = (f: number, key: "dmg" | "dmgs" | "mcd" | "mcds") =>
      builds
        .map((b, i) => ({ i, v: computeCheapRatings(b, "atk", undefined, false, f)[key] }))
        .sort((a, b) => b.v - a.v)
        .map((x) => x.i);
    for (const key of ["dmg", "dmgs", "mcd", "mcds"] as const) {
      const ref = order(1, key);
      expect(order(1.67, key)).toEqual(ref);
      expect(order(0.86, key)).toEqual(ref);
      expect(order(3.864, key)).toEqual(ref);
    }
  });
});

/* ─────────────────────────────────────────────────────────────────────────
 * STAT FILTER MINIMUMS — the gems serve them before the priority
 * ───────────────────────────────────────────────────────────────────────── */

describe("solveChunk — the gems serve a stat filter's minimum before the priority", () => {
  // Hero: ATK 1000 without gear. Two weapons (+200 / +500 flat ATK), one
  // 5-slot Talisman whose socketed gems are five ATK% (6 % each, +60 ATK).
  // Priority on CHD: the default allocation puts the five CHD gems and drops
  // the ATK% ones (score 0, filler) — the reported bug.
  const sc = (baseValue: number): StatScaling => ({
    baseValue, evoValue: 0, awakValue: 0, awakPct: 0, transcendPct: 0, codexPct: 0, buffPct: 0, buffValue: 0,
  });
  const SCALING: ScalingMap = { atk: sc(1000), def: sc(500), hp: sc(5000), eff: sc(100), res: sc(100) };
  const BASELINE: FinalStatsBaseline = { spd: 100, chc: 5, chd: 50, pen: 0, dmgInc: 0, dmgRed: 0 };
  const SKILLS = { first: 1, second: 1, ultimate: 1, chainPassive: 1 };
  const roll = (s: string, value: number, percent: boolean): RolledStat => ({ stat: s as StatType, value, percent, ticks: 1, reforgeTicks: 0 });
  const piece = (slot: string, uid: string, main: RolledStat[] = [], subs: RolledStat[] = []): GearPiece => ({
    uid, itemId: 1, slot, setId: null, armorSetId: null, rarity: "epic", star: 6, name: uid, classLimit: null,
    breakthrough: 0, reforgeCount: 0, enhanceLevel: 15, singularityLevel: 0, ascended: false, locked: false,
    equippedBy: null, main, subs,
  } as unknown as GearPiece);
  const ATK_GEM = 1, CHD_GEM = 2;
  // Scored like `scoreGemPool` for `{ critDmg: 3 }`: CHD first, ATK% fillers.
  const SCORED: ScoredGem[] = [
    ...[0, 1, 2, 3, 4].map((): ScoredGem => ({ id: CHD_GEM, stat: "critDmg", value: 5, percent: true, score: 0.75 })),
    ...[0, 1, 2, 3, 4].map((): ScoredGem => ({ id: ATK_GEM, stat: "atkPct", value: 6, percent: true, score: 0, fill: 0 })),
  ];

  function ctxFor(
    statFilters: SolveFilters["statFilters"], mode: SolveMode = "score", priority: Record<string, number> = { critDmg: 3 },
    scored: ScoredGem[] = SCORED, talismanSubs: RolledStat[] = [0, 1, 2, 3, 4].map(() => roll("atkPct", 6, true)),
  ): SolveContext {
    const filters: SolveFilters = {
      options: { onlyMaxed: false, reforgeMode: "disable", equippedScope: "all", keepCurrent: false, allowBrokenSets: true },
      excludedHeroes: [], statFilters, ratingFilters: {}, priority, topPct: 100,
      mainPicks: {}, setPlans: [], excludedSets: [], weaponEffectPicks: {}, accessoryEffectPicks: {}, minQuality: null,
    };
    const req: SolveRequest = {
      type: "solve", solveId: 1, mode, heroUid: "hero",
      inventory: { gear: [], characters: [], presets: [] } as unknown as Inventory,
      game, userGeasLevels: null, userCodexLevel: null, heroPriority: {}, userSkills: SKILLS,
      filters, topK: 100, chunkIndex: 0, chunkCount: 1,
    };
    const def = allocateGems(scored, 5, 0);
    return {
      req, baseline: BASELINE, scaling: SCALING, ee: null, chaos: [], poolSizes: {}, scoredGems: scored,
      pools: {
        weapon: [piece("weapon", "w1", [roll("atk", 200, false)]), piece("weapon", "w2", [roll("atk", 500, false)])],
        helmet: [piece("helmet", "h")], armor: [piece("armor", "a")], gloves: [piece("gloves", "g")],
        boots: [piece("boots", "b")], accessory: [piece("accessory", "ac")],
        ooparts: [{ ...piece("ooparts", "t", [], talismanSubs), gemSlots: [1, 1, 1, 1, 1] }],
      },
      gemDeltaByTalismanSlots: new Map([[5, def.delta]]),
      gemAllocByTalismanSlots: new Map([[5, def.alloc]]),
      skills: SKILLS, starMeta: { showUIStar: 5, starPlus: 0, fused: false }, dmgStat: "atk", noCrit: false,
      skillFactor: 1, turnFactor: 1, setPlans: [], excludedSets: new Set(), allowBrokenSets: true,
      excludedWeaponEffects: new Set(), excludedAccessoryEffects: new Set(), reforgeTickWeights: null,
    } as unknown as SolveContext;
  }
  const byWeapon = (builds: SolveBuild[]) => new Map(builds.map((b) => [b.pieceUids[0]!, b]));

  it("without a filter: the priority's allocation, as before", async () => {
    const out = byWeapon((await solveChunk(ctxFor({}), 0, 1, 100)).builds);
    expect(out.get("w1")!.gemAllocation.talisman).toEqual([CHD_GEM, CHD_GEM, CHD_GEM, CHD_GEM, CHD_GEM]);
    expect(out.get("w1")!.finalStats.atk).toBe(1200);
    expect(out.get("w2")!.gemAllocation.talisman).toEqual([CHD_GEM, CHD_GEM, CHD_GEM, CHD_GEM, CHD_GEM]);
  });

  it("ATK ≥ 1400 reachable only with ATK gems: results exist, their allocation carries the ATK gems", async () => {
    const out = byWeapon((await solveChunk(ctxFor({ atk: { min: 1400 } }), 0, 1, 100)).builds);
    expect(out.size).toBe(2);
    // w1: 1200 → 200 short → four ATK% gems (+240), the last slot by priority.
    expect(out.get("w1")!.gemAllocation.talisman).toEqual([ATK_GEM, ATK_GEM, ATK_GEM, ATK_GEM, CHD_GEM]);
    expect(out.get("w1")!.finalStats.atk).toBe(1440);
    expect(out.get("w1")!.finalStats.critDmg).toBe(55);
    // w2 passes with the priority's allocation: untouched.
    expect(out.get("w2")!.gemAllocation.talisman).toEqual([CHD_GEM, CHD_GEM, CHD_GEM, CHD_GEM, CHD_GEM]);
    expect(out.get("w2")!.finalStats.atk).toBe(1500);
  });

  it("the worn Chaos reactor / module count on every build; a combat-only line does not", async () => {
    const ctx = ctxFor({});
    const reactor = piece("chaosReactor", "r", [roll("atkPct", 10, true), { stat: "dmgUp", value: 40, percent: true, fromBuff: true, combatOnly: true, source: "option" }]);
    const module = piece("chaosModule", "m", [{ stat: "dmgReduce", value: 50, percent: true, fromBuff: true, source: "chaosModule" }]);
    const without = byWeapon((await solveChunk(ctx, 0, 1, 100)).builds).get("w1")!;
    const withChaos = byWeapon((await solveChunk({ ...ctx, chaos: [reactor, module] }, 0, 1, 100)).builds).get("w1")!;
    expect(without.finalStats.atk).toBe(1200);
    expect(withChaos.finalStats.atk).toBe(1300);
    expect(withChaos.finalStats.dmgUp).toBe(without.finalStats.dmgUp);
    expect(withChaos.finalStats.dmgReduce).toBeGreaterThan(without.finalStats.dmgReduce);
    // They stay out of the build's pieces (kept as worn, not enumerated).
    expect(withChaos.pieceUids).toEqual(without.pieceUids);
  });

  it("SOLVE CP keeps its allocation, else the served or the socketed gems, whichever is worth more CP", async () => {
    const ctx = ctxFor({ atk: { min: 1400 } }, "cp", {});
    const out = byWeapon((await solveChunk(ctx, 0, 1, 100)).builds);
    expect(out.size).toBe(2);
    // Four ATK% gems and a CHD one beat the Talisman's five ATK%.
    expect(out.get("w1")!.gemAllocation.talisman).toEqual([ATK_GEM, ATK_GEM, ATK_GEM, ATK_GEM, CHD_GEM]);
    // Stronger gems in the Talisman (empty allocation = keep them).
    const strong = [0, 1, 2, 3, 4].map(() => roll("atkPct", 9, true));
    const kept = byWeapon((await solveChunk(ctxFor({ atk: { min: 1400 } }, "cp", {}, SCORED, strong), 0, 1, 100)).builds).get("w1")!;
    expect(kept.gemAllocation).toEqual({ talisman: [], ee: [] });
    expect(kept.cp!).toBeGreaterThan(out.get("w1")!.cp!);
    expect(out.get("w2")!.gemAllocation.talisman).toEqual([CHD_GEM, CHD_GEM, CHD_GEM, CHD_GEM, CHD_GEM]);
  });

  it("a bound needing four gems of a stat the default already feeds once: the shortfall is measured without gems", async () => {
    // Priority critDmg 3 + atk 1 with four CHD gems: the default allocation is
    // four CHD + one ATK% (w1: 1260 ATK). ATK ≥ 1440 needs four ATK% gems on
    // the gemless 1200. Measured on the 1260 sheet the shortfall was 180 →
    // three ATK% placed (1380, still short), and the socketed CHD gems don't
    // reach it either: the build was dropped.
    const scored: ScoredGem[] = [
      ...[0, 1, 2, 3].map((): ScoredGem => ({ id: CHD_GEM, stat: "critDmg", value: 5, percent: true, score: 0.75 })),
      ...[0, 1, 2, 3, 4].map((): ScoredGem => ({ id: ATK_GEM, stat: "atkPct", value: 6, percent: true, score: 0.15 })),
    ];
    const chdSubs = [0, 1, 2, 3, 4].map(() => roll("critDmg", 5, true));
    const ctx = ctxFor({ atk: { min: 1440 } }, "score", { critDmg: 3, atk: 1 }, scored, chdSubs);
    expect(ctx.gemAllocByTalismanSlots.get(5)!.talisman).toEqual([CHD_GEM, CHD_GEM, CHD_GEM, CHD_GEM, ATK_GEM]);
    const out = byWeapon((await solveChunk(ctx, 0, 1, 100)).builds);
    expect(out.size).toBe(2);
    expect(out.get("w1")!.gemAllocation.talisman).toEqual([ATK_GEM, ATK_GEM, ATK_GEM, ATK_GEM, CHD_GEM]);
    expect(out.get("w1")!.finalStats.atk).toBe(1440);
    expect(out.get("w1")!.finalStats.critDmg).toBe(55);
    // w2 passes with the default allocation (1500 + 60): untouched.
    expect(out.get("w2")!.gemAllocation.talisman).toEqual([CHD_GEM, CHD_GEM, CHD_GEM, CHD_GEM, ATK_GEM]);
    expect(out.get("w2")!.finalStats.atk).toBe(1560);
  });

  it("ATK ≤ 1350 passed by the ATK gems of the priority alone: as many as fit stay, the other slots go on", async () => {
    const scored: ScoredGem[] = SCORED.map((g) => (g.id === ATK_GEM ? { ...g, score: 0.9 } : { ...g, score: 0.5 })).sort((a, b) => b.score - a.score);
    const ctx = ctxFor({ atk: { max: 1350 } }, "score", { atk: 3, critDmg: 1 }, scored);
    expect(ctx.gemAllocByTalismanSlots.get(5)!.talisman).toEqual([ATK_GEM, ATK_GEM, ATK_GEM, ATK_GEM, ATK_GEM]);
    const out = byWeapon((await solveChunk(ctx, 0, 1, 100)).builds);
    // w1: 1200 bare, 60 a gem → two of them. w2 is past the bound without any.
    expect([...out.keys()]).toEqual(["w1"]);
    expect(out.get("w1")!.gemAllocation.talisman).toEqual([ATK_GEM, ATK_GEM, CHD_GEM, CHD_GEM, CHD_GEM]);
    expect(out.get("w1")!.finalStats.atk).toBe(1320);
  });

  it("a minimum out of reach with the served allocation and with the socketed gems: no result", async () => {
    // Best possible: w2 + five ATK% = 1800.
    const out = await solveChunk(ctxFor({ atk: { min: 1900 } }), 0, 1, 100);
    expect(out.builds).toHaveLength(0);
  });
});
