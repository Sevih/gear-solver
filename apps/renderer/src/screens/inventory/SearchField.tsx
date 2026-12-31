/**
 * The search over the pieces (`FilterState.query`): name, slot, rarity, main
 * and sub labels. Above the grid on Pieces, in the filter window for a Scrap
 * rule.
 */
import { cx } from "../../design/cx.js";

export function SearchField({ value, onChange, autoFocus, className }: {
  value: string;
  onChange: (query: string) => void;
  autoFocus?: boolean;
  className?: string;
}) {
  return (
    <div className={cx("relative", className)}>
      <input
        type="text"
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Search the pieces"
        placeholder="Search: name, slot, rarity, stat…"
        className="w-full rounded-md border border-white/10 bg-black/30 px-2.5 py-1.5 pr-7 text-[12.5px] text-white placeholder:text-white/65 focus:border-cyan-400/40 focus:outline-none"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-1.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded text-white/70 hover:bg-white/8 hover:text-white"
        >
          <svg viewBox="0 0 14 14" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
            <path d="M3 3 L11 11 M11 3 L3 11" />
          </svg>
        </button>
      )}
    </div>
  );
}
