/**
 * How SOLVE CP without a priority ranks the pieces of each slot before the combo
 * budget cuts them: the CP a piece gives in the best outfit it can be part of.
 * Judged in the outfit the hero wears, a piece that shines only once its set is
 * formed, or on a hero dressed for something else, ranked too low.
 *
 * 1. A reference outfit: from what is worn, each slot takes its best piece in
 *    turn, and the four armor slots the best layout of sets (a 4-piece, or two
 *    pairs), a few times over.
 * 2. A piece is worth the CP of that outfit with it in its slot; an armor piece,
 *    the better of that and of the best layout holding its set there.
 *
 * Pure.
 */
import type { GearPiece } from "@gear-solver/core";

const ARMOR = ["helmet", "armor", "gloves", "boots"] as const;
type ArmorSlot = (typeof ARMOR)[number];
const isArmor = (slot: string): slot is ArmorSlot => (ARMOR as readonly string[]).includes(slot);

/** Rounds over the slots: the reference stops moving after two or three. */
const ROUNDS = 4;

/** Which slots the first set of a layout takes: all four, or two of them. */
const LAYOUTS: ReadonlyArray<readonly [ReadonlyArray<ArmorSlot>, ReadonlyArray<ArmorSlot>]> = [
  [ARMOR, []],
  ...ARMOR.flatMap((a, i) => ARMOR.slice(i + 1).map((b) => [[a, b], ARMOR.filter((s) => s !== a && s !== b)] as const)),
];

/** The ranking of each slot, in the order of `slots`. `cpOf` is the CP of an outfit, by slot;
 *  `worn` the hero's pieces. */
export function cpRankings<S extends string>(
  slots: readonly S[],
  pools: Readonly<Record<S, readonly GearPiece[]>>,
  worn: Partial<Record<S, GearPiece>>,
  cpOf: (outfit: Partial<Record<S, GearPiece>>) => number,
): Array<(p: GearPiece) => number> {
  type Outfit = Partial<Record<string, GearPiece>>;
  const pool = pools as Readonly<Record<string, readonly GearPiece[] | undefined>>;
  const cp = (o: Outfit) => cpOf(o as Partial<Record<S, GearPiece>>);
  let ref: Outfit = { ...worn };
  let best = cp(ref);
  const setsOf = new Map<ArmorSlot, Map<string, readonly GearPiece[]>>();
  for (const slot of ARMOR.filter((x) => (slots as readonly string[]).includes(x))) {
    const by = new Map<string, GearPiece[]>();
    for (const p of pool[slot] ?? []) if (p.armorSetId) by.set(p.armorSetId, [...(by.get(p.armorSetId) ?? []), p]);
    setsOf.set(slot, by);
  }
  const sets = [...new Set([...setsOf.values()].flatMap((m) => [...m.keys()]))];
  /** The best layout of sets that has `set` in `slot`, `ref` elsewhere. */
  let layoutWith = new Map<string, { outfit: Outfit; cp: number }>();
  const layOut = (): void => {
    // Within a set the bonus is the same: its best piece of a slot is the best in `ref`.
    const member = new Map<string, GearPiece>();
    for (const [slot, by] of setsOf) {
      for (const [set, list] of by) member.set(`${slot}|${set}`, topOf(list, (p) => cp({ ...ref, [slot]: p })));
    }
    layoutWith = new Map();
    for (const [first, second] of LAYOUTS) {
      for (const a of sets) {
        for (const b of second.length ? sets : [a]) {
          if (second.length && a === b) continue;
          const put = [...first.map((s) => [s, a] as const), ...second.map((s) => [s, b] as const)];
          const outfit: Outfit = { ...ref };
          let whole = true;
          for (const [s, set] of put) {
            const p = member.get(`${s}|${set}`);
            if (!p) { whole = false; break; }
            outfit[s] = p;
          }
          if (!whole) continue;
          const v = cp(outfit);
          for (const [s, set] of put) {
            const key = `${s}|${set}`;
            if (v > (layoutWith.get(key)?.cp ?? -Infinity)) layoutWith.set(key, { outfit, cp: v });
          }
          if (v > best) { best = v; ref = outfit; }
        }
      }
    }
  };
  for (let round = 0; round < ROUNDS; round++) {
    const before = best;
    for (const slot of slots) {
      const list = pool[slot];
      if (!list?.length) continue;
      const p = topOf(list, (x) => cp({ ...ref, [slot]: x }));
      const v = cp({ ...ref, [slot]: p });
      if (v > best) { best = v; ref = { ...ref, [slot]: p }; }
    }
    layOut();
    if (best === before) break;
  }
  const rank = (slot: S) => {
    // Memoized: a slot may be ranked again (a Min's own share of the budget).
    const memo = new Map<GearPiece, number>();
    return (p: GearPiece): number => {
      let v = memo.get(p);
      if (v === undefined) {
        v = cp({ ...ref, [slot]: p });
        const layout = isArmor(slot) && p.armorSetId ? layoutWith.get(`${slot}|${p.armorSetId}`) : undefined;
        if (layout) v = Math.max(v, cp({ ...layout.outfit, [slot]: p }));
        memo.set(p, v);
      }
      return v;
    };
  };
  return slots.map(rank);
}

/** The first of the highest of a list that isn't empty. */
function topOf(list: readonly GearPiece[], scoreOf: (p: GearPiece) => number): GearPiece {
  let top = list[0]!, best = scoreOf(top);
  for (const p of list) {
    const v = scoreOf(p);
    if (v > best) { best = v; top = p; }
  }
  return top;
}
