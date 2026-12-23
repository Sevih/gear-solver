/**
 * Teams › World Boss › « Ranked team »: the ten first of the ranking read in
 * the game, and the choice of the one whose two teams the plan takes. A
 * player's team is known once the user opened them in the game; their line
 * then becomes usable by itself. Rules in `lib/teams/rankedList.ts`.
 */
import { useMemo, useState } from "react";
import type { Character, GameData, RankedTeam, WorldBossRanking } from "@gear-solver/core";
import { cx } from "../../design/cx.js";
import { CharacterPortrait } from "../../design/EquipmentIcon.js";
import { CyanButton, GhostButton } from "../../design/Shell.js";
import { usePersistedState } from "../../hooks/usePersistedState.js";
import { num } from "../../lib/format.js";
import { rankedRows, type RankedRow } from "../../lib/teams/rankedList.js";
import { unusualScores, unusualTeams } from "../../lib/teams/rankedUnusual.js";
import { rankedHeroes } from "../../lib/teams/rankedTeam.js";
import type { PlanPart } from "../../lib/teams/teams.js";

const HIDDEN_KEY = "gs.teams.rankedHidden";
/** The players marked unusual the user wants among the others all the same. */
const NORMAL_KEY = "gs.teams.rankedNormal";
const SMALL = "h-6! px-2!";
const FACE = 28;
const when = (ms: number) => new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

export interface RankedPanelProps {
  /** Of the league shown; null while it wasn't read this season. */
  ranking: WorldBossRanking | null;
  /** The teams opened this season in this league. */
  teams: readonly RankedTeam[];
  roster: readonly Character[];
  parts: readonly PlanPart[];
  nameOf: (charId: number) => string;
  game: GameData;
  /** The season's hardest league: unusual lines are marked there only. */
  hardest: boolean;
  /** The player whose team is being read, and whether anything else runs. */
  reading: string | null;
  busy: boolean;
  /** What taking this team would lose; null when nothing. */
  warningOf: (team: RankedTeam) => string | null;
  onUse: (team: RankedTeam) => void;
  onClose: () => void;
}

