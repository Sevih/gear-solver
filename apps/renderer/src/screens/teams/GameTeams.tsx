/**
 * Teams tab, under the modes — what the game keeps, read only (sevih, 20/12):
 * the preparation screen's teams (name, CP, heroes at their position) and the
 * lineups saved after a fight, by content and boss (damage, date, chain order,
 * and where each saved piece is now). "Import" makes a Gear Solver team out of
 * either; nothing is written to the game.
 */
import { useMemo, useState, type ReactNode } from "react";
import { isChaosSlot, type GameData, type GameTeam, type GearPiece, type Lineup } from "@gear-solver/core";
import { CharacterPortrait, SlotMini } from "../../design/EquipmentIcon.js";
import { GearCardBody } from "../../design/GearCard.js";
import { GearGrid } from "../../design/GearGrid.js";
import { RichTooltip } from "../../design/RichTooltip.js";
import { cx } from "../../design/cx.js";
import { toUiPiece } from "../../design/adapter.js";
import { toEngineSlot } from "../../design/tokens.js";
import { gameTeamName, LINEUP_CONTENTS, lineupBossOf, lineupPieceCounts, lineupPieceIn, lineupPieceState, lineupSlotsMissing } from "../../lib/teams/gameTeams.js";
import { PlaceArt } from "./TeamsModes.js";
import { num } from "../../lib/format.js";

export interface GameTeamsHero { name: string; displayCharId: number; cls: string | null; element: string | null }

interface GameTeamsProps {
  gameTeams: readonly GameTeam[];
  lineups: readonly Lineup[];
  game: GameData | null;
  heroes: ReadonlyMap<string, GameTeamsHero>;
  pieceByUid: ReadonlyMap<string, GearPiece>;
  onImportTeam: (team: GameTeam) => void;
  onImportLineup: (lineup: Lineup) => void;
}

const importButton = "inline-flex h-7 shrink-0 items-center rounded-md border border-cyan-400/40 bg-cyan-500/15 px-2.5 text-[11.5px] text-cyan-100 hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-40";

