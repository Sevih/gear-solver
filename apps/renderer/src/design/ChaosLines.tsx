/**
 * The lines of a Chaos reactor / module (client 1.4.23) on its gear card, in
 * place of mains, subs and gems: the reactor's lines or the module's Unique
 * Effect in the game's words, each after its rank letter (SSS…E, in the
 * game's color), then its Astral Prisms — each after its icon (element and
 * content), the stat and its amount only, name and level on hover (G1). A battle-only line (an
 * element line, most module effects) and a prism (its content only) are
 * dimmed: shown, never counted in stats or CP. Rows from
 * `lib/chaos/chaosView.ts`.
 */
import { cx } from "./cx.js";
import { GameText } from "./GameText.js";
import { CHAOS_COMBAT_NOTE, type ChaosLine } from "../lib/chaos/chaosView.js";

export function ChaosLines({ lines, compact = false }: { lines: readonly ChaosLine[]; compact?: boolean }) {
  if (lines.length === 0) return <div className="text-[12px] text-white/65">No effect read</div>;
  return (
    <ul className={cx("space-y-0.5 leading-snug", compact ? "text-[12px]" : "text-[12.5px]")}>
      {lines.map((l, i) => (
        <li
          key={i}
          className={cx(l.combatOnly ? "text-white/65" : "text-white", l.icon && "flex items-center gap-1")}
          title={l.content ? `${l.detail ? `${l.detail} — ` : ""}In ${l.content} only — not counted in stats or CP.` : l.combatOnly ? CHAOS_COMBAT_NOTE : undefined}
        >
          {l.rank && <span className="mr-1 font-bold" style={{ color: l.rank.color }} title={`Rank ${l.rank.letter}`}>{l.rank.letter}</span>}
          {l.icon && <img src={`/img/items/${l.icon}.webp`} alt={l.detail ?? ""} className={cx("shrink-0 object-contain", compact ? "h-5 w-5" : "h-6.5 w-6.5")} draggable={false} />}
          <GameText text={l.text} />
          {l.combatOnly && !l.icon && <span className="ml-1 text-[12px] text-white/65">({l.content ? `${l.content} only` : "battle only"})</span>}
        </li>
      ))}
    </ul>
  );
}
