/**
 * Paying points (XP, affinity) with whole items, for the fewest points wasted
 * (sevih, 18/12: « utiliser le strict nécessaire et ne rien perdre »).
 *
 * Exact: every sum the stock can make is marked in a bitset, one item kind at
 * a time, the smallest first; then the smallest sum ≥ need is read back from
 * the biggest kind down, each taking as many as that sum allows. Among the
 * cheapest sums, the big items go first and the small ones are kept.
 *
 * The sums are counted in units of the values' gcd (50 in the game), and never
 * past `need + the biggest value`: a sum that high could drop an item and still
 * cover the need. A capped kind (`count`) is split in 1, 2, 4… lots, so a lot
 * is used or not and any count up to the cap is reachable.
 */

export interface PointUnit { value: number; count: number }

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** `bits |= bits << shift`, in place. */
function orShifted(bits: Uint32Array, shift: number): void {
  const words = shift >>> 5;
  const offset = shift & 31;
  for (let i = bits.length - 1; i >= words; i--) {
    const lo = bits[i - words]!;
    const below = offset !== 0 && i - words - 1 >= 0 ? bits[i - words - 1]! >>> (32 - offset) : 0;
    bits[i] = bits[i]! | (offset === 0 ? lo : (lo << offset) | below);
  }
}

const has = (bits: Uint32Array, at: number): boolean => at >= 0 && ((bits[at >>> 5]! >>> (at & 31)) & 1) === 1;

/** How many of each unit to take: the least points at or above `need`, or
 *  every unit when they don't reach it. Same order as `units`. */
export function leastOver(need: number, units: readonly PointUnit[]): number[] {
  const counts = units.map(() => 0);
  const kinds = units
    .map((u, at) => ({ at, value: Math.floor(u.value), count: Math.floor(u.count) }))
    .filter((u) => u.value > 0 && u.count > 0);
  if (need <= 0 || kinds.length === 0) return counts;
  const total = kinds.reduce((s, u) => s + u.value * u.count, 0);
  if (total <= need) {
    for (const u of kinds) counts[u.at] = u.count;
    return counts;
  }
  const step = kinds.reduce((g, u) => gcd(g, u.value), 0);
  const top = Math.max(...kinds.map((u) => u.value));
  const goal = Math.ceil(need / step);
  const span = Math.ceil((need + top) / step);
  kinds.sort((a, b) => a.value - b.value);
  // reach[i]: the sums made with the i smallest kinds; reach[0] holds 0 only.
  const reach: Uint32Array[] = [new Uint32Array((span >>> 5) + 1)];
  reach[0]![0] = 1;
  for (const u of kinds) {
    const bits = reach[reach.length - 1]!.slice();
    const w = u.value / step;
    let left = Math.min(u.count, Math.ceil(span / w));
    for (let lot = 1; left > 0; lot *= 2) {
      const n = Math.min(lot, left);
      if (n * w <= span) orShifted(bits, n * w);
      left -= n;
    }
    reach.push(bits);
  }
  const all = reach[reach.length - 1]!;
  let sum = goal;
  while (sum <= span && !has(all, sum)) sum++;
  // Always found: the stock passes the need and a sum never needs to pass span.
  for (let i = kinds.length - 1; i >= 0; i--) {
    const u = kinds[i]!;
    const w = u.value / step;
    let n = Math.min(u.count, Math.floor(sum / w));
    while (n > 0 && !has(reach[i]!, sum - n * w)) n--;
    counts[u.at] = n;
    sum -= n * w;
  }
  return counts;
}
