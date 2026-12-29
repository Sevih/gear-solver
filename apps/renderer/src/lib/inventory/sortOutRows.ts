/**
 * What the Sort out tab draws from `sortOut.ts`: a piece's lines in short, the
 * Modules by class and effect, and two pieces compared line by line. The rules
 * themselves stay in `sortOut.ts`.
 */
import type { UiPiece } from "../../design/adapter.js";
import { chaosEffectPillText, chaosTokenLabel, chaosTokenTitle } from "../chaos/chaosFilter.js";
import { chaosRank, type ChaosRank } from "../chaos/chaosView.js";
import type { SortedPiece, SortGroup } from "./sortOut.js";

export interface ShortLine {
  /** `DMG+ vs Fire`; empty on a Module, whose effect is written once by row. */
  label: string;
  /** `Damage Increase against Fire targets`, or the Module's effect. */
  title: string;
  /** `+20%`. */
  value: string;
  rank: ChaosRank | null;
  grade?: number;
  token: string;
  combatOnly: boolean;
}

/** A Reactor's lines, or a Module's one effect; Astral Prisms aside. */
export function shortLines(p: UiPiece): ShortLine[] {
  const shown = p.chaosLines ?? [];
  if (!p.chaos) return [];
  if (p.chaos.kind === "module") {
    const { effect, effectGrade: grade } = p.chaos;
    if (!effect || !shown[0]) return [];
    const { text, combatOnly } = shown[0];
    // The game colors what depends on the rank.
    const value = [...text.matchAll(/<color=[^>]*>([^<]*)<\/color>/gi)].map((m) => m[1]).join(" / ");
    return [{ label: "", title: text.replace(/<[^>]+>/g, ""), value, rank: chaosRank(grade), grade, token: effect, combatOnly }];
  }
  // `chaosViewOf` and `uiChaosOf` both list the mains in order.
  return p.chaos.lines.map(({ token, grade }, i) => ({
    label: chaosTokenLabel(token), title: chaosTokenTitle(token), value: /[+-][\d.]+%?$/.exec(shown[i]?.text ?? "")?.[0] ?? "",
    rank: chaosRank(grade), grade, token, combatOnly: shown[i]?.combatOnly ?? false,
  }));
}

/** `A ATK% +8%, D DEF% +4%`: the piece told from its namesakes, read aloud. */
export const spokenLines = (p: UiPiece): string =>
  shortLines(p).map((l) => [l.rank?.letter, l.label, l.value].filter(Boolean).join(" ")).join(", ");

export interface ComparedLine {
  /** The line of the piece judged, null when only the other has it. */
  own: ShortLine | null;
  other: ShortLine | null;
}

/** The lines of `piece`, in its order, each facing the same one of `other` (best
 *  rank against best rank, as `betterReactors.ts` pairs them), then the lines
 *  only `other` has. */
export function compareLines(piece: UiPiece, other: UiPiece): ComparedLine[] {
  const byGrade = (a: ShortLine, b: ShortLine) => (a.grade ?? 99) - (b.grade ?? 99);
  const own = shortLines(piece);
  const left = shortLines(other);
  const facing = new Map<ShortLine, ShortLine>();
  for (const line of [...own].sort(byGrade)) {
    const match = left.filter((l) => l.token === line.token).sort(byGrade)[0];
    if (!match) continue;
    facing.set(line, match);
    left.splice(left.indexOf(match), 1);
  }
  return [...own.map((l) => ({ own: l, other: facing.get(l) ?? null })), ...left.map((l) => ({ own: null, other: l }))];
}

export interface ModuleRow {
  key: string;
  /** The effect with X for what depends on the rank; null when unread. */
  effect: string | null;
  /** Those of the group shown. */
  rows: SortedPiece[];
  /** The copies that stay (kept or protected), best first; empty on a group that isn't set against them. */
  staying: SortedPiece[];
}
export interface ModuleClass {
  className: string | null;
  count: number;
  rows: ModuleRow[];
  /** To reroll: what the class is short of, each said once. */
  shortOf: string[];
}

/** The Modules of `group`, by class then effect, in `sortOut`'s order. */
export function moduleClasses(all: readonly SortedPiece[], group: SortGroup): ModuleClass[] {
  const against = group === "extra" || group === "reroll";
  const keyOf = (s: SortedPiece) => `${s.piece.classLimit ?? ""}|${s.piece.chaos?.effect ?? ""}`;
  const classes = new Map<string | null, ModuleClass>();
  for (const s of all) {
    if (s.group !== group) continue;
    const className = s.piece.classLimit ?? null;
    let cls = classes.get(className);
    if (!cls) classes.set(className, (cls = { className, count: 0, rows: [], shortOf: [] }));
    cls.count++;
    const key = keyOf(s);
    let row = cls.rows.find((r) => r.key === key);
    if (!row) {
      const effect = s.piece.chaos?.effect;
      row = {
        key, effect: effect ? chaosEffectPillText(s.piece.chaosLines?.[0]?.text, effect) : null, rows: [],
        staying: against ? all.filter((o) => keyOf(o) === key && (o.group === "keep" || o.group === "protected")) : [],
      };
      cls.rows.push(row);
    }
    row.rows.push(s);
    const why = plainReason(s.reason);
    if (group === "reroll" && !cls.shortOf.includes(why)) cls.shortOf.push(why);
  }
  return [...classes.values()];
}

/** The reason without its group, said above: `To reroll: every…` → `Every…`. */
export function plainReason(reason: string): string {
  const text = reason.replace(/^[^:]+: /, "");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The pieces by reason, in the order each is first met. */
export function byReason(rows: readonly SortedPiece[]): Array<[string, SortedPiece[]]> {
  const out = new Map<string, SortedPiece[]>();
  for (const r of rows) {
    const list = out.get(r.reason);
    if (list) list.push(r);
    else out.set(r.reason, [r]);
  }
  return [...out].map(([reason, list]) => [plainReason(reason), list]);
}
