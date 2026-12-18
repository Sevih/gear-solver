/**
 * Heroes › Progress — what each followed hero still costs to max, paid from the
 * account's stock hero by hero in the list's order (preset heroes first): a
 * material spent on one is gone for the next.
 *
 * The stock counts the chests whose content is certain: opened when they give
 * everything, kept as a wildcard when the player picks one line. A drawn
 * content is never counted (no rate is known), only the chest is named.
 */
import type { AccountStock, ChestDef, ChestLine, GameData, HeroGrowthTable } from "@gear-solver/core";
import { GOAL, type AxisId, type HeroProgressRow } from "./heroProgress.js";
import { leastOver } from "./leastOver.js";

/** `xp` and `affinity` are paid in points, `pieces` in the hero's own pieces. */
export type CostKind = "item" | "xp" | "affinity" | "gold" | "pieces";

export interface CostLine {
  kind: CostKind;
  /** Item id, for an `item` line. */
  id?: string;
  need: number;
}

/** `short`: what the stock lacks once the heroes before are served; null when
 *  the stock of it isn't known (hero pieces, gold absent from the capture). */
export interface PaidLine extends CostLine { short: number | null }

export interface HeroCost {
  axes: Partial<Record<AxisId, PaidLine[]>>;
  /** `unknown`: something is left that can't be told ready or short. */
  status: "maxed" | "ready" | "short" | "unknown";
}

/** The cost of one axis up to its aim (the maximum, or the player's target);
 *  null when the tables don't have it. */
function axisNeeds(row: HeroProgressRow, axis: HeroProgressRow["axes"][number], game: GameData, growth: HeroGrowthTable): CostLine[] | null {
  const id = String(row.char.charId);
  const def = game.characters[id];
  const items: Record<string, number> = {};
  let gold = 0;
  const pay = (step: { gold?: number; items?: ReadonlyArray<{ id: string; count: number }> }) => {
    gold += step.gold ?? 0;
    for (const it of step.items ?? []) items[it.id] = (items[it.id] ?? 0) + it.count;
  };
  const first: CostLine[] = [];
  const aim = axis.aim ?? Number.POSITIVE_INFINITY;
  switch (axis.id) {
    case "level": {
      const steps = growth.limitBreak[`${def?.star}_${def?.element}`];
      const top = game.expCharacter[Math.min(aim, GOAL.level)];
      if (!steps || top == null) return null;
      first.push({ kind: "xp", need: Math.max(0, top - row.char.exp) });
      // The capture says which limit breaks are paid, whatever the level; one
      // is needed when the aim passes the level it starts from.
      for (const s of steps) if (s.step > row.char.levelMaxStep && s.fromLevel < aim) pay({ gold: s.gold, items: [{ id: s.itemId, count: s.count }] });
      break;
    }
    case "affinity": {
      const top = game.trustCharacter[Math.min(aim, GOAL.affinity)];
      if (top == null) return null;
      first.push({ kind: "affinity", need: Math.max(0, top - row.char.trustExp) });
      break;
    }
    case "skills": {
      const steps = growth.skillUpgrade[String(def?.star)];
      if (!steps) return null;
      for (const from of axis.levels) for (const s of steps) if (s.level > from && s.level <= aim) pay(s);
      break;
    }
    case "fusion": {
      const steps = growth.fusion.find((f) => f.baseId === id)?.levels;
      if (!steps) return null;
      for (const s of steps) if (s.level > axis.levels[0]! && s.level <= aim) pay(s);
      break;
    }
    case "transcend": {
      const steps = growth.transcend.overrides[id] ?? growth.transcend.byStar[String(def?.star)];
      if (!steps) return null;
      let pieces = 0;
      // Strictly above the star held: the first step is the recruitment price.
      for (const s of steps) if (s.star > axis.levels[0]! && s.star <= aim) { pieces += s.pieces; pay(s); }
      first.push({ kind: "pieces", need: pieces });
      break;
    }
    case "gift": {
      const table = growth.personalGift?.nodes;
      if (!table || !axis.gift) return null;
      const byId = new Map(table.map((n) => [n.id, n]));
      for (const n of axis.gift) for (const s of byId.get(n.id)?.levels ?? []) if (s.level > n.now && s.level <= n.goal) pay(s);
      break;
    }
    default:
      for (const s of growth.ee) if (s.level > axis.levels[0]! && s.level <= aim) pay(s);
  }
  return [...first, ...Object.entries(items).map(([item, need]): CostLine => ({ kind: "item", id: item, need })), { kind: "gold" as const, need: gold }]
    .filter((l) => l.need > 0);
}

