/**
 * "+N equivalent" on a result card — the pieces equivalent to the one shown
 * (same stats for the build: `lib/solver/equivalents.ts`) that the solve left
 * out in its favor. Hover lists them with who holds each.
 */
import type { ReactNode } from "react";
import { effectiveCharacter, type Character, type GameData, type GearPiece } from "@gear-solver/core";
import { RichTooltip } from "../../design/RichTooltip.js";
import { displayNameOf } from "../../lib/heroes/heroName.js";

/** One line per alternative: who holds it — worn, else reserved by a
 *  Worklist entry (`worklistClaims`, as the solve that picked the shown piece
 *  read them: R-136), else "Free". */
export function alternativeLines(
  uids: readonly string[],
  pieceByUid: ReadonlyMap<string, GearPiece>,
  charsByUid: ReadonlyMap<string, Character>,
  game: Pick<GameData, "characters"> | null,
  worklistClaims?: Readonly<Record<string, string>>,
): string[] {
  const nameOf = (uid: string) => {
    const c = charsByUid.get(uid);
    return c ? displayNameOf(c, effectiveCharacter(c, game?.characters).def) : null;
  };
  return uids.map((uid) => {
    const owner = pieceByUid.get(uid)?.equippedBy ?? null;
    if (owner) return `Worn by ${nameOf(owner) ?? "a hero not in the roster"}`;
    const claim = worklistClaims?.[uid];
    if (claim) return `Reserved by ${nameOf(claim) ?? "a hero not in the roster"} (Worklist)`;
    return "Free";
  });
}

/** Wrap `card` with the badge, when the piece has alternatives. */
export function withAlternatives(card: ReactNode, lines: readonly string[] | undefined): ReactNode {
  if (!lines || lines.length === 0) return card;
  const content = (
    <div className="flex max-w-64 flex-col gap-1 text-[11px]">
      <span className="text-white">{`${lines.length} more with the same stats for this build — any of them works (only the gems differ, or nothing at all):`}</span>
      <ul className="flex flex-col gap-0.5 text-zinc-300">
        {lines.map((l, i) => <li key={i}>{l}</li>)}
      </ul>
    </div>
  );
  return (
    <div className="relative h-full">
      {card}
      <span className="absolute -top-2 right-3 z-10">
        <RichTooltip content={content} className="cursor-help">
          <span className="rounded-sm border border-cyan-400/40 bg-bg-app px-1.5 py-px text-[10px] text-cyan-200">{`+${lines.length} equivalent`}</span>
        </RichTooltip>
      </span>
    </div>
  );
}
