// Teams › Chaos Rift, the Rift plan (sevih, 22/12): one team per wave of the
// draw, each hero at most two waves, « Suggest », the Depths only when open.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChaosRiftTable, GameData, RiftState } from "@gear-solver/core";
import { RiftPlan } from "../src/screens/teams/RiftPlan.js";
import type { ModeView } from "../src/lib/teams/teamModes.js";
import type { Team } from "../src/lib/teams/teams.js";
import type { HeroUses } from "../src/lib/teams/riftUses.js";
import {
  atTier, depthsOpen, entriesLeft, heroWaves, missingNeeds, overusedIn, parseRiftPlans, pickedTeams, suggestPlans, wavesOf,
} from "../src/lib/teams/riftPlan.js";

const fight = (wave: number, boss: string, effects: number, gold: number) => ({ wave, boss, effects, gold, items: [{ id: "51002", count: 3 }] });
const TABLE: ChaosRiftTable = {
  heroUses: 2, depthsGauge: 10, entries: { daily: 1, buy: 1, price: 250 }, tiers: { 1: 1000, 5: 1200, 10: 1500 },
  effects: { 3: { desc: { en: "Boss Damage Reduction +50%" } } },
  bosses: { B: { needs: [{ element: "CET_FIRE", count: 2 }] } },
  draws: { 40: [fight(1, "A", 0, 30000), { ...fight(1, "B", 2, 60000), dropUp: true }, fight(2, "C", 1, 30000), fight(2, "D", 2, 80000), fight(3, "E", 2, 100000)], 58: [fight(1, "D", 0, 1), fight(2, "A", 0, 1), fight(3, "C", 0, 1)] },
};
const team = (id: string, ...uids: string[]) => ({ id, name: `Team ${id}`, createdAt: 1, members: uids.map((heroUid) => ({ heroUid })) }) as unknown as Team;
const ELEMENTS: Record<string, string> = { f1: "CET_FIRE", f2: "CET_FIRE", w1: "CET_WATER", w2: "CET_WATER", w3: "CET_WATER" };
const elementOf = (u: string) => ELEMENTS[u] ?? null;
const inRoster = (u: string) => u in ELEMENTS;
const by = (o: Record<string, Team[]>) => (b: string) => o[b] ?? [];
const waves = wavesOf(TABLE, 40);
const state = (o: Partial<RiftState> = {}): RiftState => ({
  draws: { rift: { group: 40, highest: 5, effects: { B: ["3", "99"] } }, depths: { group: 58, highest: 1, effects: {} } },
  run: null, played: 0, bought: 0, gauge: 3, at: "2026-12-22T08:00:00Z", ...o,
});
const NOW = Date.parse("2026-12-22T10:00:00Z");

describe("the rules", () => {
  it("waves of a draw, none for an unknown one", () => {
    expect(waves.map((w) => [w.wave, w.fights.map((f) => f.boss)])).toEqual([[1, ["A", "B"]], [2, ["C", "D"]], [3, ["E"]]]);
    expect(wavesOf(TABLE, 999)).toEqual([]);
  });
  it("entries of the day; those of an earlier day are over", () => {
    expect(entriesLeft(TABLE, state(), NOW)).toEqual({ left: 1, buy: 1 });
    expect(entriesLeft(TABLE, state({ played: 1 }), NOW)).toEqual({ left: 0, buy: 1 });
    expect(entriesLeft(TABLE, state({ played: 1, bought: 1 }), NOW)).toEqual({ left: 1, buy: 0 });
    expect(entriesLeft(TABLE, state({ played: 2, bought: 1, at: "2026-12-21T08:00:00Z" }), NOW)).toEqual({ left: 1, buy: 1 });
  });
  it("the Depths: gauge full, or a run in them", () => {
    expect([state(), state({ gauge: 10 }), state({ gauge: 0, run: { kind: "depths", tier: 1, wave: 1 } })].map((s) => depthsOpen(TABLE, s))).toEqual([false, true, true]);
  });
  it("rewards cut down like the game's", () => {
    expect([atTier(TABLE, 5, 3), atTier(TABLE, 5, 60000), atTier(TABLE, 77, 3)]).toEqual([3, 72000, 3]);
  });
  it("the waves already won count against the limit", () => {
    const teams = by({ C: [team("c", "w1")], D: [team("d", "w2")], E: [team("e", "w1")] });
    const won = (u: string) => (u === "w1" ? 1 : 0);
    expect(overusedIn(team("c", "w1", "w2"), 2, pickedTeams(waves, { 3: { boss: "E", team: "e" } }, teams), 2, won)).toEqual(["w1"]);
    expect(suggestPlans(TABLE, waves.slice(1), teams, elementOf, inRoster, won)).toEqual([{ 2: { boss: "D", team: "d" }, 3: { boss: "E", team: "e" } }]);
  });
  it("elements a team lacks, heroes over the limit, a pick whose team left", () => {
    expect(missingNeeds(TABLE, "B", team("x", "f1", "w1"), elementOf)).toEqual([{ element: "CET_FIRE", count: 1 }]);
    expect(missingNeeds(TABLE, "A", team("x", "w1"), elementOf)).toEqual([]);
    const teams = by({ A: [team("a", "f1", "w1")], C: [team("c", "f1")], E: [team("e", "f1", "w2")] });
    const picked = pickedTeams(waves, { 1: { boss: "A", team: "a" }, 2: { boss: "D", team: "gone" }, 3: { boss: "E", team: "e" } }, teams);
    expect([...heroWaves(picked)]).toEqual([["f1", [1, 3]], ["w1", [1]], ["w2", [3]]]);
    expect(overusedIn(team("c", "f1", "w1"), 2, picked, 2)).toEqual(["f1"]);
    // The wave's own team doesn't count against its replacement.
    expect(overusedIn(team("a2", "f1"), 1, picked, 2)).toEqual([]);
  });
  it("stored plans, read tolerantly", () => {
    expect(parseRiftPlans(JSON.stringify({ rift: { group: 40, tier: 5, picks: { 1: { boss: "A", team: "a" }, 2: { boss: 3 } } }, depths: { group: "x" } })))
      .toEqual({ rift: { group: 40, picks: { 1: { boss: "A", team: "a" } } } });
  });
});