/** A wildcard chest: `left` of them, each giving ONE of `options`. */
interface ChoiceChest { id: string; left: number; options: readonly ChestLine[] }

/** What is left to spend, from `accountStock` with its chests opened. */
export class StockPool {
  private readonly items = new Map<string, number>();
  private readonly choices: ChoiceChest[] = [];
  /** Chests held with a drawn content, not counted: id → quantity. */
  readonly drawn = new Map<string, number>();
  gold: number | null;
  /** The part of `gold` still in chests, which always give it. */
  chestGold = 0;

  constructor(stock: AccountStock, private readonly chests: Readonly<Record<string, ChestDef>> = {}) {
    this.gold = stock.gold;
    for (const [id, n] of Object.entries(stock.items)) this.add(id, n);
  }

  private add(id: string, n: number, inside: readonly string[] = []): void {
    const chest = inside.includes(id) ? undefined : this.chests[id];
    if (!chest) { this.items.set(id, (this.items.get(id) ?? 0) + n); return; }
    if (this.gold != null && chest.gold) { this.gold += chest.gold.min * n; this.chestGold += chest.gold.min * n; }
    if (chest.mode === "choice") { this.choices.push({ id, left: n, options: chest.items }); return; }
    if (chest.mode === "random" || chest.draws?.length) this.drawn.set(id, (this.drawn.get(id) ?? 0) + n);
    if (chest.mode === "all") for (const it of chest.items) this.add(it.id, it.min * n, [...inside, id]);
  }

  /** What the stock is worth in a unit, `value` giving each item's worth; a
   *  choice chest counts once, for its best line. */
  worth(value: (id: string) => number): number {
    let total = 0;
    for (const [id, n] of this.items) total += value(id) * n;
    for (const c of this.choices) total += c.left * Math.max(0, ...c.options.map((o) => value(o.id) * o.min));
    return total;
  }

  private have(id: string): number { return this.worth((x) => (x === id ? 1 : 0)); }

  /** Takes up to `n` of an item, the stacks before the chests; returns what is missing. */
  take(id: string, n: number): number {
    const direct = Math.min(n, this.items.get(id) ?? 0);
    if (direct > 0) this.items.set(id, this.items.get(id)! - direct);
    let rest = n - direct;
    for (const c of this.choices) {
      const per = c.options.find((o) => o.id === id)?.min ?? 0;
      if (rest <= 0) break;
      if (per <= 0 || c.left <= 0) continue;
      const opened = Math.min(c.left, Math.ceil(rest / per));
      c.left -= opened;
      const extra = opened * per - rest;
      if (extra > 0) this.items.set(id, (this.items.get(id) ?? 0) + extra);
      rest = Math.max(0, -extra);
    }
    return rest;
  }

  /** Pays `need` points with whole items, the fewest points past it
   *  (`leastOver`); returns the points missing. A selection chest offering two
   *  of the units counts for each: the plan is served the biggest first, so
   *  the chest goes to the biggest it offers, and what it can't give is sought
   *  again (R-210). */
  takePoints(need: number, units: ReadonlyArray<{ id: string; value: number }>): number {
    let rest = need;
    const sorted = units.filter((u) => u.value > 0).sort((a, b) => b.value - a.value);
    while (rest > 0) {
      const held = sorted.map((u) => ({ ...u, count: this.have(u.id) }));
      const plan = leastOver(rest, held);
      let paid = 0;
      plan.forEach((n, i) => { if (n > 0) paid += (n - this.take(held[i]!.id, n)) * held[i]!.value; });
      if (paid === 0) break;
      rest -= paid;
    }
    return Math.max(0, rest);
  }

  takeGold(n: number): number | null {
    if (this.gold == null) return null;
    const paid = Math.min(n, this.gold);
    this.gold -= paid;
    return n - paid;
  }
}

/** The presents a hero takes: the ones reserved to them, their favourites with
 *  the bonus, and the ones worth the same to anyone. The others are left out:
 *  never the right gift. */
