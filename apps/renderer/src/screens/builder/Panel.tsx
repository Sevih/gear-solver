/**
 * Builder panel frame — the titled card every Builder panel renders in.
 */
import { useContext, useEffect, type ReactNode } from "react";
import { cx } from "../../design/cx.js";
import { HoverHint } from "../../design/HoverHint.js";
import { SidePanelsContext } from "./sidePanels.js";
import { ChevronIcon } from "../../design/Icons.js";

export function Panel({ title, hint, hintWidth, action, children, width, foldId }: {
  title: string;
  hint?: ReactNode;
  /** Popover max width for the hint — bump for long explanatory copy. */
  hintWidth?: number;
  /** Optional small trailing element rendered next to the title (e.g. a
   *  "clear" link for the Substat priority panel). */
  action?: ReactNode;
  children: ReactNode;
  /** Tailwind width class — most panels are 36 or 44, the Stat/Rating
   *  filters need more headroom. */
  width: string;
  /** A panel of the Optimizer's right column (`SIDE_PANELS`): a chevron folds
   *  it onto its title, kept across launches (`SidePanelsContext`). */
  foldId?: string;
}) {
  const side = useContext(SidePanelsContext);
  const foldable = foldId != null && side != null;
  const folded = foldable && side.folds[foldId] === true;
  // On screen: counted by « Fold all » (R-154).
  const register = foldId != null ? side?.register : undefined;
  useEffect(() => (register && foldId != null ? register(foldId) : undefined), [register, foldId]);
  const heading = hint ? (
    <HoverHint
      className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/70"
      name={title}
      text={hint}
      maxWidth={hintWidth}
    />
  ) : (
    <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/70">{title}</span>
  );
  return (
    <section className={cx("shrink-0 rounded-lg border border-white/8 bg-bg-elev-2 p-2", width)} data-fold={foldable ? foldId : undefined} data-folded={folded ? "true" : undefined}>
      <header className="flex items-center justify-between gap-1">
        {foldable ? (
          <span className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              onClick={() => side.toggle(foldId)}
              aria-expanded={!folded}
              aria-label={folded ? `Unfold ${title}` : `Fold ${title}`}
              title={folded ? "Unfold" : "Fold onto its title"}
              className="grid h-4 w-4 shrink-0 place-items-center rounded text-[10px] text-white/55 hover:bg-white/8 hover:text-white"
            ><ChevronIcon open={!folded} /></button>
            {heading}
          </span>
        ) : heading}
        {!folded && action}
      </header>
      {!folded && <div className="mt-1.5">{children}</div>}
    </section>
  );
}
