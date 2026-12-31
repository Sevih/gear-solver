/**
 * Gear › Pieces › Sort out: the Chaos reactors or modules in the groups of
 * `lib/inventory/sortOut.ts`, one group at a time, its reason said once above
 * small tiles. A click on a tile shows the piece and the better ones on the left
 * (`SortOutPanel`); its box ticks it into the Scrap value card's selection.
 * Nothing is ticked beforehand, and a protected piece has no box.
 */
import { cx } from "../../design/cx.js";
import type { UiPiece } from "../../design/adapter.js";
import { EquipmentIcon } from "../../design/EquipmentIcon.js";
import { CHAOS_COMBAT_NOTE } from "../../lib/chaos/chaosView.js";
import { LINEUP_CONTENTS } from "../../lib/teams/gameTeams.js";
import { isOffered, SORT_GROUPS, type SortedOut, type SortedPiece, type SortGroup } from "../../lib/inventory/sortOut.js";
import { byReason, moduleClasses, plainReason, shortLines, spokenLines, type ModuleClass, type ShortLine } from "../../lib/inventory/sortOutRows.js";

export type SortKind = keyof SortedOut;
const KINDS: ReadonlyArray<[SortKind, string]> = [["reactors", "Reactors"], ["modules", "Modules"]];
/** The staying copies drawn beside the extra ones; the others are counted. */
const STAYING_SHOWN = 4;

/** Said once above the tiles. A Reactor's group with several reasons has them as headings. */
const ABOUT: Record<SortKind, Partial<Record<SortGroup, string>>> = {
  reactors: {
    outclassed: "Epic. A free Reactor has the same lines, at the same rank or better: click one to compare.",
    weak: "Epic, every line at rank D or E.",
    reroll: "Legendary, every line at rank C or lower: worth a reroll, not offered to dissolve.",
    keep: "Not offered to dissolve.",
    protected: "In use, locked or holding an Astral Prism: never offered.",
  },
  modules: {
    extra: "At least two others of the same class and effect are as good or better.",
    reroll: "Legendary Modules you have enough of: reroll them for an effect their class is short of.",
    keep: "Your two best of each effect, and what couldn't be read.",
    protected: "In use, locked or holding an Astral Prism: never offered.",
  },
};

export interface SortOutViewProps {
  /** Null: what uses the pieces isn't all read. */
  sorted: SortedOut | null;
  /** Why, when null. */
  unread: string;
  kind: SortKind;
  onKind: (k: SortKind) => void;
  /** The group shown; the first one with pieces when it has none. */
  group: SortGroup;
  onGroup: (g: SortGroup) => void;
  selection: ReadonlySet<string>;
  onToggleSelect: (id: string) => void;
  onTickMany: (pieces: UiPiece[], on: boolean) => void;
  selectedId: string | null;
  onShow: (id: string) => void;
  /** The modes whose lineups the plugin never read: said first, but the sort
   *  goes on, a closed mode would block it for weeks. */
  lineupsNeverRead?: readonly string[];
}

type TileProps = Pick<SortOutViewProps, "selection" | "onToggleSelect" | "selectedId" | "onShow">;

