/**
 * A Chaos reactor / module card (client 1.4.23): icon, name, its lines or its
 * Unique Effect in the game's words, combat-only lines dimmed. Rows from
 * `lib/chaos/chaosView.ts`. `compact` drops the header to one line for the
 * hero's Chaos row.
 */
import { memo } from "react";
import { RichTooltip } from "./RichTooltip.js";
import type { Character } from "@gear-solver/core";
import { cx } from "./cx.js";
import { GameText } from "./GameText.js";
import { RARITY, toDesignRarity } from "./tokens.js";
import { CHAOS_COMBAT_NOTE, type ChaosView } from "../lib/chaos/chaosView.js";

/** The worn reactor / module as small icons, the card in a tooltip (the
 *  hero's row in Builds). Nothing when the hero wears none. */
export function ChaosMinis({ views, size = 26 }: { views: readonly ChaosView[]; size?: number }) {
  if (views.length === 0) return null;
  return (
    <div className="flex items-center gap-1">
      {views.map((v) => {
        const rarity = RARITY[toDesignRarity(v.rarity)];
        return (
          <RichTooltip key={v.uid} placement="right" className="cursor-help" content={<div className="w-64"><ChaosCard view={v} /></div>}>
            <span className="relative block rounded-md border" style={{ width: size, height: size, borderColor: rarity.bd, background: rarity.bg }}>
              {v.icon && (
                <img
                  src={`/img/items/${v.icon}.webp`}
                  alt={v.name}
                  className="absolute inset-0 h-full w-full object-contain"
                  draggable={false}
                  onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                />
              )}
            </span>
          </RichTooltip>
        );
      })}
    </div>
  );
}

export const ChaosCard = memo(function ChaosCard({
  view, wearer, compact = false,
}: { view: ChaosView; wearer?: Character | null; compact?: boolean }) {
  const rarity = RARITY[toDesignRarity(view.rarity)];
  const size = compact ? 28 : 40;
  return (
    <div className={cx("flex gap-2 rounded-md border bg-black/25", compact ? "p-1.5" : "p-2")} style={{ borderColor: rarity.bd }}>
      <div className="relative shrink-0 rounded-md" style={{ width: size, height: size, background: rarity.bg }}>
        {view.icon && (
          <img
            src={`/img/items/${view.icon}.webp`}
            alt=""
            className="absolute inset-0 h-full w-full object-contain"
            draggable={false}
            onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
          />
        )}
        {view.locked && !compact && (
          <img src="/img/ui/inven/CT_Slot_Lock.webp" alt="Locked" className="pointer-events-none absolute -bottom-1 -left-1 h-4 w-4" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5">
          <span className="truncate text-[12px] font-semibold" style={{ color: rarity.fg }}>{view.name}</span>
          {view.className && <span className="shrink-0 text-[10.5px] text-white/60">{view.className}</span>}
          {wearer !== undefined && !compact && (
            <span className="ml-auto shrink-0 text-[10.5px] text-white/60">
              {wearer ? `Equipped on ${wearer.name ?? `#${wearer.charId}`}` : "Free"}
            </span>
          )}
        </div>
        {view.lines.length === 0 ? (
          <div className="text-[11px] text-white/50">No effect read</div>
        ) : (
          <ul className={cx("text-[11px] leading-snug", compact ? "mt-0" : "mt-0.5")}>
            {view.lines.map((l, i) => (
              <li key={i} className={l.combatOnly ? "text-white/55" : "text-white"} title={l.content ? `In ${l.content} only — not counted in stats or CP.` : l.combatOnly ? CHAOS_COMBAT_NOTE : undefined}>
                <GameText text={l.text} />
                {l.combatOnly && <span className="ml-1 text-[10px] text-white/45">({l.content ? `${l.content} only` : "battle only"})</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
});