export function presentsFor(row: HeroProgressRow, game: GameData, growth: HeroGrowthTable): { id: string; value: number; reserved: boolean }[] {
  const id = String(row.char.charId);
  const favourite = game.characters[id]?.gift;
  const heroTypes = new Set(Object.values(game.characters).map((c) => c.gift));
  return growth.gifts.flatMap((g) => {
    if (g.characterId != null && g.characterId !== id) return [];
    const reserved = g.characterId === id;
    if (g.presentType === favourite) return [{ id: g.id, value: Math.floor(g.points * (1 + growth.preferredGiftBonus)), reserved }];
    return reserved || !heroTypes.has(g.presentType) ? [{ id: g.id, value: g.points, reserved }] : [];
  });
}

/** Serves `rows` in order from one stock: hero uid → cost. */
export function payHeroes(rows: readonly HeroProgressRow[], game: GameData, growth: HeroGrowthTable, pool: StockPool): Map<string, HeroCost> {
  const out = new Map<string, HeroCost>();
  for (const row of rows) {
    const axes: HeroCost["axes"] = {};
    let known = true;
    for (const axis of row.left) {
      const lines = axisNeeds(row, axis, game, growth);
      if (!lines) { known = false; continue; }
      axes[axis.id] = lines.map((l): PaidLine => {
        switch (l.kind) {
          case "xp": return { ...l, short: pool.takePoints(l.need, growth.xpFood.map((f) => ({ id: f.id, value: f.xp }))) };
          case "affinity": {
            // The reserved ones first, even for more than needed: no one else can take them.
            const presents = presentsFor(row, game, growth);
            const rest = pool.takePoints(l.need, presents.filter((p) => p.reserved));
            return { ...l, short: pool.takePoints(rest, presents.filter((p) => !p.reserved)) };
          }
          case "gold": return { ...l, short: pool.takeGold(l.need) };
          case "pieces": return { ...l, short: null };
          case "item": return { ...l, short: pool.take(l.id!, l.need) };
        }
      });
    }
    const paid = Object.values(axes).flat();
    out.set(row.char.uid, {
      axes,
      status: row.left.length === 0 ? "maxed"
        : paid.some((l) => (l.short ?? 0) > 0) ? "short"
        : !known || paid.some((l) => l.short == null) ? "unknown" : "ready",
    });
  }
  return out;
}

/** The axes the stock can take to their maximum, every line paid — what is left
 *  of it once the heroes before are served, as the costs shown. Never an axis
 *  with a line whose stock isn't known, nor one already maxed. */
export function payableAxes(row: HeroProgressRow, cost: HeroCost | null | undefined): HeroProgressRow["axes"] {
  return row.left.filter((a) => cost?.axes[a.id]?.every((l) => l.short === 0));
}

/** The fixed marks under a hero in Progress (sevih chose board B, 18/12), in
 *  this order: the Core Fusion shares the skills' place, both EE one place. */
export type MarkSlot = "level" | "skills" | "affinity" | "gift" | "ee" | "transcend";
export const MARK_SLOTS: readonly MarkSlot[] = ["level", "skills", "affinity", "gift", "ee", "transcend"];
const SLOT_OF: Record<AxisId, MarkSlot> = {
  level: "level", skills: "skills", fusion: "skills", affinity: "affinity", gift: "gift", ee: "ee", eeFusion: "ee", transcend: "transcend",
};

/** `pay`: the stock takes it to the maximum now; `near`: every line at least
 *  80 % covered (`NEAR`); `max`: done; `target`: at the target the player set
 *  below the maximum (`heroGoals.ts`); `short`: the stock lacks more;
 *  `unknown`: a stock not read or a cost not in the tables; `excluded`: left
 *  out by the player (`heroGoals.ts`). */
export type MarkState = "pay" | "near" | "target" | "max" | "short" | "unknown" | "excluded";
export const NEAR = 0.8;

export interface AxisMark { slot: MarkSlot; state: MarkState; axes: HeroProgressRow["axes"] }

function stateOf(a: HeroProgressRow["axes"][number], cost: HeroCost | null | undefined): MarkState {
  if (a.excluded) return "excluded";
  if (a.done >= 1) return a.max != null ? "target" : "max";
  const lines = cost?.axes[a.id];
  if (!lines || lines.some((l) => l.short == null)) return "unknown";
  if (lines.every((l) => l.short === 0)) return "pay";
  return lines.every((l) => l.need <= 0 || (l.need - l.short!) / l.need >= NEAR) ? "near" : "short";
}

