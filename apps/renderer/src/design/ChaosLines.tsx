/**
 * The lines of a Chaos reactor / module (client 1.4.23) on its gear card, in
 * place of mains, subs and gems: the reactor's lines or the module's Unique
 * Effect in the game's words, each after its rank letter (SSS…E, in the
 * game's color), then its Astral Prisms. A battle-only line (an
 * element line, most module effects) and a prism (its content only) are
 * dimmed: shown, never counted in stats or CP. Rows from
 * `lib/chaos/chaosView.ts`.
 */
import { cx } from "./cx.js";
import { GameText } from "./GameText.js";
import { CHAOS_COMBAT_NOTE, type ChaosLine } from "../lib/chaos/chaosView.js";

export function ChaosLines({ lines, compact = false }: { lines: readonly ChaosLine[]; compact?: boolean }) {
  if (lines.length === 0) return <div className="text-[11px] text-white/50">No effect read</div>;
  return (
    <ul className={cx("space-y-0.5 leading-snug", compact ? "text-[11px]" : "text-[12px]")}>
      {lines.map((l, i) => (
        <li
          key={i}
          className={l.combatOnly ? "text-white/55" : "text-white"}
          title={l.content ? `In ${l.content} only — not counted in stats or CP.` : l.combatOnly ? CHAOS_COMBAT_NOTE : undefined}
        >
          {l.rank && <span className="mr-1 font-bold" style={{ color: l.rank.color }} title={`Rank ${l.rank.letter}`}>{l.rank.letter}</span>}
          <GameText text={l.text} />
          {l.combatOnly && <span className="ml-1 text-[10px] text-white/45">({l.content ? `${l.content} only` : "battle only"})</span>}
        </li>
      ))}
    </ul>
  );
}
