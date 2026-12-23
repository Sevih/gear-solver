/**
 * The Rift plan — Teams › Chaos Rift (sevih, 22/12): one team per wave of the
 * draw the game gave, each hero playing at most `heroUses` waves. The limit is
 * counted per Rift, so a plan belongs to one draw: another draw starts blank.
 * A piece planned on two heroes is no problem: gear can change between waves.
 *
 * Pure module: no React, no storage.
 */
import { gameDayOf, type ChaosRiftFight, type ChaosRiftTable, type RiftKind, type RiftState } from "@gear-solver/core";
import type { Team } from "./teams.js";

/** The mode of `team-bosses.json` the plan sits in. */
export const CHAOS_RIFT_MODE = "chaos-rift";

export interface RiftPick { boss: string; team: string }
export interface RiftPlan {
  /** The draw it was made for (`RiftDraw.group`). */
  group: number;
  picks: Record<string, RiftPick>;
}
export type RiftPlans = Partial<Record<RiftKind, RiftPlan>>;

/** The stored plans, tolerantly: a malformed one is dropped. */
export function parseRiftPlans(raw: string): RiftPlans {
  const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  const v = JSON.parse(raw) as unknown;
  const out: RiftPlans = {};
  for (const kind of ["rift", "depths"] as const) {
    const p = isRecord(v) ? v[kind] : null;
    if (!isRecord(p) || typeof p.group !== "number" || !isRecord(p.picks)) continue;
    const picks = Object.entries(p.picks).flatMap(([w, x]) => (isRecord(x) && typeof x.boss === "string" && typeof x.team === "string" ? [[w, { boss: x.boss, team: x.team }] as const] : []));
    out[kind] = { group: p.group, picks: Object.fromEntries(picks) };
  }
  return out;
}

export interface RiftWave { wave: number; fights: ChaosRiftFight[] }

/** The waves of a draw, in order; [] when the table doesn't have it. */
export function wavesOf(table: ChaosRiftTable, group: number | undefined): RiftWave[] {
  const fights = group == null ? [] : table.draws[String(group)] ?? [];
  return [...new Set(fights.map((f) => f.wave))].sort((a, b) => a - b).map((wave) => ({ wave, fights: fights.filter((f) => f.wave === wave) }));
}

export type WaveStatus = "cleared" | "now" | "next";

/** Where a wave stands in the run, `current` being the wave to play (one past
 *  the last once every wave is cleared). */
export const waveStatus = (wave: number, current: number): WaveStatus => (wave < current ? "cleared" : wave === current ? "now" : "next");

/** The Depths are open: gauge full, or a run in them under way. */
export function depthsOpen(table: ChaosRiftTable, state: RiftState): boolean {
  return state.gauge >= table.depthsGauge || state.run?.kind === "depths";
}

/** Rifts left to enter today, and entries left to buy. Counts read on an
 *  earlier game day are over: the day starts whole. */
export function entriesLeft(table: ChaosRiftTable, state: RiftState, now: number): { left: number; buy: number } {
  const at = Date.parse(state.at);
  const today = Number.isFinite(at) && gameDayOf(at) === gameDayOf(now);
  const played = today ? state.played : 0, bought = today ? state.bought : 0;
  return { left: Math.max(0, table.entries.daily + bought - played), buy: Math.max(0, table.entries.buy - bought) };
}

/** The teams the picks name, by wave: a pick whose team or boss is gone (team
 *  deleted, or moved to another boss) counts for nothing. */
export function pickedTeams(waves: readonly RiftWave[], picks: RiftPlan["picks"], teamsOf: (boss: string) => readonly Team[]): Map<number, { boss: string; team: Team }> {
  const out = new Map<number, { boss: string; team: Team }>();
  for (const { wave, fights } of waves) {
    const p = picks[String(wave)];
    const team = p && fights.some((f) => f.boss === p.boss) ? teamsOf(p.boss).find((t) => t.id === p.team) : undefined;
    if (p && team) out.set(wave, { boss: p.boss, team });
  }
  return out;
}

/** Hero uid → the waves they play. */
export function heroWaves(picked: ReadonlyMap<number, { team: Team }>): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const [wave, { team }] of [...picked].sort((a, b) => a[0] - b[0])) {
    for (const m of team.members) out.set(m.heroUid, [...(out.get(m.heroUid) ?? []), wave]);
  }
  return out;
}