/** Rank of a state when two axes share a place (both EE): the one further
 *  from done shows. */
const WORST: readonly MarkState[] = ["short", "unknown", "near", "pay", "target", "max"];

/** One mark per place the hero has, in `MARK_SLOTS` order. */
export function axisMarks(row: HeroProgressRow, cost: HeroCost | null | undefined): AxisMark[] {
  return MARK_SLOTS.flatMap((slot): AxisMark[] => {
    const axes = row.axes.filter((a) => SLOT_OF[a.id] === slot);
    if (axes.length === 0) return [];
    const states: readonly MarkState[] = axes.map((a) => stateOf(a, cost)).filter((st) => st !== "excluded");
    const state = states.length === 0 ? "excluded" : WORST.find((w) => states.includes(w))!;
    return [{ slot, state, axes }];
  });
}

export interface FarmRow {
  kind: CostKind | "memory";
  /** The item to name and draw; null for gold and the hero pieces. */
  id: string | null;
  need: number;
  /** In stock, chests included; null when not known. */
  have: number | null;
  short: number | null;
  /** Memories only: what is missing by element, most first. */
  missing: { id: string; short: number }[];
}

/** The shopping list of `rows`: needs added up, against the WHOLE stock
 *  (`pool` not yet spent). The memories of the five elements share one row:
 *  the same selection chest gives any of them. */
export function farmRows(rows: readonly HeroProgressRow[], costs: ReadonlyMap<string, HeroCost>, game: GameData, growth: HeroGrowthTable, pool: StockPool): FarmRow[] {
  const memories = new Set(Object.values(growth.limitBreak).flat().map((s) => s.itemId));
  const byKey = new Map<string, FarmRow>();
  const values = new Map<string, number>();
  for (const row of rows) {
    const lines = Object.values(costs.get(row.char.uid)?.axes ?? {}).flat();
    if (lines.some((l) => l.kind === "affinity"))
      for (const p of presentsFor(row, game, growth)) values.set(p.id, Math.max(values.get(p.id) ?? 0, p.value));
    for (const l of lines) {
      const memory = l.kind === "item" && memories.has(l.id!);
      const kind = memory ? "memory" : l.kind;
      const key = kind === "item" ? l.id! : kind;
      const r = byKey.get(key) ?? { kind, id: kind === "item" || memory ? l.id! : null, need: 0, have: null, short: 0, missing: [] };
      r.need += l.need;
      r.short = r.short == null || l.short == null ? null : r.short + l.short;
      if (memory && l.short) {
        const m = r.missing.find((x) => x.id === l.id);
        if (m) m.short += l.short; else r.missing.push({ id: l.id!, short: l.short });
      }
      byKey.set(key, r);
    }
  }
  const best = (list: ReadonlyArray<{ id: string; value: number }>) => [...list].sort((a, b) => b.value - a.value)[0]?.id ?? null;
  for (const r of byKey.values()) {
    r.missing.sort((a, b) => b.short - a.short);
    if (r.kind === "item") r.have = pool.worth((x) => (x === r.id ? 1 : 0));
    else if (r.kind === "gold") r.have = pool.gold;
    else if (r.kind === "memory") r.have = pool.worth((x) => (memories.has(x) ? 1 : 0));
    else if (r.kind === "xp") {
      const xp = new Map(growth.xpFood.map((f) => [f.id, f.xp] as const));
      r.have = pool.worth((x) => xp.get(x) ?? 0);
      r.id = best(growth.xpFood.map((f) => ({ id: f.id, value: f.xp })));
    } else if (r.kind === "affinity") {
      r.have = pool.worth((x) => values.get(x) ?? 0);
      r.id = best(growth.gifts.filter((g) => g.characterId == null && values.has(g.id) && Object.values(game.characters).some((c) => c.gift === g.presentType)).map((g) => ({ id: g.id, value: g.points })));
    }
  }
  const order = (r: FarmRow) => ["memory", "xp", "affinity", "item", "pieces", "gold"].indexOf(r.kind);
  return [...byKey.values()].sort((a, b) => order(a) - order(b) || Number(a.id) - Number(b.id));
}
