/**
 * How many owned Reactors are as good as a given one, or better, line for line.
 * Y is when each line of X has a line of its own in Y (a line of Y serves once),
 * of the same stat or the same element effect (the filter's token, never the
 * text), at the same rank or better. Two Reactors with the very same lines would
 * outclass each other: the one in use, then the Legendary one, then the lowest
 * uid stands first, so the relation is an order.
 *
 * Being an order, selling every Reactor with N better ones still leaves N of
 * them: among the better ones of X, the N highest have fewer than N above them.
 * That holds with other rules at work as long as what those offer isn't counted
 * (`counted`).
 */
import type { UiPiece } from "../../design/adapter.js";
import { byUid, inUse } from "./copies.js";

/** Better ones owned, for the built-in rule. */
export const BETTER_REACTORS = 2;
export const MAX_BETTER_REACTORS = 10;

/** The ranks of a Reactor's lines by token, best first; null when a line or a
 *  rank is unknown. */
function linesOf(p: UiPiece): Map<string, number[]> | null {
  if (p.chaos?.kind !== "reactor" || p.chaos.lines.length === 0) return null;
  const out = new Map<string, number[]>();
  for (const { token, grade } of p.chaos.lines) {
    if (grade === undefined || token.endsWith("@elem")) return null;
    const grades = out.get(token);
    if (grades) grades.push(grade);
    else out.set(token, [grade]);
  }
  for (const grades of out.values()) grades.sort((a, b) => a - b);
  return out;
}

/** Best rank against best rank, and so on: the pairing that works if any does. */
function covers(y: Map<string, number[]>, x: Map<string, number[]>): boolean {
  for (const [token, grades] of x) {
    const own = y.get(token);
    if (!own || own.length < grades.length || grades.some((g, i) => own[i]! > g)) return false;
  }
  return true;
}

function standsFirst(a: UiPiece, b: UiPiece): boolean {
  return (Number(inUse(b)) - Number(inUse(a)) || Number(b.rarity === "legendary") - Number(a.rarity === "legendary") || byUid(a, b)) < 0;
}

/** Each Reactor whose lines are all known → those of `counted` that outclass it,
 *  in the order of `pieces`. */
export function betterReactorsOf(pieces: readonly UiPiece[], counted: (p: UiPiece) => boolean = () => true): Map<UiPiece, UiPiece[]> {
  const reactors = pieces.flatMap((p) => {
    const lines = linesOf(p);
    return lines ? [{ p, lines, counts: counted(p) }] : [];
  });
  return new Map(reactors.map((x) => [x.p, reactors
    .filter((y) => y !== x && y.counts && covers(y.lines, x.lines) && (!covers(x.lines, y.lines) || standsFirst(y.p, x.p)))
    .map((y) => y.p)]));
}

/** `pieces` with `better` on each Reactor whose lines are all known: how many
 *  of those `counted` accepts outclass it. */
export function withBetterReactors(pieces: UiPiece[], counted: (p: UiPiece) => boolean = () => true): UiPiece[] {
  const betterOf = betterReactorsOf(pieces, counted);
  return pieces.map((p) => {
    const better = betterOf.get(p)?.length;
    return better === undefined || better === p.better ? p : { ...p, better };
  });
}
