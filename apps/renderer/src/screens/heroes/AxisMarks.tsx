/**
 * The marks under a hero in Heroes › Progress (board B, sevih 18/12): one
 * glyph per axis, always in the same place, its state in its colour — green
 * filled the stock maxes it now, amber dashed almost (`NEAR`), dim green
 * maxed, dim green in a dotted box at a target set below the maximum, grey
 * short or not known, struck through when left out.
 */
import { cx } from "../../design/cx.js";
import type { AxisMark, MarkSlot, MarkState } from "../../lib/heroes/heroCosts.js";

const GLYPH: Record<MarkSlot, string> = {
  level: "M5 10l5-5 5 5M5 15l5-5 5 5",
  skills: "M3 5c2-1 5-1 7 1 2-2 5-2 7-1v11c-2-1-5-1-7 1-2-2-5-2-7-1zM10 6v11",
  affinity: "M10 16.5s-6-3.6-6-8a3.4 3.4 0 0 1 6-2.3 3.4 3.4 0 0 1 6 2.3c0 4.4-6 8-6 8z",
  gift: "M3 7.5h14v3H3zM4.2 10.5h11.6v6.5H4.2zM10 7.5v9.5M10 7.5C9 4.5 5.5 3.8 5.5 5.8S8.5 7.5 10 7.5zm0 0c1-3 4.5-3.7 4.5-1.7S11.5 7.5 10 7.5z",
  ee: "M3.5 16.5l7-7M8.5 3.5l8 8M10.5 2.5l6.5 6.5-2 2-6.5-6.5z",
  transcend: "M10 2.8l2.2 4.6 5 .7-3.6 3.5.9 5L10 14.2l-4.5 2.4.9-5L2.8 8.1l5-.7z",
};

const STATE: Record<MarkState, { box: string; stroke: string; heart: string; says: string }> = {
  pay: { box: "border-emerald-400 bg-emerald-800", stroke: "#a7f3d0", heart: "#f472b6", says: "your stock is enough, the heroes before this one served first" },
  near: { box: "border-dashed border-amber-400", stroke: "#fcd34d", heart: "#fcd34d", says: "almost: every cost at least 80 % in stock" },
  max: { box: "border-transparent", stroke: "#4b8f73", heart: "#4b8f73", says: "maxed" },
  target: { box: "border-dotted border-[#4b8f73]", stroke: "#4b8f73", heart: "#4b8f73", says: "target reached" },
  short: { box: "border-transparent", stroke: "#71717a", heart: "#71717a", says: "stock short" },
  unknown: { box: "border-transparent", stroke: "#71717a", heart: "#71717a", says: "stock or cost not known" },
  excluded: { box: "border-transparent", stroke: "#52525b", heart: "#52525b", says: "not aimed for (hero's detail)" },
};

export function AxisMarks({ marks }: { marks: readonly AxisMark[] }) {
  return (
    <span className="flex justify-center gap-0.5">
      {marks.map((m) => {
        const st = STATE[m.state];
        const heart = m.slot === "affinity";
        const label = `${m.axes.map((a) => `${a.label} ${a.now} → ${a.goal}${m.state === "target" && a.max != null ? ` (max ${a.max})` : ""}`).join(", ")}: ${st.says}`;
        return (
          <span
            key={m.slot} role="img" aria-label={label} title={label} data-mark={m.state}
            className={cx("flex h-3.5 w-3.5 items-center justify-center rounded border", st.box)}
          >
            <svg width="10" height="10" viewBox="0 0 20 20" aria-hidden="true">
              <path
                d={GLYPH[m.slot]} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                stroke={heart ? st.heart : st.stroke} fill={heart && (m.state === "pay" || m.state === "max" || m.state === "target") ? st.heart : "none"}
              />
              {m.state === "excluded" && <path d="M3 17L17 3" stroke="#a1a1aa" strokeWidth="2" strokeLinecap="round" />}
            </svg>
          </span>
        );
      })}
    </span>
  );
}
