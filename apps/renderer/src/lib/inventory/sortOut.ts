/**
 * Gear › Pieces › Sort out: every Chaos reactor and module in one group, with
 * the reason (rules settled by sevih, 29/12). A piece in use is « Protected »
 * whatever its rolls; a free one goes to the first group that takes it:
 * - `outclassed`, an Epic Reactor: another free one has the same lines at the
 *   same rank or better (`betterReactors.ts`). A weak Legendary doesn't count:
 *   a reroll changes its lines;
 * - `weak`, an Epic Reactor: every line D or E;
 * - `extra`, a Module: at least two others stand before it, same class and
 *   effect, those in use included;
 * - `reroll`: a Legendary Reactor with every line C or lower; Legendary Modules
 *   with two before them, the worst first, as many as their class is short of
 *   (two of each effect at C or better);
 * - `keep`: the rest, and whatever can't be read.
 * Only the first three are offered for recycling. Gear › Scrap's rules are apart.
 */
import type { UiPiece } from "../../design/adapter.js";
import { chaosRank } from "../chaos/chaosView.js";
import { betterReactorsOf } from "./betterReactors.js";
import { byUid, inUse } from "./copies.js";

export type SortGroup = "outclassed" | "weak" | "extra" | "reroll" | "keep" | "protected";

/** In the order a piece is tried, `offered` = proposed for recycling. */
export const SORT_GROUPS: ReadonlyArray<{ id: SortGroup; label: string; offered: boolean }> = [
  { id: "outclassed", label: "Outclassed", offered: true },
  { id: "weak", label: "Weak", offered: true },
  { id: "extra", label: "Extra", offered: true },
  { id: "reroll", label: "To reroll", offered: false },
  { id: "keep", label: "Keep", offered: false },
  { id: "protected", label: "Protected", offered: false },
];

export const isOffered = (group: SortGroup): boolean => SORT_GROUPS.some((g) => g.id === group && g.offered);

export interface SortedPiece {
  piece: UiPiece;
  group: SortGroup;
  reason: string;
  /** The pieces it is judged against: those that outclass it, best first. */
  better: UiPiece[];
}

export interface SortOutNames {
  /** The effects a class's Modules can have, in the game's order; empty when unknown. */
  effectsOf: (className: string) => ReadonlyArray<{ effect: string; text: string }>;
  heroName: (uid: string) => string | null;
}

/** `OptionGrade`: 1 = SSS … 8 = C, 9 = D, 10 = E. */
const RANK_C = 8;
/** Modules kept per effect. */
const KEPT = 2;

const legendary = (p: UiPiece) => p.rarity === "legendary";
/** The ranks of a Reactor's lines, best first; null when one can't be read. */
function reactorRanks(p: UiPiece): number[] | null {
  const lines = p.chaos?.lines ?? [];
  if (lines.length === 0 || lines.some((l) => !chaosRank(l.grade) || l.token.endsWith("@elem"))) return null;
  return lines.map((l) => l.grade!).sort((a, b) => a - b);
}
const weakLegendary = (p: UiPiece) => legendary(p) && !!reactorRanks(p)?.every((g) => g >= RANK_C);

/** Why a piece is never offered; null for a free one. */
function protection(p: UiPiece, heroName: SortOutNames["heroName"]): string | null {
  const why = [
    ...(p.status === "equipped" ? [`worn by ${(p.equippedBy && heroName(p.equippedBy)) || "a hero"}`] : []),
    ...(p.locked ? ["locked"] : []),
    ...(p.uses?.length ? [`in ${p.uses.join(", ")}`] : []),
    ...(p.prisms?.length ? ["holds an Astral Prism"] : []),
  ];
  if (why.length > 0) return `Protected: ${why.join("; ")}.`;
  return inUse(p) ? "Protected: enhanced." : null;
}

function compareRanks(a: number[] | null, b: number[] | null): number {
  if (!a || !b) return Number(!a) - Number(!b);
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return b.length - a.length;
}

function sortReactors(all: UiPiece[], protectedBy: ReadonlyMap<UiPiece, string>): SortedPiece[] {
  const reactors = all.filter((p) => p.slot === "reactor").map((p) => ({ p, ranks: reactorRanks(p) }))
    .sort((a, b) => compareRanks(a.ranks, b.ranks) || byUid(a.p, b.p));
  const betterOf = betterReactorsOf(reactors.map((r) => r.p));
  return reactors.map(({ p, ranks }) => {
    const out = (group: SortGroup, reason: string, better: UiPiece[] = []): SortedPiece => ({ piece: p, group, reason, better });
    const why = protectedBy.get(p);
    if (why) return out("protected", why);
    if (!ranks) return out("keep", "Keep: its lines or effect are not known yet.");
    const better = betterOf.get(p) ?? [];
    const free = better.filter((b) => !protectedBy.has(b));
    const strong = free.filter((b) => !weakLegendary(b));
    if (legendary(p)) {
      if (ranks.every((g) => g >= RANK_C)) return out("reroll", "To reroll: every line is rank C or lower.");
      if (free.length > 0) return out("keep", "Keep: Legendary, its lines can be rerolled.", free);
    } else if (p.rarity === "epic") {
      if (strong.length > 0) return out("outclassed", "Outclassed: a free Reactor has the same lines, at the same rank or better.", strong);
      if (ranks.every((g) => g > RANK_C)) return out("weak", "Weak: every line is rank D or E.");
    }
    if (free.length > 0) return out("keep", "Keep: only a Reactor to reroll is as good on the same lines.", free);
    return better.length > 0
      ? out("keep", "Keep: only a Reactor in use is better.", better)
      : out("keep", "Keep: no free Reactor is as good on the same lines.");
  });
}

