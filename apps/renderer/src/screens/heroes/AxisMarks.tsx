/**
 * What a hero still has to raise, under their portrait in Heroes › Progress:
 * one word per axis, always in the same order, its state in its colour — green
 * the stock maxes it now, amber almost (`NEAR`), grey short or not known,
 * struck through when left out. What is done is not listed.
 */
import { cx } from "../../design/cx.js";
import type { AxisMark, MarkSlot, MarkState } from "../../lib/heroes/heroCosts.js";

const WORD: Record<MarkSlot, string> = { level: "Level", skills: "Skills", affinity: "Affinity", gift: "Gift", ee: "EE", transcend: "Transcend" };

type Listed = Exclude<MarkState, "max" | "target">;
const STATE: Record<Listed, { look: string; says: string }> = {
  pay: { look: "bg-emerald-500/20 text-emerald-200", says: "your stock is enough, the heroes before this one served first" },
  near: { look: "bg-amber-500/15 text-amber-200", says: "almost: every cost at least 80 % in stock" },
  short: { look: "text-zinc-300", says: "not enough in stock" },
  unknown: { look: "text-zinc-300", says: "stock or cost not known" },
  excluded: { look: "text-zinc-400 line-through", says: "not aimed for (hero's detail)" },
};

/** The three colours in words, once above the heroes. */
export function AxisLegend() {
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-zinc-300">
      Left to raise:
      <span className={cx("rounded px-1.5", STATE.pay.look)}>enough in stock</span>
      <span className={cx("rounded px-1.5", STATE.near.look)}>almost</span>
      <span className="px-1">not enough</span>
    </span>
  );
}

export function AxisMarks({ marks }: { marks: readonly AxisMark[] }) {
  return (
    <span className="flex flex-wrap justify-center gap-x-0.5 gap-y-0.5 text-[12px] leading-4">
      {marks.map((m) => {
        if (m.state === "max" || m.state === "target") return null;
        const st = STATE[m.state];
        return (
          <span
            key={m.slot} data-mark={m.state} className={cx("rounded px-1", st.look)}
            title={`${m.axes.map((a) => `${a.label} ${a.now} → ${a.goal}`).join(", ")}: ${st.says}`}
          >{WORD[m.slot]}</span>
        );
      })}
    </span>
  );
}