export function RankedPanel({ ranking, teams, roster, parts, nameOf, game, hardest, reading, busy, warningOf, onUse, onClose }: RankedPanelProps) {
  const [scope, setScope] = useState<"global" | "server">("global");
  const [stored, setHidden] = usePersistedState<string[]>(HIDDEN_KEY, []);
  const [normal, setNormal] = usePersistedState<string[]>(NORMAL_KEY, []);
  const [showHidden, setShowHidden] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const hidden = Array.isArray(stored) ? stored : [];
  const kept = Array.isArray(normal) ? normal : [];
  const teamMarks = useMemo(() => (hardest ? unusualTeams(teams, parts, game) : new Map<string, string>()), [teams, parts, hardest, game]);
  const scoreMarks = useMemo(() => (hardest ? unusualScores(ranking?.[scope] ?? []) : new Map<string, string>()), [ranking, scope, hardest]);
  const whyOf = (player: string) => [scoreMarks.get(player), teamMarks.get(player)].filter(Boolean).join("; ");
  const marks = new Map([...scoreMarks.keys(), ...teamMarks.keys()].filter((p) => !kept.includes(p)).map((p) => [p, whyOf(p)]));
  const rows = rankedRows(ranking?.[scope] ?? [], teams, new Set(hidden), marks);

  const line = (r: RankedRow, isHidden = false) => {
    const heroes = r.team ? rankedHeroes(r.team, roster, parts) : [];
    const warning = confirm === r.player && r.team ? warningOf(r.team) : null;
    const use = () => { if (r.team) { setConfirm(null); onUse(r.team); } };
    return (
      <li key={r.player} className={cx("flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-white/6 bg-black/20 px-2 py-1", (isHidden || r.unusual) && "opacity-60 hover:opacity-100")}>
        <span className="w-8 text-right font-mono text-[12px] tabular-nums text-zinc-300">{r.rank != null ? `#${r.rank}` : "–"}</span>
        <span className="w-24 text-right font-mono text-[12.5px] tabular-nums text-white">{num(r.damage)}</span>
        <span className="grid place-items-center" style={{ width: FACE, height: FACE }} title={r.favorite ? `Profile hero: ${nameOf(r.favorite)}` : undefined}>
          {r.favorite > 0 && <CharacterPortrait charId={r.favorite} name={nameOf(r.favorite)} size={FACE} />}
        </span>
        {r.team ? (
          <span className="flex items-center gap-2 border-l border-white/10 pl-3">
            {parts.filter((p) => p !== "supporters").map((p) => (
              <span key={p} className="flex gap-0.5">
                {heroes.filter((h) => h.part === p).map((h) => (
                  <span key={h.slot} title={h.heroUid ? nameOf(h.theirs.charId) : `${nameOf(h.theirs.charId)}, not owned`} className={cx(!h.heroUid && "opacity-40 grayscale")}>
                    <CharacterPortrait charId={h.theirs.charId} name={nameOf(h.theirs.charId)} size={FACE} />
                  </span>
                ))}
              </span>
            ))}
            <span className="text-[11px] text-zinc-400">
              {`opened ${when(r.team.at)}`}{r.team.damage !== r.damage && ` at ${num(r.team.damage)}`}
            </span>
          </span>
        ) : <span className="border-l border-white/10 pl-3 text-[11.5px] text-zinc-500">open this player in the game</span>}
        {r.unusual && <span className="text-[11.5px] text-amber-200">{`${r.team ? "Unusual team" : "Unusual"}: ${r.unusual}`}</span>}
        <span className="ml-auto flex items-center gap-1.5 text-[11.5px] text-amber-100">
          {warning ? (
            <>
              {warning}
              <GhostButton className={SMALL} onClick={use}>Yes</GhostButton>
              <GhostButton className={SMALL} onClick={() => setConfirm(null)}>No</GhostButton>
            </>
          ) : isHidden ? (
            <GhostButton className={SMALL} onClick={() => setHidden(hidden.filter((p) => p !== r.player))}>Show again</GhostButton>
          ) : (
            <>
              {r.team && (
                <CyanButton size="sm" className={SMALL} disabled={busy} onClick={() => (warningOf(r.team!) ? setConfirm(r.player) : use())}>
                  {reading === r.player ? "Reading…" : "Use this team"}
                </CyanButton>
              )}
              {r.unusual && (
                <span title="Put this player back among the others">
                  <GhostButton className={SMALL} onClick={() => setNormal([...kept, r.player])}>Show normally</GhostButton>
                </span>
              )}
              {kept.includes(r.player) && whyOf(r.player) && (
                <span title={`Unusual: ${whyOf(r.player)}. Back under the list.`}>
                  <GhostButton className={SMALL} onClick={() => setNormal(kept.filter((p) => p !== r.player))}>Mark again</GhostButton>
                </span>
              )}
              <span title="Leave this player out of the list, this season and the next ones. The next in the ranking takes the place.">
                <GhostButton className={SMALL} onClick={() => setHidden([...hidden, r.player])}>Hide</GhostButton>
              </span>
            </>
          )}
        </span>
      </li>
    );
  };

  return (
    <div role="region" aria-label="Ranked team" className="flex w-0 min-w-full flex-col gap-1.5 rounded-lg border border-cyan-400/25 bg-black/25 p-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-zinc-400">
        <span className="font-display text-[13px] font-semibold text-white">Ranked team</span>
        <span role="group" aria-label="Ranking" className="flex gap-1">
          {(["global", "server"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={scope === s} onClick={() => setScope(s)}
              className={cx("h-6 rounded-md border px-2 text-[11.5px]", scope === s ? "border-cyan-400/50 bg-cyan-400/10 text-cyan-100" : "border-white/8 text-zinc-300 hover:text-white")}>
              {s === "global" ? "Global" : "Server"}
            </button>
          ))}
        </span>
        <span>{ranking ? `Ranking read ${when(ranking.at)}` : "Open this league's ranking in the game to see its players here."}</span>
        <button type="button" onClick={onClose} aria-label="Close" className="ml-auto px-1 text-[14px] text-zinc-400 hover:text-white">×</button>
      </div>
      {rows.top.length > 0 && <ol className="flex flex-col gap-1">{rows.top.map((r) => line(r))}</ol>}
      {rows.opened.length > 0 && (
        <>
          <span className="text-[11.5px] text-zinc-400">Also opened in the game</span>
          <ul className="flex flex-col gap-1">{rows.opened.map((r) => line(r))}</ul>
        </>
      )}
      {rows.unusual.length > 0 && (
        <>
          <span className="text-[11.5px] text-zinc-400">Worth a second look</span>
          <ul className="flex flex-col gap-1">{rows.unusual.map((r) => line(r))}</ul>
        </>
      )}
      {hidden.length > 0 && (
        <button type="button" aria-expanded={showHidden} onClick={() => setShowHidden(!showHidden)} className="self-start text-[11.5px] text-zinc-400 underline-offset-2 hover:text-white hover:underline">
          {`${hidden.length} hidden`}
        </button>
      )}
      {showHidden && hidden.length > 0 && (
        <>
          {rows.hidden.length > 0 && <ul className="flex flex-col gap-1">{rows.hidden.map((r) => line(r, true))}</ul>}
          <span className="flex items-center gap-2 text-[11.5px] text-zinc-400">
            {hidden.length > rows.hidden.length && `${hidden.length - rows.hidden.length} not in this ranking`}
            <GhostButton className={SMALL} onClick={() => { setHidden([]); setShowHidden(false); }}>Show all again</GhostButton>
          </span>
        </>
      )}
    </div>
  );
}
