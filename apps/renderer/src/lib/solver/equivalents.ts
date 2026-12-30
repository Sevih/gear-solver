/**
 * Equivalent pieces (sevih, 16/12): two pieces of one slot that give a build
 * exactly the same stats — N Rogue ATK talismans that differ only by their
 * gems — are one choice for the solver. Each slot's pool keeps one of them
 * (the representative) and the others ride along as its alternatives, so the
 * solve neither computes nor shows N builds with the same numbers. Pure.
 *
 * Equivalent = a 100 % match but the gems (sevih, 16/12 11:23): same slot,
 * same item (the same talisman — its passive with it —, or the same set and
 * set effect), same star, rarity, level, breakthrough, reforges and
 * Singularity state, the same main stats and +15 passive at the same values
 * and, except on a Talisman, the same substats with the same ticks. A
 * Talisman's `subs` are its gems: they don't count — the solver re-allocates
 * every gem from the shared pool (`gems.ts`), unless it is short of gems and
 * some stay where they are (`staying`).
 * Read on the real pieces, before the reforge / Transistone projection: two
 * pieces that would project alike but are reforged apart today stay apart,
 * and equal pieces project alike.
 *
 * The representative: a pinned piece first (the current build in SOLVE CP, a
 * result row's pieces), then the one the hero wears, then a free one, then
 * the one of the lowest-ranked other hero; the oldest (lowest uid) at a tie.
 */
import type { GearPiece, RolledStat } from "@gear-solver/core";

/** One stat line as it weighs on the sheet. */
function lineKey(s: RolledStat): string {
  return [
    s.stat, s.value, s.percent ? 1 : 0, s.ticks ?? "", s.reforgeTicks ?? "", s.fromBuff ? 1 : 0, s.source ?? "",
    s.combatOnly ? 1 : 0, s.targetElement ?? "", s.name ?? "", s.desc ?? "",
  ].join(":");
}

/** The key two equivalent pieces share. The single place that says what
 *  "equivalent" means. */
export function equivalenceKey(p: GearPiece): string {
  const talisman = p.slot === "ooparts";
  return [
    p.slot ?? "",
    p.itemId,
    p.setId ?? "",
    p.armorSetId ?? "",
    p.star ?? "",
    p.rarity ?? "",
    p.enhanceLevel,
    p.breakthrough,
    p.reforgeCount,
    p.singularityLevel,
    p.ascended ? 1 : 0,
    // Sorted: the same lines in another order are the same piece (R-135).
    p.main.map(lineKey).sort().join(","),
    talisman ? "" : p.subs.map(lineKey).sort().join(","),
  ].join("|");
}

/** Lower uid first, numerically when both are numbers. */
function compareUid(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true });
}

export interface RepresentativeRules {
  heroUid: string;
  /** Uids that must stay in the pool as they are (pins). */
  pinned?: ReadonlySet<string>;
  /** The gems that may stay on a Talisman, when they tell two of them apart. */
  staying?: (p: GearPiece) => readonly number[];
  /** Who holds a piece: its worklist claim, else its wearer; null = free. */
  ownerOf: (p: GearPiece) => string | null;
  /** True when hero `a` ranks strictly below hero `b`. */
  isLower: (a: string, b: string) => boolean;
}

/** Negative when `a` is the better representative. */
function compareRepresentatives(a: GearPiece, b: GearPiece, r: RepresentativeRules): number {
  const pinA = r.pinned?.has(a.uid) ? 0 : 1;
  const pinB = r.pinned?.has(b.uid) ? 0 : 1;
  if (pinA !== pinB) return pinA - pinB;
  const ownerA = r.ownerOf(a);
  const ownerB = r.ownerOf(b);
  const tier = (o: string | null) => (o === r.heroUid ? 0 : o == null ? 1 : 2);
  if (tier(ownerA) !== tier(ownerB)) return tier(ownerA) - tier(ownerB);
  if (ownerA && ownerB && ownerA !== ownerB) {
    if (r.isLower(ownerA, ownerB)) return -1;
    if (r.isLower(ownerB, ownerA)) return 1;
  }
  return compareUid(a.uid, b.uid);
}

/** `pool` with one piece per equivalence class (the pool's order kept, the
 *  representative in its class's first place), and representative uid → the
 *  other uids of its class (best first; only classes of two or more). */
export function collapseEquivalents(pool: readonly GearPiece[], rules: RepresentativeRules): {
  pool: GearPiece[];
  alternatives: Record<string, string[]>;
} {
  const classes = new Map<string, GearPiece[]>();
  const keyOf = (p: GearPiece) => {
    const staying = p.slot === "ooparts" ? rules.staying?.(p) : undefined;
    return staying?.length ? `${equivalenceKey(p)}|${[...staying].sort((a, b) => a - b).join()}` : equivalenceKey(p);
  };
  for (const p of pool) {
    const k = keyOf(p);
    const c = classes.get(k);
    if (c) c.push(p); else classes.set(k, [p]);
  }
  const out: GearPiece[] = [];
  const alternatives: Record<string, string[]> = {};
  const done = new Set<string>();
  for (const p of pool) {
    const k = keyOf(p);
    if (done.has(k)) continue;
    done.add(k);
    const members = [...classes.get(k)!].sort((a, b) => compareRepresentatives(a, b, rules));
    // Two pinned pieces of a class both stay (each pin keeps its row whole).
    const kept = members.filter((m, i) => i === 0 || rules.pinned?.has(m.uid));
    out.push(...kept);
    const rest = members.filter((m) => !kept.includes(m)).map((m) => m.uid);
    if (rest.length > 0) alternatives[kept[0]!.uid] = rest;
  }
  return { pool: out, alternatives };
}

/** The alternatives of a build's pieces, keyed by the piece uid (only those
 *  that have some). Undefined when none has. */
export function alternativesOfBuild(pieceUids: readonly string[], alternatives: Readonly<Record<string, string[]>>): Record<string, string[]> | undefined {
  let out: Record<string, string[]> | undefined;
  for (const uid of pieceUids) {
    const alts = alternatives[uid];
    if (alts?.length) (out ??= {})[uid] = alts;
  }
  return out;
}
