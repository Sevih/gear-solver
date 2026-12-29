/**
 * Scrap value card — under the piece panel in the Inventory's left column.
 * Prices the selected pieces, or the filtered view when nothing is selected,
 * and carries the selection controls. Information only: nothing here acts
 * on the game.
 */
import { cx } from "../../design/cx.js";
import { formatGold, formatRange, type ScrapValue } from "../../lib/inventory/scrapValue.js";
import type { MaterialRow } from "../../lib/inventory/scrapCard.js";

/** Material tiles shown before the rest folds into "+n more". */
const MATERIALS_SHOWN = 6;

const GOLD_ICON = "/img/items/CM_Goods_Gold.webp";

const SELECT_SHOWN = {
  label: "Select all shown",
  title: "Add the pieces shown to the selection, not those the slot buttons hide, except those carrying an Astral Prism",
};

export interface ScrapCardProps {
  scrap: ScrapValue;
  /** "2 selected" or "37 shown". */
  label: string;
  materials: MaterialRow[];
  selectMode: boolean;
  selectedCount: number;
  /** Selected pieces priced though the slot buttons hide them (Scrap). */
  hiddenCount?: number;
  /** Selected pieces left out: not offered on this tab (Scrap). */
  notOfferedCount?: number;
  /** Selected pieces carrying Astral Prisms. */
  prismSelected?: number;
  /** Those the last "Select …" button left out, to tick one by one. */
  prismLeft?: number;
  /** Absent where each piece has its own box (Sort out). */
  onToggleMode?: () => void;
  onSelectShown: () => void;
  /** Absent when the screen has no solver exclusions to offer. */
  onSelectExcluded?: () => void;
  /** Scrap: "Select never used" only takes the pieces the rules offer. */
  offeredOnly?: boolean;
  /** « Select all shown », where the pieces priced aren't all those on screen (Sort out). */
  selectShown?: { label: string; title: string };
  onClear: () => void;
}