export interface MissingNeed { element: string; count: number }

/** « CET_DARK » → « Dark ». */
export const elementName = (e: string): string => e.replace(/^CET_/, "").toLowerCase().replace(/^./, (c) => c.toUpperCase());

/** « 1 more Dark hero needed ». */
export const needsText = (missing: readonly MissingNeed[]): string =>
  missing.map((n) => `${n.count} more ${elementName(n.element)} hero${n.count === 1 ? "" : "es"} needed`).join(", ");

/** What `team` lacks to enter the fight of `boss`. */
export function missingNeeds(table: ChaosRiftTable, boss: string, team: Team, elementOf: (uid: string) => string | null): MissingNeed[] {
  return (table.bosses[boss]?.needs ?? []).flatMap((n) => {
    const have = team.members.filter((m) => elementOf(m.heroUid) === n.element).length;
    return have < n.count ? [{ element: n.element, count: n.count - have }] : [];
  });
}

/** The heroes of `team` who would play too many waves if it took `wave`;
 *  `won`: the waves each already won in the Rift in progress. */
export function overusedIn(team: Team, wave: number, picked: ReadonlyMap<number, { team: Team }>, uses: number, won: (uid: string) => number = () => 0): string[] {
  const others = heroWaves(new Map([...picked].filter(([w]) => w !== wave)));
  return team.members.map((m) => m.heroUid).filter((uid) => won(uid) + (others.get(uid)?.length ?? 0) >= uses);
}

/** The tier the game is on: the run's, else the first, where the game's own
 *  choice goes back at each new draw. The one picked there before starting
 *  isn't known: the game only sends it with the start. */
export const currentTier = (state: RiftState, kind: RiftKind): number => (state.run?.kind === kind ? state.run.tier : 1);

/** An amount at a tier, as the game rounds it. */
export const atTier = (table: ChaosRiftTable, tier: number, amount: number): number => Math.floor((amount * (table.tiers[String(tier)] ?? 1000)) / 1000);

/** The plans that keep the limit, best first: the last wave served, then as
 *  many waves as possible, then the most gold and items. Only the plans
 *  serving the same waves as the best. No team is made, and a team that can't
 *  enter (elements, no hero, a hero gone from the roster or who `won` too many
 *  waves already) is left out. */
export function suggestPlans(table: ChaosRiftTable, waves: readonly RiftWave[], teamsOf: (boss: string) => readonly Team[], elementOf: (uid: string) => string | null, inRoster: (uid: string) => boolean, won: (uid: string) => number = () => 0): Array<RiftPlan["picks"]> {
  interface Plan { picks: RiftPlan["picks"]; served: number; gold: number; items: number }
  const found: Plan[] = [];
  const used = new Map<string, number>();
  // From the last wave down, so its team takes its heroes first.
  const order = [...waves].reverse();
  const walk = (i: number, plan: Plan): void => {
    if (i === order.length) { if (plan.served > 0) found.push(plan); return; }
    const { wave, fights } = order[i]!;
    for (const f of fights) {
      for (const team of teamsOf(f.boss)) {
        const uids = team.members.map((m) => m.heroUid);
        if (uids.length === 0 || !uids.every((u) => inRoster(u) && won(u) + (used.get(u) ?? 0) < table.heroUses) || missingNeeds(table, f.boss, team, elementOf).length > 0) continue;
        for (const u of uids) used.set(u, (used.get(u) ?? 0) + 1);
        walk(i + 1, {
          picks: { ...plan.picks, [wave]: { boss: f.boss, team: team.id } },
          // One bit per wave served, the last wave the highest.
          served: plan.served | (1 << (order.length - 1 - i)),
          gold: plan.gold + f.gold, items: plan.items + f.items.reduce((n, x) => n + x.count, 0),
        });
        for (const u of uids) used.set(u, used.get(u)! - 1);
      }
    }
    walk(i + 1, plan);
  };
  walk(0, { picks: {}, served: 0, gold: 0, items: 0 });
  const last = 1 << Math.max(0, order.length - 1);
  const count = (n: number): number => n.toString(2).replaceAll("0", "").length;
  found.sort((a, b) => Number((b.served & last) > 0) - Number((a.served & last) > 0) || count(b.served) - count(a.served) || b.served - a.served || b.gold - a.gold || b.items - a.items);
  return found.filter((p) => p.served === found[0]!.served).map((p) => p.picks);
}