export function SortOutView({ sorted, unread, kind, onKind, group, onGroup, onTickMany, lineupsNeverRead = [], ...tiles }: SortOutViewProps) {
  if (!sorted) return <p role="alert" className="py-3 text-[12.5px] text-amber-200">{unread}</p>;
  const { selection } = tiles;
  const list = sorted[kind];
  const groups = SORT_GROUPS.flatMap((g) => {
    const rows = list.filter((s) => s.group === g.id);
    return rows.length > 0 ? [{ ...g, rows }] : [];
  });
  const shown = groups.find((g) => g.id === group) ?? groups[0];
  const neverRead = LINEUP_CONTENTS.filter((c) => lineupsNeverRead.includes(c.name));
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {neverRead.length > 0 && (
        <details role="alert" className="mt-2 rounded-lg border border-amber-400/35 bg-amber-500/10 px-3 py-1.5 text-[12.5px] leading-relaxed text-amber-200">
          <summary className="cursor-pointer">
            <strong className="text-amber-50">Lineups not read yet ({neverRead.map((c) => c.name).join(", ")})</strong>: a piece you use there can be offered here.
          </summary>
          To have them read, open in the game:
          <ul className="list-disc pl-5">
            {neverRead.map((c) => <li key={c.id}><strong className="text-amber-50">{c.name}</strong>: {c.open}{c.during && <>, which only exists during {c.during}</>}</li>)}
          </ul>
          {neverRead.some((c) => c.during) && <p>If you can&apos;t open it now, check the pieces you use there yourself, and lock them in the game: a locked piece is never offered here.</p>}
        </details>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2">
        <div role="group" aria-label="Kind of piece" className="flex gap-1">
          {KINDS.map(([k, label]) => {
            const n = sorted[k].filter((s) => isOffered(s.group)).length;
            return (
              <Choice key={k} on={k === kind} onClick={() => onKind(k)} title={`${n} of your ${sorted[k].length} ${label} can be dissolved`}>
                {label} <Count n={n} />
                <Ticked rows={sorted[k]} selection={selection} />
              </Choice>
            );
          })}
        </div>
        <span aria-hidden className="h-5 w-px bg-white/15" />
        <div role="group" aria-label="Group shown" className="flex flex-wrap gap-1">
          {groups.map((g) => {
            return (
              <Choice key={g.id} on={g === shown} offered={g.offered} onClick={() => onGroup(g.id)} title={g.offered ? "Can be dissolved" : undefined}>
                {g.label} <Count n={g.rows.length} />
                <Ticked rows={g.rows} selection={selection} />
              </Choice>
            );
          })}
        </div>
      </div>
      {!shown ? <p className="py-6 text-center text-[13px] text-white">No {kind === "reactors" ? "Reactor" : "Module"} in your inventory.</p> : (<>
        <div className="flex items-baseline gap-3 pb-2 text-[12.5px] leading-snug text-zinc-200">
          <p className="min-w-0">
            {ABOUT[kind][shown.id]}
            {shown.offered && <span className="text-zinc-400"> Tick what you want to dissolve, then do it in the game.</span>}
          </p>
          {shown.offered && <TickAll rows={shown.rows} selection={selection} onTickMany={onTickMany} what={`all ${shown.rows.length}`} className="ml-auto" />}
        </div>
        {/* Keyed: each group opens at its top. */}
        <div key={`${kind}-${shown.id}`} data-sort-group={shown.id} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-0.5 pb-2 pr-1">
          {kind === "modules"
            ? moduleClasses(list, shown.id).map((c) => <ClassSection key={c.className ?? ""} cls={c} group={shown.id} offered={shown.offered} onTickMany={onTickMany} {...tiles} />)
            : (shown.id === "keep" ? byReason(shown.rows) : [["", shown.rows] as const]).map(([reason, rows]) => (
              <section key={reason}>
                {reason && <h3 className="mb-1.5 text-[12.5px] text-zinc-300">{reason} <Count n={rows.length} /></h3>}
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-1.5">
                  {rows.map((r) => <Tile key={r.piece.id} row={r} {...tiles} />)}
                </ul>
              </section>
            ))}
        </div>
      </>)}
    </div>
  );
}

const Count = ({ n }: { n: number }) => <span className="ml-1 text-[12px] opacity-70">{n}</span>;

/** The pieces ticked behind a button: the selection holds across lists and groups, only one is on screen. */
function Ticked({ rows, selection }: { rows: readonly SortedPiece[]; selection: ReadonlySet<string> }) {
  const n = rows.filter((r) => selection.has(r.piece.id)).length;
  return n > 0 ? <span className="ml-1.5 text-[12px] text-amber-200">{n} ticked</span> : null;
}

function Choice({ on, offered = false, onClick, title, children }: { on: boolean; offered?: boolean; onClick: () => void; title?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      title={title}
      className={cx(
        "h-8 rounded-lg border px-2.5 text-[12.5px] font-medium transition-colors",
        on ? "border-cyan-400/60 bg-cyan-500/15 text-cyan-200"
          : offered ? "border-amber-400/30 bg-amber-500/10 text-amber-100 hover:bg-amber-500/20" : "border-white/7 bg-black/25 text-white hover:bg-white/10",
      )}
    >
      {children}
    </button>
  );
}

function TickAll({ rows, selection, onTickMany, what, className }: {
  rows: readonly SortedPiece[]; selection: ReadonlySet<string>; onTickMany: SortOutViewProps["onTickMany"]; what: string; className?: string;
}) {
  const all = rows.every((r) => selection.has(r.piece.id));
  return (
    <button type="button" onClick={() => onTickMany(rows.map((r) => r.piece), !all)} className={cx("h-8 shrink-0 rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-3 text-[12.5px] font-medium text-cyan-100 hover:bg-cyan-500/20", className)}>
      {all ? "Untick" : "Tick"} {what}
    </button>
  );
}

/** A class's Modules, a row by effect: its text once, then the tiles. */
function ClassSection({ cls, group, offered, onTickMany, ...tiles }: TileProps & { cls: ModuleClass; group: SortGroup; offered: boolean; onTickMany: SortOutViewProps["onTickMany"] }) {
  return (
    <section>
      <h3 className="flex items-center gap-1.5 text-[12.5px] font-semibold text-white">
        {cls.className && <img src={`/img/ui/class/IG_Turn_Class_${cls.className}.webp`} alt="" className="h-4.5 w-4.5 object-contain" draggable={false} />}
        {cls.className ?? "Class not read"} <Count n={cls.count} />
      </h3>
      {cls.shortOf.length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-[12.5px] leading-snug text-zinc-300">
          {cls.shortOf.map((s) => <li key={s}>{s}</li>)}
        </ul>
      )}
      <ul className="mt-1.5 space-y-1.5">
        {cls.rows.map((row) => {
          const more = row.staying.slice(STAYING_SHOWN);
          return (
            <li key={row.key} data-sort-effect={row.key} className="rounded-lg border border-white/6 bg-white/[0.012] px-2.5 py-2">
              <div className="flex items-center gap-3 text-[12.5px] leading-snug text-white">
                <span className="min-w-0">{row.effect ?? "Effect not read"}</span>
                {offered && <TickAll rows={row.rows} selection={tiles.selection} onTickMany={onTickMany} what={row.rows.length === 1 ? "it" : `these ${row.rows.length}`} className="ml-auto" />}
              </div>
              <div className="mt-1.5 flex gap-3">
                {row.staying.length > 0 && (
                  <div className="w-60 shrink-0 border-r border-white/10 pr-3">
                    <Caption>You keep <Count n={row.staying.length} /></Caption>
                    <ul className="grid grid-cols-2 gap-1.5">
                      {row.staying.slice(0, STAYING_SHOWN).map((r) => <Tile key={r.piece.id} row={r} boxed={false} {...tiles} />)}
                    </ul>
                    {more.length > 0 && <p className="mt-1 text-[12px] text-zinc-400" title={more.map((r) => spokenLines(r.piece)).join("\n")}>+{more.length} more</p>}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  {row.staying.length > 0 && <Caption>{group === "reroll" ? "To reroll" : "Extra"} <Count n={row.rows.length} /></Caption>}
                  <ul className={cx("grid gap-1.5", group === "protected" ? "grid-cols-[repeat(auto-fill,minmax(220px,1fr))]" : "grid-cols-[repeat(auto-fill,126px)]")}>
                    {row.rows.map((r) => <Tile key={r.piece.id} row={r} {...tiles} />)}
                  </ul>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const Caption = ({ children }: { children: React.ReactNode }) => <div className="mb-1 text-[12px] text-zinc-400">{children}</div>;

export function LineShort({ line }: { line: ShortLine }) {
  return (
    <span className={cx("block truncate", line.combatOnly && line.label ? "text-white/65" : "text-white")} title={`${line.title}${line.label ? ` ${line.value}` : ""}${line.combatOnly ? `\n${CHAOS_COMBAT_NOTE}` : ""}`}>
      {line.rank && <span className="mr-1 font-bold" style={{ color: line.rank.color }}>{line.rank.letter}</span>}
      {line.label} {line.value}
    </span>
  );
}

/** `boxed` false: a copy that stays, beside those to tick. */
function Tile({ row: { piece, group, reason }, boxed = true, selection, onToggleSelect, selectedId, onShow }: TileProps & { row: SortedPiece; boxed?: boolean }) {
  const selected = selection.has(piece.id);
  const shown = piece.id === selectedId;
  const box = boxed && group !== "protected";
  const lines = shortLines(piece);
  const spoken = `${piece.name}${lines.length > 0 ? `: ${spokenLines(piece)}` : ""}`;
  return (
    <li className={cx("relative flex rounded-lg border", selected ? "border-amber-300/60 bg-amber-400/10" : "border-white/6 bg-black/20 hover:bg-white/5", shown && "ring-2 ring-cyan-300/80")}>
      <button type="button" onClick={() => onShow(piece.id)} aria-pressed={shown} aria-label={`Show ${spoken}`} className={cx("flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1.5 text-left text-[12.5px] leading-[16px]", box && "pr-6")}>
        <EquipmentIcon piece={piece.iconPiece} size={32} detail="mini" lock />
        <span className="min-w-0 flex-1">
          {lines.length > 0 ? lines.map((l, i) => <LineShort key={i} line={l} />) : <span className="text-white/60">Not read</span>}
          {group === "protected" && boxed && <span className="block truncate text-[12px] text-zinc-400" title={plainReason(reason)}>{plainReason(reason)}</span>}
        </span>
      </button>
      {box && (
        <label className="absolute right-0 top-0 cursor-pointer p-1.5">
          <input type="checkbox" checked={selected} onChange={() => onToggleSelect(piece.id)} aria-label={`Tick ${spoken}`} className="block h-3.5 w-3.5 cursor-pointer accent-amber-400" />
        </label>
      )}
    </li>
  );
}
