/**
 * Builder +15 passives panel — every Singularity option a +15 piece can roll,
 * as a matrix: one line per kind (vs Earth … vs Dark, all targets, in
 * Singularity, Singularity Ultimate), one column per group (Weapon /
 * Accessory / Armor), so a kind sits on the same line in every group and the
 * layout never moves (`passiveMatrix`, mock-up validated by sevih 16/12).
 * A passive no owned piece carries is greyed, not clickable, and says so on
 * hover; a pick kept on one (from a filter preset) shows amber, a click drops
 * it. A required passive carries its minimum grade: left click one up, right
 * click one down.
 */
import type { Dispatch, MouseEvent } from "react";
import type { GameData } from "@gear-solver/core";
import { cx } from "../../design/cx.js";
import type { PassivePick, PassivePicks, SolverAction } from "../../lib/solver/builderFilters.js";
import {
  passiveMatrix, singularityGradeColor, stepGrade, PASSIVE_GROUPS, SINGULARITY_GRADES, type PassiveGroup, type PassiveMatrixRow,
} from "../../lib/singularityPassives.js";
import type { PassiveEntry } from "./catalogs.js";
import { Panel } from "./Panel.js";

const GROUP_TITLES: Record<PassiveGroup, string> = { weapon: "Weapon", accessory: "Accessory", armor: "Armor" };
/** The dot of a « vs ‹element› » line. */
const ELEMENT_DOT: Record<string, string> = { earth: "#51cf66", water: "#4dabf7", fire: "#ff6b6b", light: "#ffe066", dark: "#cc5de8" };

export function PassivesPanel({
  passives = { weapon: [], accessory: [], armor: [] }, passivePicks, game, dispatch,
}: {
  /** +15 passive families the inventory carries, per group (what is owned). */
  passives?: Record<PassiveGroup, PassiveEntry[]>;
  passivePicks?: PassivePicks;
  /** The Singularity table: the families, the grade letters' colors. */
  game?: Pick<GameData, "singularityOptions"> | null;
  dispatch: Dispatch<SolverAction>;
}) {
  const picks = (g: PassiveGroup): Record<string, PassivePick> => passivePicks?.[g] ?? {};
  const rows = passiveMatrix(game ?? null, Object.fromEntries(PASSIVE_GROUPS.map((g) => [g, Object.keys(picks(g))])));
  const owned = Object.fromEntries(PASSIVE_GROUPS.map((g) => [g, new Set(passives[g].map((e) => e.family))])) as Record<PassiveGroup, Set<string>>;
  return (
    <Panel
      title="+15 passives"
      hint="Every passive a +15 piece can roll (a piece below +15 has none). Click to cycle off → required → excluded. A required one keeps only the pieces carrying it at the chosen grade or better (several in a group = any of them), so a piece without a passive is dropped; an excluded one drops it at any grade. The letter after a required one is its minimum grade: left click one up, right click one down. Grey: you don't own a piece with it. With a Target, one against another element than the boss's still picks the pieces but adds no damage."
      width="w-[30rem]"
    >
      {rows.length === 0 ? (
        <div className="text-[10.5px] italic text-white/65">The +15 passives arrive with the game data.</div>
      ) : (
        <div className="grid grid-cols-[7.5rem_repeat(3,minmax(0,1fr))] items-center gap-x-1.5 gap-y-1">
          <span className="text-[10px] uppercase tracking-wider text-white/50">Family</span>
          {PASSIVE_GROUPS.map((g) => (
            <span key={g} className="text-[10px] uppercase tracking-wider text-white/70">{GROUP_TITLES[g]}</span>
          ))}
          {rows.map((row) => (
            <MatrixRow key={row.key} row={row} picks={picks} owned={owned} game={game} dispatch={dispatch} />
          ))}
        </div>
      )}
    </Panel>
  );
}

