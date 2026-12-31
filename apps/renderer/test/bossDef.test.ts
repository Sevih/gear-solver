/// <reference types="node" />
// The boss's own DEF rates and Decreased Defense add up, as in the game
// (sevih, 31/12): base × (1 + rates − it), 0 at the least; but for a loss the
// game doesn't add to it (`BossTarget.defDownOnce`). The real bosses.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { GameData, GearEffect, GearPiece, Inventory } from "@gear-solver/core";
import { computeFinalStats, type ScalingMap } from "../src/lib/composeBuild.js";
import { finalizeBuilds, solveChunk, withGemsForColumn } from "../src/lib/solver/engine.js";
import { gearKeys } from "../src/lib/solver/gearEffects.js";
import type { SolveArgs } from "../src/lib/solver/orchestrator.js";
import { computeCheapRatings } from "../src/lib/solver/ratings.js";
import { inFight, resolveTarget, withTargetCounted, type TargetChoice, type TargetHeroDef } from "../src/lib/solver/target.js";
import type { SolveBuild, SolveRequestMsg, WorkerOutput } from "../src/lib/solver/types.js";
import { FILTERS, GAME as BASE, INV, SKILLS, SLOTS } from "./abfInventory.js";

const derived = (f: string): unknown => JSON.parse(readFileSync(new URL(`../../../data/derived/${f}`, import.meta.url), "utf8"));
const GAME = { ...BASE, bossTargets: derived("boss-targets.json"), gearEffects: derived("gear-effects.json") as Record<string, GearEffect[]> } as GameData;
const raid = (fight: string) => ({ mode: "guild-raid", boss: GAME.bossTargets!.modes["guild-raid"]!.bosses[fight]!.place!, fight, tier: "10" }) as const;
const TOD = GAME.bossTargets!.modes["dimensional-singularity"]!.bosses["60000004"]!;
TOD.defDownOnce ??= ["singularity_passive_td_b_1"]; // not in the table yet
const EPSILON: TargetChoice = { ...raid("SEASON3_MAIN"), on: { guild_raid_03_1_5_3: 1 } };
const TODDLER: TargetChoice = { mode: "dimensional-singularity", boss: "60000004", ex: null, on: { singularity_passive_td_b_1: 1 } };
const DARK = GAME.bossTargets!.modes["guild-raid"]!.bosses.SEASON4_MAIN!.geas!.find((g) => g.passives.some((p) => p.id === "geis_def_down_per_dark"))!.id;
/** Gornolf, with the Geas that takes 25 % of his DEF per Dark hero. */
const gornolf = (dark: number): TargetChoice => ({ ...raid("SEASON4_MAIN"), geas: [DARK], on: { geis_def_down_per_dark: dark } });
const DOWN = { "buff:bossDef": 50 };

const hero = { element: "CET_DARK", cls: "CCT_MAGE", bestSkill: { slot: "S3", factor: 1000 }, rotation: { factorPerTurn: 1000, cycle: 2, uses: { S1: 1, S2: 0, S3: 1 }, factors: { S1: 1000, S2: 0, S3: 1000 } } } as TargetHeroDef;
const none = { baseValue: 0, evoValue: 0, awakValue: 0, awakPct: 0, transcendPct: 0, codexPct: 0, buffPct: 0, buffValue: 0 };
const axis = (baseValue: number) => ({ ...none, baseValue });
const scaling = { atk: axis(4000), def: axis(1000), hp: axis(1000), eff: axis(100), res: none, spd: { value: 100, buffPct: 0 } } as unknown as ScalingMap;
/** The damage at 10 % PEN: `declared` in force, `pieces` worn. */
const dmg = (choice: TargetChoice, declared: Record<string, number> = {}, pieces: GearPiece[] = []): number => {
  const t = resolveTarget(GAME, choice, hero, null, declared)!;
  const f = computeFinalStats({ spd: 100, chc: 10, chd: 150, pen: 10, dmgInc: 0, dmgRed: 0 } as never, inFight(scaling, t, declared), pieces.map((p) => withTargetCounted(p, t)), null);
  return computeCheapRatings(f, "atk", undefined, false, 1, 1, t).dmg;
};
/** What going from a DEF of `a` to one of `b` multiplies the damage by. */
const ratio = (a: number, b: number) => (a * 0.9 + 1000) / (b * 0.9 + 1000);

