/**
 * Builder substat priority panel — per-stat weights and the Top % slider.
 */
import type { Dispatch } from "react";
import { StatIcon } from "../../design/EquipmentIcon.js";
import type { SolverAction } from "../../lib/solver/builderFilters.js";
import { Panel } from "./Panel.js";
import { SOLVER_STATS } from "./statColumns.js";
import { hasPriority } from "../../lib/heroPriority/weights.js";
import { CRIT_PRIORITY_KEYS } from "../../lib/solver/noCrit.js";
import { cx } from "../../design/cx.js";

/* ─────────────────────────────────────────────────────────────────────────
 * Substat priority panel — per-stat -1..3 + Top % slider
 * ───────────────────────────────────────────────────────────────────────── */
export function SubstatPriorityPanel({
  priority, topPct, dispatch, noCrit = false,
}: {
  priority: Record<string, number>;
  /** The hero can't crit (`heroCannotCrit`): CHC and CHD weights are ignored. */
  noCrit?: boolean;
  topPct: number;
  dispatch: Dispatch<SolverAction>;
}) {
  // Without a priority, SOLVE (Score) takes the outerpedia reco's weights, or
  // solves by Combat Power without a reco — the banner under the hero row says
  // which and offers the actions; this line only points there.
  const prioritized = hasPriority(priority);
  return (
    <Panel
      title="Substat priority"
      hint="Score = each stat of the build, in comparable units, × its priority (CHC and PEN count up to 100%). CP mode ignores the priorities, not Top %. Top % scales an absolute combo budget (100 = exhaustive) and each slot keeps its best-ranked pieces. Heuristic — too low a Top % drops optimal builds."
      action={
        <button
          type="button"
          onClick={() => dispatch({ type: "clearPriority" })}
          className="text-[10px] uppercase tracking-wider text-cyan-300 hover:text-cyan-200"
          title="Reset every priority to 0."
        >
          (clear)
        </button>
      }
      width="w-56"
    >
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-0.5">
        {SOLVER_STATS.map((s) => (
          <SubstatPriorityPanelRow
            key={s.key}
            stat={s}
            value={priority[s.key] ?? 0}
            ignored={noCrit && (CRIT_PRIORITY_KEYS as readonly string[]).includes(s.key)}
            onChange={(v) => dispatch({ type: "setPriority", stat: s.key, value: v })}
          />
        ))}
      </div>
      <div className="mt-2 flex items-center gap-2 border-t border-white/6 pt-2">
        <span className="text-[10.5px] uppercase tracking-wider text-white/60">Top %</span>
        <input
          type="range"
          min={5}
          max={100}
          step={1}
          value={topPct}
          onChange={(e) => dispatch({ type: "setTopPct", value: Number(e.target.value) })}
          className="min-w-0 flex-1 accent-cyan-400"
        />
        <span className="w-7 text-right font-mono text-[11px] tabular-nums text-white">{topPct}</span>
      </div>
      {noCrit && (
        <div className="mt-1 text-[10px] leading-snug text-amber-200/85">
          Can&apos;t crit: CHC and CHD don&apos;t count in the score and crit gems aren&apos;t aimed for. Stat filters on them still apply.
        </div>
      )}
      {!prioritized && (
        <div className="mt-1 text-[10px] leading-snug text-amber-300/80">
          No priority set: Solve takes the outerpedia reco's weights, or goes by Combat Power for a hero without one.
        </div>
      )}
    </Panel>
  );
}

function SubstatPriorityPanelRow({
  stat, value, onChange, ignored = false,
}: { stat: typeof SOLVER_STATS[number]; value: number; onChange: (v: number) => void; ignored?: boolean }) {
  return (
    <>
      <StatIcon stat={stat.iconKey} size={14} className={cx("pointer-events-none shrink-0", ignored && "opacity-35")} />
      <input
        type="range"
        min={-1}
        max={3}
        step={1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className={cx("min-w-0 flex-1 accent-cyan-400", ignored && "opacity-35")}
        title={ignored ? "Can't crit: ignored by the score" : undefined}
      />
      <span className={cx("w-4 text-right font-mono text-[10px] tabular-nums", ignored ? "text-white/35 line-through" : "text-white")}>{value}</span>
    </>
  );
}
