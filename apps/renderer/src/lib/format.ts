/** A count or an amount, thousands apart by commas: the app is in English,
 *  whatever the PC's language is. */
export const num = (n: number): string => n.toLocaleString("en-US");

/** « 1 hero », « 124 heroes ». */
export const counted = (n: number, one: string, many = `${one}s`): string => `${num(n)} ${n === 1 ? one : many}`;

/** A big count in short: 2.4 B, 34.5 M, 12 K. */
export function compact(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)} K`;
  return String(n);
}
