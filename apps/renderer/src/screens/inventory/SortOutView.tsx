/**
 * Gear › Pieces › Sort out: the Chaos reactors or modules in the groups of
 * `lib/inventory/sortOut.ts`, each with its reason and the pieces that outclass
 * it. A box ticks a piece into the Scrap value card's selection; nothing is
 * ticked beforehand, and a protected piece has no box.
 */
import { cx } from "../../design/cx.js";
import type { UiPiece } from "../../design/adapter.js";
import { ChaosLines } from "../../design/ChaosLines.js";
import { EquipmentIcon } from "../../design/EquipmentIcon.js";
import { LINEUP_CONTENTS } from "../../lib/teams/gameTeams.js";
import { SORT_GROUPS, type SortedOut, type SortedPiece } from "../../lib/inventory/sortOut.js";

export type SortKind = keyof SortedOut;
const KINDS: ReadonlyArray<[SortKind, string]> = [["reactors", "Reactors"], ["modules", "Modules"]];
/** The outclassing pieces named on a card; the others are counted. */
const BETTER_SHOWN = 3;

export interface SortOutViewProps {
  /** Null: what uses the pieces isn't all read. */
  sorted: SortedOut | null;
  /** Why, when null. */
  unread: string;
  kind: SortKind;
  onKind: (k: SortKind) => void;
  selection: ReadonlySet<string>;
  onToggleSelect: (id: string) => void;
  onSelectMany: (pieces: UiPiece[]) => void;
  selectedId: string | null;
  onShow: (id: string) => void;
  /** The modes whose lineups the plugin never read: said first, but the sort
   *  goes on, a closed mode would block it for weeks. */
  lineupsNeverRead?: readonly string[];
}

export function SortOutView({ sorted, unread, kind, onKind, selection, onToggleSelect, onSelectMany, selectedId, onShow, lineupsNeverRead = [] }: SortOutViewProps) {
  if (!sorted) return <p role="alert" className="py-3 text-[12px] text-amber-200">{unread}</p>;
  const list = sorted[kind];
  const neverRead = LINEUP_CONTENTS.filter((c) => lineupsNeverRead.includes(c.name));
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {neverRead.length > 0 && (
        <div role="alert" className="mt-2 rounded-lg border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-[12px] leading-relaxed text-amber-200">
          <strong className="text-amber-50">Lineups not read yet: a piece you use there can be offered here.</strong> Check before you dissolve, or open in the game:
          <ul className="list-disc pl-5">
            {neverRead.map((c) => <li key={c.id}><strong className="text-amber-50">{c.name}</strong>: {c.open}</li>)}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1 py-2">
        {KINDS.map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-pressed={k === kind}
            onClick={() => onKind(k)}
            className={cx(
              "h-7 rounded-md border px-2.5 text-[11px] font-medium transition-colors",
              k === kind ? "border-cyan-400/60 bg-cyan-500/15 text-cyan-200" : "border-white/7 bg-black/25 text-white hover:bg-white/10",
            )}
          >
            {label} <span className="ml-1 font-mono text-[10px] opacity-70">{sorted[k].length}</span>
          </button>
        ))}
        <span className="ml-2 text-[11.5px] text-zinc-300">Tick what you want to dissolve, then do it in the game. Nothing is ticked for you.</span>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
        {list.length === 0 && <p className="py-6 text-center text-[13px] text-white">No {kind === "reactors" ? "Reactor" : "Module"} in your inventory.</p>}
        {SORT_GROUPS.map((g) => {
          const rows = list.filter((s) => s.group === g.id);
          if (rows.length === 0) return null;
          return (
            // Keyed by kind: each list opens on its own defaults.
            <details key={`${kind}-${g.id}`} open={g.offered || g.id === "reroll"} data-sort-group={g.id} className="rounded-xl border border-white/6 bg-white/[0.012] px-3 py-2">
              <summary className="cursor-pointer text-[12.5px] font-semibold text-white">
                {g.label} <span className="ml-1 font-mono text-[11px] text-zinc-300">{rows.length}</span>
                {g.offered && <span className="ml-2 text-[11px] font-normal text-amber-200">can be dissolved</span>}
              </summary>
              {g.offered && (
                <button type="button" onClick={() => onSelectMany(rows.map((r) => r.piece))} className="mt-1.5 text-[11px] text-cyan-300 underline-offset-2 hover:underline">Select these {rows.length}</button>
              )}
              <ul className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(330px,1fr))] gap-2">
                {rows.map((r) => (
                  <SortCard
                    key={r.piece.id} row={r} shown={r.piece.id === selectedId} onShow={onShow}
                    selected={selection.has(r.piece.id)} onToggleSelect={g.id === "protected" ? undefined : onToggleSelect}
                  />
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </div>
  );
}

function SortCard({ row, shown, selected, onShow, onToggleSelect }: {
  row: SortedPiece; shown: boolean; selected: boolean; onShow: (id: string) => void; onToggleSelect?: (id: string) => void;
}) {
  const { piece, reason, better } = row;
  const more = better.length - BETTER_SHOWN;
  return (
    <li className={cx("flex gap-2.5 rounded-lg border p-2", selected ? "border-amber-300/60 bg-amber-400/10" : shown ? "border-cyan-300/70 bg-cyan-500/10" : "border-white/6 bg-black/20")}>
      <div className="flex shrink-0 flex-col items-center gap-1.5">
        <button type="button" onClick={() => onShow(piece.id)} aria-label={`Show ${piece.name}`} title="Show this piece on the left">
          <EquipmentIcon piece={piece.iconPiece} size={52} />
        </button>
        {onToggleSelect && (
          <input type="checkbox" checked={selected} onChange={() => onToggleSelect(piece.id)} aria-label={`Select ${piece.name}`} className="h-4 w-4 accent-amber-400" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        {piece.classLimit && <div className="text-[10.5px] font-semibold text-zinc-300">{piece.classLimit}</div>}
        <ChaosLines lines={piece.chaosLines ?? []} compact />
        <p className="mt-1 text-[11px] leading-snug text-zinc-300">{reason}</p>
        {better.length > 0 && (
          <ul className="mt-1.5 space-y-1.5 border-l-2 border-cyan-400/40 pl-2">
            {better.slice(0, BETTER_SHOWN).map((b) => (
              <li key={b.id} className="flex items-start gap-1.5">
                <button type="button" onClick={() => onShow(b.id)} aria-label={`Show ${b.name}`} title="Show this piece on the left" className="shrink-0">
                  <EquipmentIcon piece={b.iconPiece} size={30} detail="mini" />
                </button>
                <ChaosLines lines={b.chaosLines ?? []} compact />
              </li>
            ))}
            {more > 0 && <li className="text-[10.5px] text-zinc-400">+{more} more</li>}
          </ul>
        )}
      </div>
    </li>
  );
}