describe("Suggest", () => {
  it("every wave when it can, the best rewards first, never a hero three times", () => {
    const found = suggestPlans(TABLE, waves, by({ A: [team("a", "w1")], B: [team("b", "f1", "f2")], C: [team("c", "w1")], D: [team("d", "f1", "w2")], E: [team("e", "f1", "w1")] }), elementOf, inRoster);
    // b + d + e would play f1 three times.
    expect(found.map((p) => `${p[1]!.team}${p[2]!.team}${p[3]!.team}`)).toEqual(["ade", "bce"]);
  });
  it("the last wave first when they can't all be served", () => {
    const one = team("x", "f1");
    const found = suggestPlans({ ...TABLE, heroUses: 1 }, waves, by({ A: [one], C: [one], E: [one] }), elementOf, inRoster);
    expect(found).toEqual([{ 3: { boss: "E", team: "x" } }]);
  });
  it("leaves out a team that can't enter", () => {
    expect(suggestPlans(TABLE, waves, by({ B: [team("b", "f1", "w1")], C: [team("empty")], E: [team("e", "gone")] }), elementOf, inRoster)).toEqual([]);
  });
});

describe("the panel", () => {
  afterEach(() => vi.unstubAllGlobals());
  const MODE = { id: "chaos-rift", name: "Chaos Rift", icon: null, custom: false, bosses: ["A", "B", "C", "D", "E", "F"].map((id) => ({ id, name: `Boss ${id}`, element: null, image: null, windows: [] })) } as ModeView;
  const heroes = new Map(Object.entries(ELEMENTS).map(([uid, element]) => [uid, { name: uid.toUpperCase(), displayCharId: 1, cls: null, element }]));
  const TEAMS = by({ A: [team("a", "w1", "w2")], B: [team("b", "w1")], C: [team("c", "w1")], E: [team("e", "w1", "w3")] });
  const html = (s: RiftState | null, plans: unknown = {}, uses: HeroUses | null = null) => {
    vi.stubGlobal("localStorage", { getItem: (k: string) => (k === "gs.teams.rift" ? JSON.stringify(plans) : null), setItem: () => {} });
    return renderToStaticMarkup(createElement(RiftPlan, {
      table: TABLE, state: s, uses, mode: MODE, game: { items: { 51002: { name: "Fragment of Potential" } } } as unknown as GameData, heroes, now: NOW, teamsOf: TEAMS, onOpenBoss: () => {},
      children: (drawn) => `[${drawn ? [...drawn].join("") : "none"}]`,
    }));
  };

  it("the five fights, drawn effects or how many, rewards at the tier, the gauge", () => {
    const h = html(state());
    for (const t of ["Wave 1", "Boss A", "Boss E", "Boss Damage Reduction +50%", "Effect 99", "1 effect, not drawn yet", "2 effects, not drawn yet", "60,000 gold (always given", "3 × Fragment of Potential", "better drop rates in this fight", "Needs 2 Fire heroes in the team", "2 more Fire heroes needed", "Depths 3/10", "1 entry left today · 1 more for 250 Ether", "[ABCDE]"]) expect(h).toContain(t);
    expect(h).not.toContain("Boss F");
    expect(h).not.toContain("Rift or Depths");
  });
  it("the rewards at the run's tier, marked; the first outside a run", () => {
    const run = html(state({ run: { kind: "rift", tier: 5, wave: 1 } }), { rift: { group: 40, tier: 10, picks: {} } });
    expect(run).toMatch(/<option value="5" selected="">Tier 5 · 120% \(current\)/);
    expect(run).toContain("72,000 gold");
    const none = html(state());
    expect(none).toMatch(/<option value="1" selected="">Tier 1 · 100%</);
    expect(none).toContain("60,000 gold");
  });
  it("the Depths' tab when open, on them during their run", () => {
    expect(html(state({ gauge: 10 }))).toContain("Rift or Depths");
    const h = html(state({ gauge: 0, run: { kind: "depths", tier: 5, wave: 2 } }));
    expect(h).toContain("In progress: tier 5, wave 2");
    expect(h).toContain("[DAC]");
  });
  it("heroes counted; one too many said; another draw starts blank", () => {
    const picks = { 1: { boss: "A", team: "a" }, 2: { boss: "C", team: "c" }, 3: { boss: "E", team: "e" } };
    const h = html(state(), { rift: { group: 40, picks } });
    for (const t of ["3/2", "too many waves", "W1 already plays 2 waves", "kept for wave 3"]) expect(h).toContain(t);
    expect(html(state(), { rift: { group: 41, picks } })).not.toContain("Heroes of the plan");
  });
  it("the wave to play is marked, none without a run, all cleared at the end", () => {
    const marks = (wave: number | null) => html(state({ run: wave == null ? null : { kind: "rift", tier: 1, wave } })).match(/Cleared|You are here|To come/g);
    expect(marks(null)).toBeNull();
    expect(marks(2)).toEqual(["Cleared", "You are here", "To come"]);
    expect(marks(4)).toEqual(["Cleared", "Cleared", "Cleared"]);
  });
  it("a team is its heroes and its empty places; one the boss refuses is never picked", () => {
    const h = html(state(), { rift: { group: 40, picks: { 1: { boss: "B", team: "b" } } } });
    expect(h).toContain("W1 · 3 empty places · ");
    expect(h).toMatch(/aria-pressed="false" aria-disabled="true" aria-label="[^"]*2 more Fire heroes needed/);
    expect(h).toContain("2 missing");
    expect(h).not.toContain("Heroes of the plan");
  });
  const usesOf = (o: Record<string, number>, complete = true): HeroUses => ({ max: 2, complete, unseen: !complete, of: (u) => o[u] ?? 0 });
  it("in a run, the waves each hero won; at 2/2 their team can't be picked", () => {
    const at2 = state({ run: { kind: "rift", tier: 1, wave: 2 } });
    const picks = { 1: { boss: "A", team: "a" }, 2: { boss: "C", team: "c" }, 3: { boss: "E", team: "e" } };
    const h = html(at2, { rift: { group: 40, picks } }, usesOf({ w1: 2, w2: 1 }));
    expect(h).toContain("W1 2/2, W2 1/2");
    expect(h).toMatch(/aria-pressed="false" aria-disabled="true" aria-label="Team c · W1 2\/2 · 3 empty places · Can&#x27;t enter again: W1 won 2 waves"/);
    expect(h).toContain("Can&#x27;t enter again in this Rift");
    expect(h).toMatch(/title="W1: 2 won"/);
    // Crossed: W1's four portraits (three teams, the list); never W2 at 1/2, nor a count unsure.
    expect(h.match(/data-crossed/g)).toHaveLength(4 + 1);
    expect(html(at2, {}, usesOf({ w1: 1 }, false))).not.toContain("data-crossed");
    // The team of a wave cleared isn't refused after the fact.
    expect(h).toMatch(/aria-pressed="true" aria-disabled="false" aria-label="Team a /);
    // One wave won and two planned are three.
    expect(html(at2, { rift: { group: 40, picks } }, usesOf({ w1: 1 }))).toContain("too many waves");
    expect(html(at2, {}, usesOf({}, false))).toContain("The hero counts are incomplete");
    // Outside a run, no count.
    expect(html(state(), {}, usesOf({ w1: 2 }))).not.toMatch(/2\/2|incomplete/);
  });
  it("nothing captured, or a draw newer than the data", () => {
    // The Depths open without a draw: the tabs stay, to go back to the Rift.
    const lost = html(state({ gauge: 0, run: { kind: "depths", tier: 1, wave: 1 }, draws: { rift: state().draws.rift! } }));
    expect(lost).toContain("Rift or Depths");
    expect(lost).toContain("[none]");
    expect(html(null)).not.toContain("Rift or Depths");
    expect(html(null)).toContain("once the capture plugin is up to date");
    expect(html(state({ draws: { rift: { group: 999, highest: 0, effects: {} } } }))).toMatch(/update it in Settings.*\[none\]/);
  });
});