export function GameTeams({ gameTeams, lineups, game, heroes, pieceByUid, onImportTeam, onImportLineup }: GameTeamsProps) {
  const inRoster = (uids: ReadonlyArray<string | null | undefined>) => uids.some((u) => u && heroes.has(u));
  const shown = gameTeams.filter((t) => t.heroes.some(Boolean));
  return (
    <>
      <section aria-label="In-game teams" className="flex flex-col gap-2 border-t border-white/7 pt-3">
        <h2 className="font-display text-[14px] font-semibold text-white">In-game teams</h2>
        <p className="max-w-3xl text-[11.5px] text-zinc-400">
          The teams of the game's preparation screen, each hero at their position. Import one to build it here: what each hero wears now comes as their build, Chaos pieces included. Nothing changes in the game.
        </p>
        {shown.length === 0 ? (
          <p className="text-[11.5px] italic text-zinc-400">No team read yet. They come with the game's login.</p>
        ) : (
          <div className="grid gap-2.5" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))" }}>
            {shown.map((t) => (
              <div key={t.num} className="flex items-center gap-3 rounded-xl border border-white/7 bg-bg-elev-2 px-3 py-2.5">
                <Diamond uids={t.heroes} heroes={heroes} chain={null} />
                <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                  <span className="max-w-full truncate text-[13px] font-semibold text-white" title={gameTeamName(t)}>{gameTeamName(t)}</span>
                  <span className="font-mono text-[11px] tabular-nums text-zinc-300">{t.cp > 0 ? `${num(t.cp)} CP` : "CP —"}</span>
                  <button type="button" className={importButton} disabled={!inRoster(t.heroes)} onClick={() => onImportTeam(t)} title="Make a Gear Solver team of these heroes, with what they wear now">Import</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-label="Saved lineups" className="flex flex-col gap-2 border-t border-white/7 pt-3">
        <h2 className="font-display text-[14px] font-semibold text-white">Saved lineups</h2>
        <p className="max-w-3xl text-[11.5px] text-zinc-400">
          The lineups you saved in the game after a fight, with the pieces each hero wore. Import one to keep it under its boss, its pieces as the builds.
        </p>
        {LINEUP_CONTENTS.map((c) => (
          <ContentLineups
            key={c.id}
            name={c.name}
            open={c.open}
            during={c.during}
            icon={game?.teamBosses?.modes.find((m) => m.id === c.mode)?.icon ?? null}
            lineups={lineups.filter((l) => l.content === c.id)}
            {...{ game, heroes, pieceByUid, inRoster, onImportLineup }}
          />
        ))}
      </section>
    </>
  );
}

/** One content's lineups, folded under its name; how to get them when there
 *  are none. */
function ContentLineups({ name, open, during, icon, lineups, inRoster, ...rest }: {
  name: string;
  open: string;
  during: string | null;
  icon: string | null;
  lineups: readonly Lineup[];
  inRoster: (uids: ReadonlyArray<string | null | undefined>) => boolean;
} & Pick<GameTeamsProps, "game" | "heroes" | "pieceByUid" | "onImportLineup">) {
  const { game } = rest;
  // In the game's order (Normal, Hard, Very Hard), then the best damage first
  // (the two records of a raid).
  const rows = useMemo(() => lineups
    .map((l) => ({ lineup: l, boss: lineupBossOf(l, game) }))
    .sort((a, b) => a.lineup.bossKey - b.lineup.bossKey || b.lineup.damage - a.lineup.damage), [lineups, game]);
  return (
    <details className="rounded-xl border border-white/7 bg-bg-elev-2">
      <summary className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-[12.5px] text-white">
        <PlaceArt path={icon} name={name} size={26} />
        <span className="font-semibold">{name}</span>
        <span className="text-[11px] text-zinc-400">{rows.length > 0 ? `${rows.length} lineup${rows.length === 1 ? "" : "s"}` : "None read yet"}</span>
      </summary>
      <div className="flex flex-col gap-2 border-t border-white/7 px-3 py-2.5">
        {rows.length === 0 ? (
          <p className="text-[11.5px] text-zinc-400">{`Open ${open} in the game${during ? ` (it only exists during ${during})` : ""}, with the capture plugin up to date (Settings › Setup): the lineups you saved there show here.`}</p>
        ) : rows.map(({ lineup, boss }) => (
          <LineupRow key={lineup.id} lineup={lineup} boss={boss} canImport={inRoster(lineup.teams.flatMap((t) => t.heroes.map((h) => h?.uid)))} {...rest} />
        ))}
      </div>
    </details>
  );
}

function LineupRow({ lineup, boss, canImport, game, heroes, pieceByUid, onImportLineup }: {
  lineup: Lineup;
  boss: ReturnType<typeof lineupBossOf>;
  canImport: boolean;
} & Pick<GameTeamsProps, "game" | "heroes" | "pieceByUid" | "onImportLineup">) {
  const [open, setOpen] = useState(false);
  const counts = lineupPieceCounts(lineup, pieceByUid);
  const missing = lineupSlotsMissing(lineup);
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-white/6 bg-black/20 px-2.5 py-2">
      <div className="flex flex-wrap items-center gap-3">
        <PlaceArt path={boss.image} name={boss.name} size={40} />
        <div className="flex w-56 min-w-0 flex-col">
          <span className="truncate text-[12.5px] font-semibold text-white" title={boss.name}>{boss.name}</span>
          <span className="text-[11px] text-zinc-400">
            <span className="font-mono tabular-nums text-zinc-200">{num(lineup.damage)}</span> damage
            {lineup.savedAt && ` · ${lineup.savedAt.slice(0, 10)}`}
          </span>
        </div>
        {lineup.teams.map((t, i) => <Diamond key={i} uids={t.heroes.map((h) => h?.uid ?? null)} heroes={heroes} chain={t.chain} />)}
        <div className="flex min-w-0 flex-1 flex-wrap gap-1.5 text-[10.5px]">
          {counts.gone > 0 && <span className="rounded border border-rose-400/40 bg-rose-500/12 px-1.5 py-0.5 text-rose-100">{`${pieces(counts.gone)} no longer in your inventory`}</span>}
          {counts.other > 0 && <span className="rounded border border-amber-400/40 bg-amber-500/12 px-1.5 py-0.5 text-amber-100">{`${pieces(counts.other)} on another hero`}</span>}
          {counts.gone + counts.other === 0 && <span className="text-zinc-400">No piece gone or on another hero</span>}
          {missing > 0 && <span className="rounded border border-white/10 bg-white/4 px-1.5 py-0.5 text-zinc-300" title="The game's save has no piece for these slots">{`${missing} slot${missing === 1 ? "" : "s"} not in the save`}</span>}
        </div>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="inline-flex h-7 shrink-0 items-center rounded-md border border-white/8 bg-white/3 px-2.5 text-[11.5px] text-zinc-200 hover:bg-white/6">{open ? "Hide pieces" : "Show pieces"}</button>
        <button
          type="button"
          className={importButton}
          disabled={!canImport}
          onClick={() => onImportLineup(lineup)}
          title={`Make ${lineup.teams.length > 1 ? "two Gear Solver teams" : "a Gear Solver team"} of this lineup, ${boss.place ? "under its boss" : "under Unsorted"}`}
        >Import</button>
      </div>
      {open && lineup.teams.flatMap((t) => t.heroes).map((h) => h && (
        <div key={h.uid} className="flex flex-wrap items-center gap-3 border-t border-white/6 pt-2">
          <HeroName uid={h.uid} heroes={heroes} />
          <GearGrid gap="gap-1" cell={(designSlot) => {
            const slot = toEngineSlot(designSlot);
            const saved = lineupPieceIn(h, slot);
            const state = saved ? lineupPieceState(saved.uid, h.uid, pieceByUid) : null;
            // The piece as it is today; a gone one as it was saved.
            const piece = saved ? pieceByUid.get(saved.uid) ?? saved : null;
            const ui = piece ? toUiPiece(piece, game) : null;
            const tile = <SlotMini slot={designSlot} piece={ui?.iconPiece ?? null} size={36} />;
            return (
              <div
                key={designSlot}
                data-piece-state={state?.at}
                className={cx("rounded-md", state?.at === "gone" && "opacity-60 ring-1 ring-rose-400/60", state?.at === "other" && "ring-1 ring-amber-400/60")}
                title={state?.at === "gone" ? "No longer in your inventory"
                  : state?.at === "other" ? `Worn by ${heroes.get(state.heroUid)?.name ?? "a hero not in the roster"}`
                    : !saved ? `Nothing saved here${isChaosSlot(slot) ? "" : " (the game's save has no piece for this slot)"}` : undefined}
              >
                {ui ? <RichTooltip placement="right" className="cursor-help" content={<GearCardBody piece={ui} game={game} effects="card" inTooltip />}>{tile}</RichTooltip> : tile}
              </div>
            );
          }} />
          <span className="text-[11px] text-zinc-400">{ownersLine(h.gear.map((g) => lineupPieceState(g.uid, h.uid, pieceByUid)), heroes)}</span>
        </div>
      ))}
    </div>
  );
}

const pieces = (n: number) => `${n} piece${n === 1 ? "" : "s"}`;

/** « 2 on Saeran · 1 gone » — where a saved hero's pieces went. */
function ownersLine(states: ReadonlyArray<ReturnType<typeof lineupPieceState>>, heroes: ReadonlyMap<string, GameTeamsHero>): string {
  const n = new Map<string, number>();
  for (const s of states) if (s.at === "other") n.set(s.heroUid, (n.get(s.heroUid) ?? 0) + 1);
  const gone = states.filter((s) => s.at === "gone").length;
  return [
    states.length === 0 && "No piece in the game's save",
    ...[...n].map(([uid, k]) => `${k} on ${heroes.get(uid)?.name ?? "a hero not in the roster"}`),
    gone > 0 && `${gone} gone`,
  ].filter(Boolean).join(" · ");
}

function HeroName({ uid, heroes }: { uid: string; heroes: ReadonlyMap<string, GameTeamsHero> }) {
  const h = heroes.get(uid);
  return (
    <div className="flex w-44 shrink-0 items-center gap-2">
      {h ? <CharacterPortrait charId={h.displayCharId} name={h.name} cls={h.cls} element={h.element} size={32} /> : <div className="h-8 w-8 rounded-md border border-dashed border-white/12" />}
      <span className="truncate text-[12px] font-medium text-white">{h?.name ?? "Not in the roster"}</span>
    </div>
  );
}

/** Grid area of each position: 0 right, 1 top, 2 bottom, 3 left. */
const AREA: ReadonlyArray<{ gridColumn: number; gridRow: number }> = [
  { gridColumn: 3, gridRow: 2 }, { gridColumn: 2, gridRow: 1 }, { gridColumn: 2, gridRow: 3 }, { gridColumn: 1, gridRow: 2 },
];
export const POSITION_NAMES = ["right", "top", "bottom", "left"];

/** Four cells laid out as on the game's team screen: `h` px high, the side ones
 *  at mid-height of the two others. */
export function Positions({ w, h, cell }: { w: number; h: number; cell: (position: number) => ReactNode }) {
  const row = Math.round(h * 0.56);
  return (
    <div className="grid shrink-0 gap-x-1" style={{ gridTemplateColumns: `repeat(3, ${w}px)`, gridTemplateRows: `repeat(3, ${row}px)`, marginBlock: Math.ceil((h - row) / 2) }}>
      {AREA.map((area, i) => <div key={i} data-position={i} style={{ ...area, height: h, width: w }} className="self-center">{cell(i)}</div>)}
    </div>
  );
}

/** Four heroes laid out as on the game's team screen, with their rank in the
 *  chain order when it is known. */
function Diamond({ uids, heroes, chain }: { uids: ReadonlyArray<string | null>; heroes: ReadonlyMap<string, GameTeamsHero>; chain: readonly number[] | null }) {
  return (
    <div className="my-1.5 grid shrink-0 grid-cols-3 gap-x-0.5" style={{ gridTemplateRows: "repeat(3, 17px)" }}>
      {uids.map((uid, i) => {
        const h = uid ? heroes.get(uid) : null;
        const rank = chain ? chain.indexOf(i) + 1 : 0;
        const label = `${uid ? h?.name ?? "Not in the roster" : "Empty"} (${POSITION_NAMES[i]})${rank > 0 ? `, chain order ${rank}` : ""}`;
        return (
          <div key={i} data-position={i} style={AREA[i]} className="relative h-[30px] w-[30px] self-center" title={label}>
            {h ? <CharacterPortrait charId={h.displayCharId} name={h.name} cls={h.cls} element={h.element} size={30} /> : <div className={cx("h-[30px] w-[30px] rounded-md border border-dashed", uid ? "border-amber-400/40" : "border-white/12")} />}
            {rank > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-3 w-3 place-items-center rounded-full bg-bg-app font-mono text-[8.5px] leading-none text-cyan-200">{rank}</span>}
          </div>
        );
      })}
    </div>
  );
}
