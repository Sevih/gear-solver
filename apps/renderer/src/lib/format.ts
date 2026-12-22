/** A count or an amount, thousands apart by commas: the app is in English,
 *  whatever the PC's language is. */
export const num = (n: number): string => n.toLocaleString("en-US");

/** « 1 hero », « 124 heroes ». */
export const counted = (n: number, one: string, many = `${one}s`): string => `${num(n)} ${n === 1 ? one : many}`;