function MatrixRow({ row, picks, owned, game, dispatch }: {
  row: PassiveMatrixRow;
  picks: (g: PassiveGroup) => Record<string, PassivePick>;
  owned: Record<PassiveGroup, Set<string>>;
  game?: Pick<GameData, "singularityOptions"> | null;
  dispatch: Dispatch<SolverAction>;
}) {
  return (
    <>
      <span className="flex min-h-7 items-center gap-1.5 text-[11px] text-white/90">
        <span
          aria-hidden
          className={cx("h-2 w-2 shrink-0 rounded-full", !row.element && "border border-white/25")}
          style={row.element ? { background: ELEMENT_DOT[row.element] } : undefined}
        />
        {row.label}
      </span>
      {PASSIVE_GROUPS.map((group) => {
        const family = row.cells[group];
        if (!family) return <span key={group} className="text-center text-[11px] text-white/25" title="This group can't roll it">—</span>;
        return (
          <PassiveCell
            key={group}
            group={group}
            family={family}
            pick={picks(group)[family]}
            owned={owned[group].has(family)}
            game={game}
            dispatch={dispatch}
          />
        );
      })}
    </>
  );
}

/** One family of one group: its chip (DMG+ / DMG−), and its minimum grade
 *  beside it when required. */
function PassiveCell({ group, family, pick, owned, game, dispatch }: {
  group: PassiveGroup;
  family: string;
  pick: PassivePick | undefined;
  owned: boolean;
  game?: Pick<GameData, "singularityOptions"> | null;
  dispatch: Dispatch<SolverAction>;
}) {
  const state = pick?.state ?? "off";
  // A pick on a passive no owned piece carries: shown so it can be dropped.
  const orphan = !owned && state !== "off";
  const disabled = !owned && !orphan;
  const text = group === "armor" ? "DMG−" : "DMG+";
  const title = disabled ? "You don't own a piece with this passive"
    : orphan ? `${state === "required" ? "Required" : "Excluded"}, but you don't own a piece with it — click to drop it`
    : state === "off" ? `${family} — click to require`
    : state === "required" ? `${family} — required, grade ≥ ${pick!.minGrade} (click to exclude)`
    : `${family} — excluded at any grade (click to clear)`;
  const onClick = () => {
    if (disabled) return;
    dispatch(orphan ? { type: "clearPassivePick", group, family } : { type: "cyclePassivePick", group, family });
  };
  const minGrade = pick?.minGrade ?? SINGULARITY_GRADES[0];
  const step = (by: 1 | -1) => dispatch({ type: "setPassiveMinGrade", group, family, grade: stepGrade(minGrade, by) });
  return (
    <span className="flex min-h-7 items-center gap-0.5">
      <button
        type="button"
        onClick={onClick}
        aria-disabled={disabled || undefined}
        aria-label={`${GROUP_TITLES[group]} · ${family}`}
        title={title}
        className={cx(
          "h-6 min-w-0 flex-1 rounded-md border px-1.5 text-[10.5px] font-medium transition-colors",
          disabled ? "cursor-not-allowed border-dashed border-white/10 bg-transparent text-white/35"
            : orphan ? "border-amber-400/55 bg-amber-500/12 text-amber-100 hover:bg-amber-500/20"
            : state === "required" ? "border-cyan-400/55 bg-cyan-500/15 text-cyan-50 hover:bg-cyan-500/25"
            : state === "excluded" ? "border-rose-400/50 bg-rose-500/12 text-rose-100 line-through hover:bg-rose-500/20"
            : "border-white/12 bg-white/3 text-white/90 hover:bg-white/8",
        )}
      >
        {text}
      </button>
      {state === "required" && !orphan && (
        <button
          type="button"
          onClick={() => step(1)}
          onContextMenu={(e: MouseEvent) => { e.preventDefault(); step(-1); }}
          aria-label={`Minimum grade ${minGrade} for ${family}`}
          title="Minimum grade — left click: one up · right click: one down"
          className="h-6 min-w-7 rounded-md border border-white/14 bg-black/30 px-1 font-mono text-[10.5px] font-bold"
          style={{ color: singularityGradeColor(minGrade, game) }}
        >
          ≥{minGrade}
        </button>
      )}
    </span>
  );
}