function sortModules(all: UiPiece[], protectedBy: ReadonlyMap<UiPiece, string>, effectsOf: SortOutNames["effectsOf"]): SortedPiece[] {
  const modules = all.filter((p) => p.slot === "module");
  const known = (p: UiPiece) => !!p.classLimit && !!p.chaos?.effect && !!chaosRank(p.chaos.effectGrade);
  const grade = (p: UiPiece) => p.chaos!.effectGrade!;
  const order = (a: UiPiece, b: UiPiece) => grade(a) - grade(b) || Number(protectedBy.has(b)) - Number(protectedBy.has(a))
    || Number(legendary(b)) - Number(legendary(a)) || byUid(a, b);
  const out: SortedPiece[] = [];

  const classes = [...new Set(modules.filter(known).map((p) => p.classLimit!))].sort();
  for (const cls of classes) {
    const own = modules.filter((p) => known(p) && p.classLimit === cls);
    const effects = effectsOf(cls);
    const of = (effect: string) => own.filter((p) => p.chaos!.effect === effect).sort(order);
    // One entry per Module the class is short of, an effect never obtained included.
    const short = effects.flatMap(({ effect, text }) => {
      const good = of(effect).filter((p) => grade(p) <= RANK_C).length;
      return Array.from({ length: Math.max(0, KEPT - good) }, (_, i) => (good + i === 0
        ? `To reroll: ${cls} has no “${text}” at rank C or better.`
        : `To reroll: ${cls} is short of a second “${text}” at rank C or better.`));
    });
    const ids = [...new Set([...effects.map((e) => e.effect), ...own.map((p) => p.chaos!.effect!).sort()])];
    const placed = ids.flatMap((effect) => of(effect).map((p, i, group) => ({ p, before: group.slice(0, i) })));
    const reroll = new Map(placed
      .filter(({ p, before }) => legendary(p) && !protectedBy.has(p) && before.length >= KEPT)
      .sort((a, b) => order(b.p, a.p))
      .slice(0, short.length)
      .map(({ p }, i) => [p, short[i]!] as const));
    for (const { p, before } of placed) {
      const why = protectedBy.get(p);
      const rerollWhy = reroll.get(p);
      if (why) out.push({ piece: p, group: "protected", reason: why, better: [] });
      else if (before.length < KEPT) out.push({ piece: p, group: "keep", reason: `Keep: one of your ${KEPT} best with this effect.`, better: [] });
      else if (rerollWhy) out.push({ piece: p, group: "reroll", reason: rerollWhy, better: before });
      // Without the class's effects, what it is short of is unknown.
      else if (legendary(p) && effects.length === 0) out.push({ piece: p, group: "keep", reason: "Keep: its lines or effect are not known yet.", better: [] });
      else out.push({ piece: p, group: "extra", reason: `Extra: you have ${before.length} others with this effect, as good or better.`, better: before });
    }
  }
  for (const p of modules.filter((m) => !known(m)).sort(byUid)) {
    const why = protectedBy.get(p);
    out.push(why ? { piece: p, group: "protected", reason: why, better: [] } : { piece: p, group: "keep", reason: "Keep: its lines or effect are not known yet.", better: [] });
  }
  return out;
}

export interface SortedOut {
  /** The best lines first. */
  reactors: SortedPiece[];
  /** By class, then effect, the best rank first. */
  modules: SortedPiece[];
}

/** Null when what uses the pieces isn't all read (`uses` absent): nothing is sorted then. */
export function sortOut(pieces: readonly UiPiece[], { effectsOf, heroName }: SortOutNames): SortedOut | null {
  const chaos = pieces.filter((p) => p.slot === "reactor" || p.slot === "module");
  if (chaos.some((p) => !p.uses)) return null;
  const protectedBy = new Map(chaos.flatMap((p) => {
    const why = protection(p, heroName);
    return why ? [[p, why] as const] : [];
  }));
  return { reactors: sortReactors(chaos, protectedBy), modules: sortModules(chaos, protectedBy, effectsOf) };
}