export function ScrapCard({
  scrap, label, materials, selectMode, selectedCount, hiddenCount = 0, notOfferedCount = 0, prismSelected = 0, prismLeft = 0, onToggleMode, onSelectShown, onSelectExcluded, offeredOnly = false, selectShown = SELECT_SHOWN, onClear,
}: ScrapCardProps) {
  const { sell, dissolve, unknown } = scrap;
  const shown = materials.slice(0, MATERIALS_SHOWN);
  const rest = materials.slice(MATERIALS_SHOWN);
  const hasGold = dissolve.gold.max > 0;
  const notes = [`${dissolve.count} dissolvable`];
  if (dissolve.enhancedCount > 0) notes.push(`${dissolve.enhancedCount} enhanced: refund not counted`);
  if (unknown > 0) notes.push(`${unknown} not in the game data`);

  return (
    <section className="shrink-0 rounded-xl border border-white/6 bg-white/[0.012] px-4 py-3">
      <header className="flex items-baseline justify-between">
        <h3 className="text-[12px] font-semibold text-white">Scrap value</h3>
        <span className="text-[11px] text-white/70">{label}</span>
      </header>

      <div className="mt-2.5 flex items-center gap-2 text-[11.5px]">
        <span className="w-14 shrink-0 text-white/70">Sell</span>
        <img src={GOLD_ICON} alt="Gold" className="h-4 w-4 shrink-0 object-contain" />
        <span className="font-mono text-white">{formatGold(sell.gold)}</span>
        <span className="ml-auto text-[10.5px] text-white/60">{sell.count} sellable</span>
      </div>

      <div className="mt-2 flex items-start gap-2 text-[11.5px]">
        <span className="w-14 shrink-0 pt-0.5 text-white/70">Dissolve</span>
        <div className="min-w-0 flex-1">
          {hasGold && (
            <div className="flex items-center gap-2">
              <img src={GOLD_ICON} alt="Gold" className="h-4 w-4 shrink-0 object-contain" />
              <span className="font-mono text-white">{formatRange(dissolve.gold)}</span>
            </div>
          )}
          {materials.length > 0 && (
            <div className={cx("flex flex-wrap items-center gap-1.5", hasGold && "mt-1.5")}>
              {shown.map((m) => <MaterialTile key={m.id} m={m} />)}
              {rest.length > 0 && (
                <span
                  title={rest.map((m) => `${formatRange(m)} × ${m.name}`).join("\n")}
                  className="text-[10.5px] text-white/70 underline decoration-dotted"
                >
                  +{rest.length} more
                </span>
              )}
            </div>
          )}
          {!hasGold && materials.length === 0 && <span className="text-white/60">nothing</span>}
        </div>
      </div>

      <p className="mt-2 text-[10.5px] leading-snug text-white/60">{notes.join(" · ")}</p>

      {hiddenCount > 0 && (
        <p className="mt-2 text-[10.5px] leading-snug text-amber-200">{hiddenCount} hidden by the slot buttons, counted.</p>
      )}
      {notOfferedCount > 0 && (
        <p className="mt-2 text-[10.5px] leading-snug text-white/70">
          {notOfferedCount} selected but not offered on this tab, not counted.
        </p>
      )}
      {prismSelected > 0 && (
        <p role="alert" className="mt-2 rounded-md border border-fuchsia-500 bg-fuchsia-600/30 px-2 py-1 text-[11px] font-semibold leading-snug text-white">
          {prismSelected === 1 ? "1 selected piece carries an Astral Prism" : `${prismSelected} selected pieces carry Astral Prisms`}
        </p>
      )}
      {prismLeft > 0 && (
        <p className="mt-2 text-[10.5px] leading-snug text-fuchsia-300">
          {prismLeft === 1 ? "1 piece with an Astral Prism not selected: tick it yourself if you mean to." : `${prismLeft} pieces with Astral Prisms not selected: tick them one by one if you mean to.`}
        </p>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-white/6 pt-2.5">
        {onToggleMode && <CardButton
          onClick={onToggleMode}
          active={selectMode}
          title={selectMode
            ? "Selection mode on: a click on a tile selects or unselects it. Click to leave (the selection is kept)."
            : "Turn on selection mode: a click on a tile then selects or unselects it. Ctrl+click always does."}
        >
          {selectMode ? "Selecting…" : "Select pieces"}
        </CardButton>}
        <CardButton onClick={onSelectShown} title={selectShown.title}>{selectShown.label}</CardButton>
        {onSelectExcluded && (
          <CardButton onClick={onSelectExcluded} title={`Add every never-used piece ${offeredOnly ? "listed here " : ""}to the selection, except those carrying an Astral Prism`}>Select never used</CardButton>
        )}
        <CardButton onClick={onClear} disabled={selectedCount + notOfferedCount === 0} title="Empty the selection">Clear</CardButton>
        <span className="ml-auto text-[10.5px] text-white/70">{selectedCount} selected</span>
      </div>
    </section>
  );
}

/** One material: 24 px icon (or a neutral square with its first two
 *  letters), the quantity as a badge, the name on hover. */
function MaterialTile({ m }: { m: MaterialRow }) {
  return (
    <span
      title={`${formatRange(m)} × ${m.name}`}
      className="relative grid h-8 w-8 place-items-center rounded-md border border-white/6 bg-black/30"
    >
      {m.icon ? (
        <img src={`/img/items/${m.icon}.webp`} alt="" className="h-6 w-6 object-contain" />
      ) : (
        <span className="grid h-6 w-6 place-items-center rounded bg-white/6 text-[9.5px] font-semibold text-white/70">
          {m.name.slice(0, 2)}
        </span>
      )}
      <span className="absolute -bottom-1 -right-1 rounded bg-black/85 px-0.5 font-mono text-[8.5px] leading-tight text-white">
        {formatRange(m)}
      </span>
    </span>
  );
}

function CardButton({ onClick, title, active, disabled, children }: {
  onClick: () => void; title: string; active?: boolean; disabled?: boolean; children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      disabled={disabled}
      className={cx(
        "rounded-md border px-2 py-1 text-[10.5px] font-medium transition-colors disabled:opacity-40",
        active
          ? "border-amber-300/60 bg-amber-400/15 text-amber-100 hover:bg-amber-400/25"
          : "border-white/10 bg-white/3 text-white/80 hover:bg-white/6",
      )}
    >
      {children}
    </button>
  );
}
