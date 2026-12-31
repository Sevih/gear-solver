/**
 * The left panel of Gear › Pieces › Sort out: the piece clicked, why it is in its
 * group, and the better ones under it, each line facing the same one of the
 * piece. The button ticks it, as its tile's box does.
 */
import { cx } from "../../design/cx.js";
import { ChaosLines } from "../../design/ChaosLines.js";
import { EquipmentIcon } from "../../design/EquipmentIcon.js";
import { RARITY } from "../../design/tokens.js";
import type { SortedPiece } from "../../lib/inventory/sortOut.js";
import { compareLines, type ShortLine } from "../../lib/inventory/sortOutRows.js";

/** The better ones compared; the others are counted. A Module's take one line each. */
const BETTER_SHOWN = { reactor: 3, module: 8 };

export function SortOutPanel({ row, selected, onToggleSelect }: { row: SortedPiece | null; selected: boolean; onToggleSelect: (id: string) => void }) {
  if (!row) {
    return (
      <aside className="flex h-full w-80 shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-white/6 bg-white/[0.012] px-6 py-8 text-center">
        <div className="text-[12.5px] font-medium text-white">No piece selected</div>
        <div className="mt-1 text-[12px] leading-snug text-white/70">Click a piece to see why it is here and compare it with the better ones.</div>
      </aside>
    );
  }
  const { piece, group, reason, better } = row;
  const isModule = piece.slot === "module";
  const compared = better.slice(0, isModule ? BETTER_SHOWN.module : BETTER_SHOWN.reactor);
  const more = better.length - compared.length;
  return (
    <aside aria-label="Piece shown" className="flex h-full w-80 shrink-0 flex-col overflow-hidden rounded-xl border border-white/8 bg-bg-elev-1">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        <div className="flex items-center gap-3">
          <EquipmentIcon piece={piece.iconPiece} size={48} lock />
          <div className="min-w-0">
            <div className="text-[13px] font-semibold leading-snug" style={{ color: RARITY[piece.rarity].fg }}>{piece.name}</div>
            <div className="text-[12px] text-zinc-300">{RARITY[piece.rarity].label}{piece.classLimit && ` · ${piece.classLimit}`}</div>
          </div>
        </div>
        <ChaosLines lines={piece.chaosLines ?? []} />
        <p className="text-[12.5px] leading-snug text-zinc-300">{reason}</p>
        {better.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-[12.5px] font-semibold text-white">As good or better ({better.length})</h3>
            {isModule ? (
              <table className="w-full table-fixed text-[12px] text-white">
                <thead>
                  <tr className="text-left text-[12px] text-zinc-400"><th className="font-normal">Same effect</th><th className="w-[72px] font-normal">This piece</th><th className="w-[72px] font-normal">Better one</th></tr>
                </thead>
                <tbody>
                  {compared.flatMap((b) => compareLines(piece, b).map(({ own, other }) => (
                    <tr key={b.id} data-better={b.id}>
                      <td className="py-0.5"><EquipmentIcon piece={b.iconPiece} size={26} detail="mini" lock /></td>
                      <Rolled line={own} />
                      <Rolled line={other} better={isBetter(own, other)} />
                    </tr>
                  )))}
                </tbody>
              </table>
            ) : compared.map((b) => (
              <div key={b.id} data-better={b.id} className="rounded-lg border border-white/8 bg-black/20 px-2 py-1.5">
                <div className="flex items-center gap-2 text-[12px]">
                  <EquipmentIcon piece={b.iconPiece} size={28} detail="mini" lock />
                  <span className="min-w-0 truncate" style={{ color: RARITY[b.rarity].fg }}>{b.name}</span>
                </div>
                <table className="mt-1 w-full table-fixed text-[12px] leading-[17px] text-white">
                  <thead>
                    <tr className="text-left text-[12px] text-zinc-400"><th className="font-normal">Line</th><th className="w-[72px] font-normal">This piece</th><th className="w-[72px] font-normal">Better one</th></tr>
                  </thead>
                  <tbody>
                    {compareLines(piece, b).map(({ own, other }, i) => (
                      <tr key={i}>
                        <td className="truncate pr-1" title={(own ?? other)!.title}>{(own ?? other)!.label}</td>
                        <Rolled line={own} />
                        <Rolled line={other} better={isBetter(own, other)} />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
            {more > 0 && <p className="text-[12px] text-zinc-400">+{more} more</p>}
          </div>
        )}
      </div>
      {group !== "protected" && (
        <div className="shrink-0 border-t border-white/8 px-4 py-2.5">
          <button
            type="button"
            aria-pressed={selected}
            onClick={() => onToggleSelect(piece.id)}
            className={cx(
              "w-full rounded-md border px-2.5 py-1.5 text-[12.5px] font-medium transition-colors",
              selected ? "border-amber-300/60 bg-amber-400/15 text-amber-100 hover:bg-amber-400/25" : "border-cyan-400/40 bg-cyan-500/15 text-cyan-100 hover:bg-cyan-500/25",
            )}
          >
            {selected ? "Ticked: click to untick" : "Tick this piece"}
          </button>
        </div>
      )}
    </aside>
  );
}

const isBetter = (own: ShortLine | null, other: ShortLine | null) => !!other && (own?.grade ?? 99) > (other.grade ?? 99);

function Rolled({ line, better = false }: { line: ShortLine | null; better?: boolean }) {
  if (!line) return <td className="text-white/65">–</td>;
  return (
    <td className={cx("whitespace-nowrap", better && "font-semibold text-emerald-300")}>
      {line.rank && <span className="mr-1 font-bold" style={{ color: line.rank.color }}>{line.rank.letter}</span>}{line.value}
    </td>
  );
}