describe("the boss's own DEF rates and Decreased Defense", () => {
  it("Planetary Control Unit Epsilon: +50% and −50% leave its DEF as it is", () => {
    const base = GAME.bossTargets!.modes["guild-raid"]!.bosses.SEASON3_MAIN!.tiers["10"]!.def;
    expect(resolveTarget(GAME, EPSILON, hero)!.def).toBe(base * 1.5);
    expect(dmg(EPSILON, DOWN) / dmg(EPSILON)).toBeCloseTo(ratio(base * 1.5, base), 9);
  });

  it("Gornolf: −25% per Dark hero and −50% leave none with two, never less", () => {
    const base = GAME.bossTargets!.modes["guild-raid"]!.bosses.SEASON4_MAIN!.tiers["10"]!.def;
    expect(dmg(gornolf(1), DOWN) / dmg(gornolf(1))).toBeCloseTo(ratio(base * 0.75, base * 0.25), 9);
    expect(dmg(gornolf(2), DOWN) / dmg(gornolf(2))).toBeCloseTo(ratio(base / 2, 0), 9);
    expect(dmg(gornolf(3), DOWN)).toBe(dmg(gornolf(2), DOWN));
  });

  it("Tyrant Toddler: his −50% and Decreased Defense are one, half his DEF stays", () => {
    const base = TOD.tiers.SSS!.def, alone = { ...TODDLER, on: {} };
    expect(dmg(TODDLER) / dmg(alone)).toBeCloseTo(ratio(base, base / 2), 9);
    expect(dmg(TODDLER, DOWN)).toBe(dmg(TODDLER));
    // Without a Ranger, Decreased Defense counts as on any boss.
    expect(dmg(alone, DOWN)).toBeCloseTo(dmg(TODDLER), 9);
  });

  it("the weapon's Decreased Defense counts the same, once with the declared one", () => {
    const weapon = { uid: "w", slot: "weapon", setId: "4023", breakthrough: 4, main: [], subs: [] } as unknown as GearPiece;
    for (const boss of [EPSILON, gornolf(1), TODDLER]) {
      const on = { ...boss, on: { ...boss.on, [gearKeys.named(17)]: 1 } };
      expect(dmg(on, {}, [weapon])).toBeCloseTo(dmg(boss, DOWN), 9);
      expect(dmg(on, DOWN, [weapon])).toBeCloseTo(dmg(boss, DOWN), 9);
    }
  });
});

// Two pieces per slot, ATK or PEN. The priority asks for PEN, and Top % keeps
// one piece per slot: the ATK ones are only found by the search on the damage.
const gear = [
  ...SLOTS.flatMap((slot) => {
    const model = INV.gear.find((g) => g.uid === `${slot}-A`)!;
    return [{ stat: "atk", value: 30, percent: false }, { stat: "pen", value: 8, percent: true }].map((sub) => ({ ...model, uid: `${slot}-${sub.stat}`, subs: [{ ...sub, ticks: 1 }] }) as unknown as GearPiece);
  }),
  INV.gear.find((g) => g.slot === "ooparts")!,
];
const inventory = { ...INV, gear } as Inventory;
class EngineWorker {
  onmessage: ((e: MessageEvent<WorkerOutput>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  postMessage(msg: SolveRequestMsg | { type: "init" | "cancel" }): void {
    if (msg.type !== "solve") return;
    const ctx = { req: { ...msg, game: GAME, inventory }, ...msg.precomputed };
    void solveChunk(ctx, msg.chunkIndex, msg.chunkCount, msg.topK).then(({ nearBuilds, ...r }) => this.onmessage?.({ data: {
      ...r, type: "result", solveId: msg.solveId,
      builds: finalizeBuilds(ctx, r.builds, msg.mode), columnBuilds: finalizeBuilds(ctx, withGemsForColumn(ctx, { ...r, nearBuilds }), msg.mode),
    } } as MessageEvent<WorkerOutput>));
  }
  terminate(): void {}
}
vi.mock("../src/workers/solver.worker.ts?worker", () => ({ default: EngineWorker }));
const { SolverOrchestrator } = await import("../src/lib/solver/orchestrator.js");
const best = async (topPct: number, buffs: Record<string, number>, target: TargetChoice): Promise<{ dmg: number; pen: number; rows: number }> => {
  const rows = await new Promise<SolveBuild[]>((resolve, reject) => {
    new SolverOrchestrator({ onProgress: () => {}, onResult: resolve, onError: (m) => reject(new Error(m)) }).solve({
      mode: "score", heroUid: "H", inventory, game: GAME, userGeasLevels: null, userCodexLevel: null, heroPriority: {}, userSkills: SKILLS, column: "dmg",
      filters: { ...FILTERS, priority: { pen: 3 }, topPct, target, buffs }, topN: 1000, topK: 1000,
    } as SolveArgs);
  });
  const top = rows.reduce((m, b) => (b.ratings.dmg > m.ratings.dmg ? b : m));
  return { dmg: top.ratings.dmg, pen: top.pieceUids.filter((u) => u.endsWith("-pen")).length, rows: rows.length };
};

describe("the search against a boss left without DEF", () => {
  it("finds the same best build pruned as in full: PEN pieces while it has some DEF, none without", async () => {
    // Gornolf with two Dark heroes: half his DEF, none under Decreased Defense
    // (a quarter if the two multiplied, where the PEN pieces still win).
    for (const [target, buffs, pen] of [[gornolf(2), {}, SLOTS.length], [gornolf(2), DOWN, 0], [TODDLER, DOWN, SLOTS.length]] as const) {
      const full = await best(100, buffs, target), pruned = await best(1e-7, buffs, target);
      expect(full.pen).toBe(pen);
      expect(pruned.dmg).toBe(full.dmg);
      expect(pruned.rows).toBeLessThan(full.rows);
    }
  });
});
