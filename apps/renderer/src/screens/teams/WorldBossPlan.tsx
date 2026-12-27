/**
 * Teams › World Boss — the plan of a season (sevih, 23/12): the two teams that
 * take turns, then the four supporters, whose Combat Power sets K's damage on
 * the boss's Break. Rules in `lib/teams/worldBossPlan.ts`. Shown like the
 * in-game teams, each hero at their position with their Combat Power. Under them,
 * the two teams' heroes in one build order, with an ordinary team's rows; a click
 * on a portrait opens the hero's row, on an empty place the picker.
 */
import { Children, useMemo, useRef, useState, useSyncExternalStore, type Dispatch, type ReactNode, type SetStateAction } from "react";
import type { Character, GameData, GearPiece, Inventory, RankedTeam, UserGeasLevels, WorldBossDeck, WorldBossLeague, WorldBossSeason } from "@gear-solver/core";
import { cx } from "../../design/cx.js";
import { CyanButton, GhostButton } from "../../design/Shell.js";
import { HeroPicker } from "../../design/HeroPicker.js";
import { num } from "../../lib/format.js";
import type { SolverFilters } from "../../lib/solver/builderFilters.js";
import type { WorklistEntry } from "../../lib/storage/worklist.js";
import { loosenedNote, placeRanked, rankedHeroes } from "../../lib/teams/rankedTeam.js";
import type { Ranked } from "../../hooks/useLineups.js";
import { rankedPicks } from "./rankedPicks.js";
import { RankedPanel } from "./RankedPanel.js";
import { buildPieces, buildStaleness, removeMember, setMemberRule, setMemberTeamCritRate, updateTeam, type LooseGems, type PlanPart, type Team, type TeamMember } from "../../lib/teams/teams.js";
import type { ModeView } from "../../lib/teams/teamModes.js";
import {
  addToPlan, placeSupporters, bonusMet, clearPlan, countedCp, importDeck, kDamage, leagueOf, moveInOrder, moveToPosition, partsOf, planHeroes, planOf, planOrder, planOutside, positionsOf, starsOwned, type PlanStep,
} from "../../lib/teams/worldBossPlan.js";
import { teamWorklistFor } from "../../lib/teams/teamWorklist.js";
import { composeSelected } from "../builder/composition.js";
import { RETRY_TEXT, type SolveCountsStore } from "../builder/solveCounts.js";
import { MemberRow, newId, type HeroView, type OutsideOf } from "./TeamCard.js";
import { wornGear } from "../../lib/teams/gameTeams.js";
import { POSITION_NAMES, Positions } from "./GameTeams.js";
import { CharacterPortrait } from "../../design/EquipmentIcon.js";
import { PlaceArt } from "./TeamsModes.js";
import type { SupporterProposal, TeamBuildState } from "./useTeamBuild.js";

const CLASS_NAME: Record<string, string> = { CCT_ATTACKER: "Striker", CCT_DEFENDER: "Defender", CCT_RANGER: "Ranger", CCT_MAGE: "Mage", CCT_PRIEST: "Healer" };
const elementName = (e: string) => e.replace(/^CET_/, "").toLowerCase().replace(/^./, (c) => c.toUpperCase());
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const TITLE: Record<PlanPart, string> = { team1: "Team 1", team2: "Team 2", supporters: "Supporters" };
export const PLAN_LABEL = "World Boss plan";

export interface WorldBossPlanProps {
  season: WorldBossSeason;
  mode: ModeView;
  deck: WorldBossDeck | null;
  /** The World Boss ranking, and the teams opened in it. */
  ranked?: Ranked | null;
  teams: Team[];
  onTeamsChange: Dispatch<SetStateAction<Team[]>>;
  inventory: Inventory;
  game: GameData;
  userGeasLevels: UserGeasLevels | null;
  userCodexLevel: number | null;
  heroes: ReadonlyMap<string, HeroView>;
  roster: Character[];
  pieceByUid: ReadonlyMap<string, GearPiece>;
  /** The inventory's stacks, its loose gems among them (`buildStaleness`). */
  loose?: LooseGems;
  blankFilters: () => SolverFilters;
  now: number;
  teamBuild: TeamBuildState | null;
  progress?: SolveCountsStore;
  reasons: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** Why nothing can be built now, null when it can. */
  blockedOf: (team: Team) => string | null;
  onBuild?: (ids: string | readonly string[], label?: string, played?: readonly PlanPart[]) => void;
  onCancel?: () => void;
  /** Look for the best four supporters; `proposal` is what it found. */
  onSuggest?: (boss: string, league: WorldBossLeague, filters: () => SolverFilters) => void;
  proposal?: SupporterProposal | null;
  onDismiss?: () => void;
  onOptimize: (teamId: string, heroUid: string) => void;
  onAddToWorklist?: (name: string, entries: WorklistEntry[]) => void;
}

export function WorldBossPlan(props: WorldBossPlanProps) {
  const { season, mode, deck, ranked = null, teams, onTeamsChange, inventory, game, userGeasLevels, userCodexLevel, heroes, roster, pieceByUid, loose, blankFilters, now, teamBuild, progress, reasons, blockedOf, onBuild, onCancel, onSuggest, proposal, onDismiss, onOptimize, onAddToWorklist } = props;
  const [picked, setPicked] = useState<string | null>(null);
  /** The place whose line is open. */
  const [open, setOpen] = useState<{ part: PlanPart; slot: number } | null>(null);
  const [confirm, setConfirm] = useState<"import" | "clear" | "use" | null>(null);
  /** The ranked player whose team is being read (its recos are fetched). */
  const [reading, setReading] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const dragged = useRef<string | null>(null);
  const boss = mode.bosses.find((b) => b.id === season.boss) ?? null;
  const league = season.leagues.find((l) => l.id === picked) ?? leagueOf(season, deck);
  const plan = useMemo(() => planOf(teams, season.boss), [teams, season.boss]);
  // Only the parts this league plays hold a hero back; the others keep theirs
  // for a harder league.
  const taken = useMemo(() => planHeroes(Object.fromEntries((league ? partsOf(league) : []).map((p) => [p, plan[p]]))), [plan, league]);
  const stars = useMemo(() => starsOwned(inventory.characters, game.characters), [inventory, game]);
  const supporters = plan.supporters;
  // Everyone's Combat Power, as they stand and with their build.
  const cps = useMemo(() => {
    const cpOf = (uid: string, gear: GearPiece[]) => composeSelected({
      inventory: { ...inventory, gear: gear.map((g) => ({ ...g, equippedBy: uid })) }, game, selected: inventory.characters.find((c) => c.uid === uid) ?? null,
      userGeasLevels, userCodexLevel, teamBuffs: [], targetChoice: null, team: null,
    })?.currentCp ?? null;
    const planned = new Set(Object.values(plan).flatMap((t) => t.members.flatMap((m) => (m.build ? buildPieces(m.build) : []))));
    return new Map(Object.values(plan).flatMap((t) => t.members).map((m) => {
      const worn = inventory.gear.filter((g) => g.equippedBy === m.heroUid);
      const wears = cpOf(m.heroUid, worn);
      const then = m.build ? m.build.cp ?? cpOf(m.heroUid, buildPieces(m.build).flatMap((u) => pieceByUid.get(u) ?? [])) : worn.some((g) => planned.has(g.uid)) ? cpOf(m.heroUid, worn.filter((g) => !planned.has(g.uid))) : wears;
      return [m.heroUid, { wears, then }] as const;
    }));
  }, [plan, inventory, game, userGeasLevels, userCodexLevel, pieceByUid]);

  if (!league) return null;
  const parts = partsOf(league);
  const live = now >= Date.parse(season.start) && now < Date.parse(season.end);
  const io = { newId, now };
  const edit = (id: string, update: (t: Team) => Team | null) => onTeamsChange((ts) => updateTeam(ts, id, update));
  const outsideOf = (team: Team): OutsideOf => (uid) => planOutside(teams, team, uid, pieceByUid, undefined, parts);
  const built = parts.flatMap((p) => plan[p] ?? []);
  const members = built.reduce((n, t) => n + t.members.length, 0);
  const pass = teamBuild && (teamBuild.suggestFor === season.boss || built.some((t) => t.id === teamBuild.teamId)) ? teamBuild : null;
  const blocked = built.find((t) => t.members.length > 0) ? blockedOf(built.find((t) => t.members.length > 0)!) : "Add a hero first";
  // The suggestion needs no hero in the plan, only a free solver.
  const suggestBlocked = blockedOf({ id: "", name: PLAN_LABEL, createdAt: 0, members: [{ heroUid: "", filters: blankFilters(), build: null }] });
  // The game holds the team of the season being fought only.
  const deckHere = deck?.season === season.season;
  const inRoster = deckHere ? deck.heroes.filter((u) => u && heroes.has(u)).length : 0;
  const doImport = () => { if (deck) onTeamsChange((ts) => importDeck(ts, season.boss, deck, { roster: new Set(heroes.keys()), worn: wornGear(inventory.gear), filters: blankFilters, ...io })); setConfirm(null); };
  // The answers don't say which boss: only what was read during this season counts.
  const inSeason = (at: number) => at >= Date.parse(season.start) && at < Date.parse(season.end);
  const leagueRanking = ranked?.rankings[league.id];
  const ranking = leagueRanking && inSeason(leagueRanking.at) ? leagueRanking : null;
  const rankedTeams = (ranked?.teams ?? []).filter((t) => t.league === league.id && inSeason(t.at));
  const canChoose = ranking != null || rankedTeams.length > 0;
  const takeRanked = (team: RankedTeam) => {
    if (reading) return;
    setReading(team.player);
    void rankedPicks(team, game, inventory.characters, parts, blankFilters)
      .then((picks) => { onTeamsChange((ts) => placeRanked(ts, season.boss, picks, io)); setOpen(null); setChoosing(false); })
      .finally(() => setReading(null));
  };
  /** What a ranked team replaces, the supporters it takes included. */
  const rankedWarning = (team: RankedTeam): string | null => {
    const joining = supporters?.members.length ? rankedHeroes(team, inventory.characters, parts).filter((h) => supporters.members.some((m) => m.heroUid === h.heroUid)).length : 0;
    if (!plan.team1 && !plan.team2 && joining === 0) return null;
    return `Replace Team 1 and Team 2, and their builds?${joining > 0 ? ` ${joining} of your supporters ${joining === 1 ? "joins them and loses its build" : "join them and lose their builds"}.` : ""}`;
  };
  const order = planOrder(Object.fromEntries(parts.map((p) => [p, plan[p]])));
  const turnOf = (uid: string) => order.findIndex((s) => s.member.heroUid === uid);
  const entries = built.flatMap((t) => teamWorklistFor(t, inventory, game, () => "", 0, outsideOf(t), loose).entries).sort((a, b) => turnOf(a.heroUid) - turnOf(b.heroUid));
  const lineup = order.filter((s) => s.part !== "supporters");
  const nameOf = (uid: string) => heroes.get(uid)?.name ?? "Unknown hero";

  const places = (part: PlanPart): Place[] => positionsOf(plan[part]).map((member, slot) => {
    const bonus = part === "supporters" ? league.supporters?.[slot] : undefined;
    const met = bonusMet(bonus, member ? heroes.get(member.heroUid) ?? null : null);
    const cp = member ? cps.get(member.heroUid) : undefined;
    const lost = member ? undefined : plan[part]?.missing?.find((x) => x.slot === slot)?.charId;
    return { slot, member, ...(lost != null ? { lost } : {}), bonus, met, wears: countedCp(cp?.wears ?? 0, bonus, met), then: countedCp(cp?.then ?? 0, bonus, met) };
  });
  const slots = places("supporters");
  const found: Place[] | null = proposal?.boss === season.boss && league.supporters ? positionsOf(proposal).map((member, slot) => {
    const bonus = league.supporters?.[slot];
    const met = bonusMet(bonus, member ? heroes.get(member.heroUid) ?? null : null);
    const cp = countedCp(member?.build?.cp ?? 0, bonus, met);
    return { slot, member, bonus, met, wears: cp, then: cp };
  }) : null;
  const placeFound = () => {
    if (found) onTeamsChange((ts) => placeSupporters(ts, season.boss, proposal!.members, io));
    onDismiss?.();
    setConfirm(null);
  };
  const kNow = kDamage(league, slots.map((s) => s.wears), stars.stars);
  const kThen = kDamage(league, slots.map((s) => s.then), stars.stars);

  /** Why a member needs a look: no build found, or a stale one. */
  const noteOf = (team: Team, m: TeamMember): string | null => {
    if (!m.build) return reasons[team.id]?.[m.heroUid] ? `No build: ${reasons[team.id]![m.heroUid]}` : null;
    return buildStaleness(team, m.heroUid, pieceByUid, outsideOf(team)(m.heroUid), loose)?.stale ? "Stale build, click to see why" : loosenedNote(m.build);
  };
  // The line under a portrait for the new Combat Power, only once there is one.
  const cellH = (faces: readonly Place[], bonus: boolean) => FACE + (bonus ? 23 : 16) + (faces.some((p) => p.then !== p.wears) ? 14 : 0);
  const cellOf = (part: PlanPart, place: Place) => {
    const team = plan[part];
    const m = place.member;
    const here = open?.part === part && open.slot === place.slot;
    return (
      <PlaceCell
        key={place.slot} place={place} heroes={heroes} open={here}
        solving={m != null && teamBuild?.heroUid === m.heroUid} note={team && m ? noteOf(team, m) : null}
        onOpen={() => setOpen(here ? null : { part, slot: place.slot })}
        onDropHero={(uid) => { if (team) edit(team.id, (t) => moveToPosition(t, uid, place.slot)); }}
      />
    );
  };
  const buildButton = (part: PlanPart) => {
    const team = plan[part];
    const why = team?.members.length ? blockedOf(team) : "Add a hero first";
    return (
      <span title={why ?? "Build these heroes only, on what the ones before leave"}>
        <GhostButton className={SMALL} onClick={() => { if (team) onBuild?.(team.id, undefined, parts); }} disabled={!onBuild || teamBuild != null || why != null || reading != null}>Build</GhostButton>
      </span>
    );
  };
  const fighters = parts.filter((p) => p !== "supporters").map((part) => ({ part, at: places(part) }));
  const fightersH = cellH(fighters.flatMap((f) => f.at), false);
  /** A team as on the game's team screen. */
  const teamCard = ({ part, at }: { part: PlanPart; at: Place[] }) => {
    const now = total(at, "wears"), then = total(at, "then");
    return (
      <div key={part} aria-label={TITLE[part]} className={card}>
        <div className="flex items-center gap-2">
          <h4 className="font-display text-[13px] font-semibold text-white">{TITLE[part]}</h4>
          <span className="font-mono text-[11.5px] tabular-nums text-zinc-300">{now > 0 ? `${num(now)} CP` : "CP —"}<Then now={now} then={then} /></span>
          <span className="ml-auto pl-1">{buildButton(part)}</span>
        </div>
        <div className="flex justify-center"><Positions w={CELL_W} h={fightersH} cell={(i) => cellOf(part, at[i]!)} /></div>
      </div>
    );
  };
  /** The line of the place clicked: the member's own, or the picker. */
  const detail = (part: PlanPart, slot: number) => {
    const team = plan[part];
    const m = positionsOf(team)[slot];
    const close = <button type="button" onClick={() => setOpen(null)} aria-label="Close" className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-zinc-400 hover:bg-white/6 hover:text-zinc-200">✕</button>;
    const where = `${TITLE[part]}, ${placeName(part, slot)}`;
    if (!team || !m) {
      return (
        <div aria-label="Position" className="flex w-0 min-w-full flex-wrap items-center gap-3 rounded-lg border border-cyan-400/30 bg-black/20 px-2.5 py-2">
          <span className="text-[12px] text-zinc-300">{`${where}: pick a hero`}</span>
          <div className="w-56">
            <HeroPicker mode="single" heroes={roster} game={game} value={null} onChange={(uid) => { if (uid) onTeamsChange((ts) => addToPlan(ts, season.boss, part, uid, blankFilters(), io, slot, parts)); }} disabledUids={taken} disabledTitle="Already in the plan" />
          </div>
          <span className="ml-auto">{close}</span>
        </div>
      );
    }
    return (
      <div aria-label="Position" className="flex w-0 min-w-full flex-col gap-1.5 rounded-lg border border-cyan-400/30 bg-black/10 p-1.5">
        <div className="flex items-center gap-2 pl-1 text-[11.5px] text-zinc-400">{placePicker(part, slot, team, m)}<span className="ml-auto">{close}</span></div>
        {row({ part, member: m })}
      </div>
    );
  };
  const placePicker = (part: PlanPart, slot: number, team: Team, m: TeamMember) => (
    <label className="inline-flex items-center gap-1.5">
      {TITLE[part]}
      <select
        value={slot} aria-label="Position in the team" title="Trades places with the hero there. You can also drag a portrait onto another."
        onChange={(e) => { const to = Number(e.target.value); edit(team.id, (t) => moveToPosition(t, m.heroUid, to)); setOpen({ part, slot: to }); }}
        className="h-6 rounded-md border border-white/8 bg-bg-elev-2 px-1 text-[11.5px] text-white"
      >{POSITION_NAMES.map((n, i) => <option key={n} value={i}>{placeName(part, i)}</option>)}</select>
    </label>
  );
  /** A hero's row, an ordinary team's; `index`: their turn among the fighters. */
  const row = ({ part, member: m }: PlanStep, index = 0) => {
    const team = plan[part]!;
    const support = part === "supporters";
    const wears = cps.get(m.heroUid)?.wears;
    return (
      <MemberRow
        member={m} index={index} count={lineup.length} hero={heroes.get(m.heroUid) ?? null}
        staleness={buildStaleness(team, m.heroUid, pieceByUid, outsideOf(team)(m.heroUid), loose)}
        nameOf={nameOf} positionOf={(uid) => lineup.findIndex((s) => s.member.heroUid === uid) + 1} game={game} pieceByUid={pieceByUid}
        {...(support ? { lead: <span /> } : fighters.length > 1 ? { tag: <span className="shrink-0 rounded-full border border-white/12 bg-white/5 px-1.5 text-[10.5px] text-zinc-300">{TITLE[part]}</span> } : {})}
        idle={wears == null ? "No build yet" : `No build yet, wears ${num(wears)} CP`}
        solving={teamBuild?.heroUid === m.heroUid} noBuildReason={reasons[team.id]?.[m.heroUid] ?? null}
        dragOver={!support && dragOver === index}
        onDragStart={() => { dragged.current = m.heroUid; }} onDragOver={() => setDragOver(index)} onDragLeave={() => setDragOver((d) => (d === index ? null : d))}
        onDrop={() => { const uid = dragged.current; dragged.current = null; setDragOver(null); if (uid && !support) reorder(uid, index); }}
        onMove={(to) => reorder(m.heroUid, to)}
        onSetTeamCrit={(v) => edit(team.id, (t) => setMemberTeamCritRate(t, m.heroUid, v))}
        onSetRule={(rule) => edit(team.id, (t) => setMemberRule(t, m.heroUid, rule))}
        onOptimize={() => onOptimize(team.id, m.heroUid)}
        onRemove={() => { edit(team.id, (t) => removeMember(t, m.heroUid)); setOpen(null); }}
      />
    );
  };
  const reorder = (uid: string, to: number) => onTeamsChange((ts) => moveInOrder(ts, season.boss, uid, to, parts));
  /** The two teams' heroes in the order they are built. */
  const orderList = lineup.length > 0 && (
    <section aria-label="Build order" className="flex flex-col gap-1.5 rounded-xl border border-white/7 bg-bg-elev-2 px-2.5 py-2">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h4 className="font-display text-[13px] font-semibold text-white">Build order</h4>
        <span className="text-[11.5px] text-zinc-400">{`The first one picks among all your gear, each next one in what is left.${league.supporters ? " The supporters come last." : ""} Positions and turn order in the fight don't change.`}</span>
      </div>
      {lineup.map((s, i) => {
        const team = plan[s.part]!, slot = positionsOf(team).indexOf(s.member);
        const here = open?.part === s.part && open.slot === slot;
        return (
          <div key={s.member.heroUid} ref={here ? showRow : null} className={cx("flex flex-col gap-1 rounded-lg", here && "bg-cyan-500/5 p-1 ring-1 ring-cyan-300/60")}>
            {row(s, i)}
            {here && <div className="flex flex-wrap items-center gap-x-3 pl-1 text-[11.5px] text-zinc-400">
              {placePicker(s.part, slot, team, s.member)}
              {s.member.ranked && <RankedLine member={s.member} stars={roster.find((c) => c.uid === s.member.heroUid)?.stars ?? null} />}
            </div>}
          </div>
        );
      })}
    </section>
  );
  const openIsRow = open != null && open.part !== "supporters" && positionsOf(plan[open.part])[open.slot] != null;

  return (
    <div className="flex flex-col gap-2">
    <section aria-label={PLAN_LABEL} className="flex w-fit max-w-full flex-col gap-2 rounded-xl border border-white/8 bg-black/15 p-2.5">
      <header className={cx(FOLLOW, "flex flex-wrap items-center gap-x-3 gap-y-1.5")}>
        <PlaceArt path={boss?.image ?? null} name={boss?.name ?? PLAN_LABEL} size={32} />
        <div className="flex flex-col">
          <h3 className="font-display text-[14px] font-semibold text-white">{PLAN_LABEL}</h3>
          <span className="text-[11.5px] text-zinc-400">
            {`${boss?.name ?? "Unknown boss"} · ${live ? `until ${day(season.end)}` : now < Date.parse(season.start) ? `from ${day(season.start)} to ${day(season.end)}` : `ended ${day(season.end)}`}`}
          </span>
        </div>
        <select value={league.id} onChange={(e) => setPicked(e.target.value)} aria-label="League" className="h-7 rounded-md border border-white/8 bg-bg-elev-2 px-1.5 text-[11.5px] text-white">
          {season.leagues.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {confirm === "import" || confirm === "clear" ? (
            <span className="flex items-center gap-2 text-[11.5px] text-amber-100">
              {confirm === "import" ? "Replace the plan and its builds?" : "Empty the plan?"}
              <GhostButton onClick={confirm === "import" ? doImport : () => { onTeamsChange((ts) => clearPlan(ts, season.boss)); setConfirm(null); }}>Yes</GhostButton>
              <GhostButton onClick={() => setConfirm(null)}>No</GhostButton>
            </span>
          ) : (
            <>
              <span title={inRoster > 0 ? "The World Boss team set in the game, what its heroes wear now as their builds, Chaos pieces included. Nothing changes in the game." : deck && !deckHere ? "The team set in the game is for another season's boss" : "Open the World Boss screen in the game once, with the capture plugin up to date (Settings › Setup)"}>
                <GhostButton onClick={() => (planHeroes(plan).size > 0 ? setConfirm("import") : doImport())} disabled={inRoster === 0 || pass != null}>Import</GhostButton>
              </span>
              <span title={canChoose ? "Take the two teams of a player of the ranking, each hero set up like theirs: sets, effects, main stats, stat priorities, speed and turn order. Build all then looks in your own gear." : "Open this league's World Boss ranking in the game once, with the capture plugin up to date (Settings › Setup)"}>
                <GhostButton onClick={() => setChoosing(!choosing)} disabled={!canChoose || pass != null || reading != null}>{reading ? "Reading…" : "Ranked team"}</GhostButton>
              </span>
              <GhostButton onClick={() => setConfirm("clear")} disabled={Object.keys(plan).length === 0 || pass != null}>Clear</GhostButton>
              <span title="Queue every build of the plan that isn't stale">
                <GhostButton onClick={() => onAddToWorklist?.(PLAN_LABEL, stamped(entries))} disabled={!onAddToWorklist || entries.length === 0 || pass != null}>{`+ Worklist${entries.length > 0 ? ` (${entries.length})` : ""}`}</GhostButton>
              </span>
            </>
          )}
          {pass ? (
            <GhostButton onClick={onCancel} disabled={pass.stopping}>{pass.stopping ? "Stopping…" : "Cancel"}</GhostButton>
          ) : (
            <span title={blocked ?? `Build every hero of the plan in the build order below, each one on what those before leave${league.supporters ? ", then the supporters by Combat Power" : ""}. Any piece can be taken, whoever outside the plan wears it.`}>
              <CyanButton size="sm" onClick={() => onBuild?.(built.map((t) => t.id), PLAN_LABEL, parts)} disabled={!onBuild || blocked != null || reading != null}>Build all</CyanButton>
            </span>
          )}
        </div>
      </header>
      {pass && <div className={FOLLOW}><Progress pass={pass} name={pass.heroUid ? nameOf(pass.heroUid) : null} store={progress} /></div>}
      {choosing && canChoose && pass == null && (
        <RankedPanel
          ranking={ranking} teams={rankedTeams} roster={inventory.characters} parts={parts}
          nameOf={(id) => game.characters[String(id)]?.name ?? "Unknown hero"} game={game}
          hardest={season.leagues.every((l) => l.level <= league.level)}
          reading={reading} busy={reading != null} warningOf={rankedWarning} onUse={takeRanked} onClose={() => setChoosing(false)}
        />
      )}
      {members === 0 && <p className={cx(FOLLOW, "text-[11.5px] text-zinc-400")}>Import the team set in the game, or click a place to add a hero. A hero and a piece serve once over the whole plan.</p>}

      <div className="flex flex-wrap items-start gap-2">
        {fighters.map(teamCard)}
        <div className="flex max-w-full flex-col gap-2">
          <section aria-label="Supporters" className={card}>
            {league.supporters && (
              <div className="flex items-center gap-1.5">
                <h4 className="mr-auto font-display text-[13px] font-semibold text-white" title="They don't fight: their Combat Power sets the damage K deals each time the boss breaks.">{TITLE.supporters}</h4>
                <span title={suggestBlocked ?? "Look for the four heroes whose Combat Power gives K the most damage, on what the two teams leave (their builds, or what they wear without one). Every 3★ hero outside Team 1 and Team 2 gets a build, and the most promising 1★ and 2★ ones: it can take a few minutes. You decide: nothing is placed before « Use these »."}>
                  <GhostButton className={SMALL} onClick={() => onSuggest?.(season.boss, league, blankFilters)} disabled={!onSuggest || teamBuild != null || suggestBlocked != null || reading != null}>Suggest supporters</GhostButton>
                </span>
                {buildButton("supporters")}
              </div>
            )}
            <KDamage league={league} now={{ cp: total(slots, "wears"), k: kNow }} then={{ cp: total(slots, "then"), k: kThen }} stars={stars} />
            {league.supporters && <Row h={cellH(slots, true)}>{slots.map((p) => cellOf("supporters", p))}</Row>}
          </section>
          {found && (
            <div aria-label="Suggested supporters" className={cx(FOLLOW, "flex flex-col gap-1.5 rounded-xl border border-cyan-400/30 bg-cyan-500/5 px-2.5 py-2")}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-[12px] font-semibold text-cyan-100">Suggested</span>
                <span className="font-mono text-[12px] tabular-nums text-white" title={`With new builds. Your four: ${num(kNow)} now, ${num(kThen)} with their builds.`}>{`K ${num(kDamage(league, found.map((x) => x.then), stars.stars))}`}</span>
                <span className="ml-auto flex gap-1.5">
                  {confirm === "use" ? (
                    <span className="flex items-center gap-1.5 text-[11.5px] text-amber-100">
                      Replace your supporters and their builds?
                      <GhostButton className={SMALL} onClick={placeFound}>Yes</GhostButton>
                      <GhostButton className={SMALL} onClick={() => setConfirm(null)}>No</GhostButton>
                    </span>
                  ) : (
                    <>
                      <CyanButton size="sm" onClick={() => (supporters?.members.length ? setConfirm("use") : placeFound())}>Use these</CyanButton>
                      <GhostButton onClick={onDismiss}>Dismiss</GhostButton>
                    </>
                  )}
                </span>
              </div>
              <Row h={cellH(found, true)}>{found.map((p) => <PlaceCell key={p.slot} place={p} heroes={heroes} />)}</Row>
            </div>
          )}
        </div>
      </div>
      {open && !openIsRow && parts.includes(open.part) && detail(open.part, open.slot)}
    </section>
    {orderList}
    </div>
  );
}

/** The row of the portrait clicked, brought into view. */
const showRow = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
/** As wide as the row of cards, whatever it holds: never what widens the plan. */
const FOLLOW = "w-0 min-w-full";
const SMALL = "h-6! px-2!";
const card = "flex max-w-full flex-col gap-1.5 rounded-xl border border-white/7 bg-bg-elev-2 px-2.5 py-2";
const CELL_W = 84, FACE = 64;

/** The supporters stand in a line, unlike a team. */
const Row = ({ h, children }: { h: number; children: ReactNode }) => (
  <div className="flex flex-wrap justify-center gap-x-1 gap-y-1.5 pt-1">
    {Children.map(children, (c) => <div style={{ width: CELL_W, height: h }}>{c}</div>)}
  </div>
);
const placeName = (part: PlanPart, slot: number) => (part === "supporters" ? `place ${slot + 1}` : POSITION_NAMES[slot]!);

/** « → 1,585,053 », what the plan's builds bring, when it changes. */
const Then = ({ now, then }: { now: number; then: number }) => (now === then ? null
  : <span className={cx("ml-1.5", then > now ? "text-emerald-300" : "text-rose-200")} title="With the builds of the plan">{`→ ${num(then)}`}</span>);

/** A position: who stands there, its bonus, and the Combat Power it counts for,
 *  worn and with the plan's builds. */
interface Place {
  slot: number;
  member: TeamMember | null;
  /** The hero the ranked player has there, not owned here. */
  lost?: number;
  bonus: NonNullable<WorldBossLeague["supporters"]>[number] | undefined;
  met: boolean | null;
  wears: number;
  then: number;
}
const total = (places: readonly Place[], of: "wears" | "then") => places.reduce((n, p) => n + p[of], 0);

/** One position, as on the game's team screen. `note` marks a hero to look at. */
function PlaceCell({ place, heroes, open, solving, note, onOpen, onDropHero }: {
  place: Place;
  heroes: ReadonlyMap<string, HeroView>;
  open?: boolean;
  solving?: boolean;
  note?: string | null;
  onOpen?: () => void;
  /** Heroes trade places by drag and drop. */
  onDropHero?: (heroUid: string) => void;
}) {
  const { slot, member, lost, bonus, met, wears, then } = place;
  const hero = member ? heroes.get(member.heroUid) : null;
  const where = placeName(bonus ? "supporters" : "team1", slot);
  const face = hero
    ? <CharacterPortrait charId={hero.displayCharId} name={hero.name} cls={hero.cls} element={hero.element} size={FACE} />
    : lost != null ? <span className="block opacity-40 grayscale"><CharacterPortrait charId={lost} name="Not owned" size={FACE} /></span>
    : <span style={{ width: FACE, height: FACE }} className={cx("grid place-items-center rounded-lg border border-dashed text-[20px] text-zinc-500", member ? "border-amber-400/40" : "border-white/15 group-hover:border-cyan-400/50 group-hover:text-cyan-200")}>{member ? "?" : "+"}</span>;
  const title = [`${member ? hero?.name ?? "Not in the roster" : lost != null ? "Empty, the ranked player's hero isn't in your roster" : "Empty"} (${where})`, note, met ? "Combat Power shown with the bonus" : null].filter(Boolean).join(" — ");
  const body = (
    <>
      <span className={cx("relative rounded-lg", open && "ring-2 ring-cyan-300", !open && solving && "animate-pulse ring-2 ring-cyan-400/60", !open && !solving && note && "ring-2 ring-amber-400/70")}>
        {face}
        {note && <span className="absolute -left-1.5 -top-1.5 z-20 grid h-4 w-4 place-items-center rounded-full bg-amber-400 text-[11px] font-bold leading-none text-black">!</span>}
        {bonus?.rate ? <BonusBadge bonus={bonus} met={met} /> : null}
      </span>
      <span className={cx("font-mono text-[11.5px] leading-tight tabular-nums", bonus ? "mt-2" : "mt-0.5", met ? "text-emerald-200" : "text-white")}>{member ? (wears > 0 ? num(wears) : "CP —") : lost != null ? <span className="font-sans text-zinc-400">not owned</span> : ""}</span>
      {member && then !== wears && <span className={cx("font-mono text-[11px] leading-tight tabular-nums", then > wears ? "text-emerald-300" : "text-rose-200")} title="With the builds of the plan">{`→ ${num(then)}`}</span>}
    </>
  );
  const box = "group flex h-full w-full flex-col items-center";
  if (!onOpen) return <div className={box} title={title}>{body}</div>;
  return (
    <button
      type="button" className={box} title={title} aria-label={title} aria-expanded={open} onClick={onOpen}
      draggable={!!member}
      onDragStart={(e) => { if (member) e.dataTransfer.setData("text/plain", member.heroUid); }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); onDropHero?.(e.dataTransfer.getData("text/plain")); }}
    >{body}</button>
  );
}

/** A supporter position's bonus: its class or element, lit once the hero fits. */
function BonusBadge({ bonus, met }: { bonus: NonNullable<Place["bonus"]>; met: boolean | null }) {
  const what = bonus.class ? CLASS_NAME[bonus.class] ?? bonus.class : elementName(bonus.element ?? "");
  const rate = `+${(bonus.rate ?? 0) / 10}%`;
  return (
    <span
      title={met ? `${what}: the hero here gets ${rate} Combat Power` : `A ${what} here gets ${rate} Combat Power`}
      className={cx("absolute -bottom-2 left-1/2 z-20 inline-flex w-max -translate-x-1/2 items-center gap-0.5 whitespace-nowrap rounded-full border px-1.5 py-px text-[10.5px] font-semibold leading-tight", met ? "border-emerald-300/70 bg-emerald-700 text-white" : "border-white/20 bg-zinc-800 text-zinc-300")}
    >
      <img src={bonus.class ? `/img/ui/class/IG_Turn_Class_${what}.webp` : `/img/ui/elem/IG_Turn_Element_${what}.webp`} alt={what} className={cx("h-3.5 w-3.5 object-contain", !met && "opacity-70")} />
      {`${met ? "✓ " : ""}${rate}`}
    </span>
  );
}

/** The ranked player's hero next to the build found: their stats, and what the
 *  user's gear made it give up. */
function RankedLine({ member, stars }: { member: TeamMember; stars: number | null }) {
  const goal = member.ranked!, got = member.build?.ranked;
  const wants = member.filters.statFilters;
  const cells = ([["spd", "SPD", ""], ["critRate", "CHC", "%"], ["eff", "EFF", ""]] as const).filter(([k]) => k === "spd" || wants[k]);
  const note = loosenedNote(member.build);
  return (
    <p className="flex flex-wrap items-center gap-x-3 px-1 text-[11.5px] text-zinc-400">
      <span>Ranked player</span>
      {cells.map(([k, label, unit]) => {
        const want = Math.floor(goal[k]), have = got && Math.floor(got[k]);
        return <span key={k}>{label} <span className="font-mono tabular-nums text-zinc-200">{want}{unit}</span>{have != null && <span className={cx("font-mono tabular-nums", have >= want ? "text-emerald-300" : "text-amber-200")}>{` → ${have}${unit}`}</span>}</span>;
      })}
      {stars != null && stars < goal.stars && <span className="text-amber-200">Your hero has fewer stars</span>}
      {note && <span className="text-amber-200">{note}</span>}
    </p>
  );
}

/** The entries as queued now, each with its own id. */
function stamped(entries: WorklistEntry[]): WorklistEntry[] {
  const createdAt = Date.now();
  return entries.map((e) => ({ ...e, id: newId(), createdAt }));
}

/** K and what they deal each time the boss breaks. */
function KDamage({ league, now, then, stars }: { league: WorldBossLeague; now: { cp: number; k: number }; then: { cp: number; k: number }; stars: { stars: number; max: number } }) {
  return (
    <div aria-label="K's damage" className="flex items-center gap-2.5 rounded-lg border border-white/7 bg-black/20 px-2 py-1.5">
      <CharacterPortrait charId={K_CHAR_ID} name="K" size={52} />
      <div className="flex flex-col">
        <span className="text-[11px] leading-tight text-zinc-400">{league.supporters ? "K's damage per Break" : "K's damage per Break, the same whoever fights"}</span>
        <span className="font-mono text-[18px] font-semibold leading-tight tabular-nums text-white">{num(now.k)}<Then now={now.k} then={then.k} /></span>
        {league.supporters && (
          <span className="font-mono text-[11.5px] leading-tight tabular-nums text-zinc-300" title={`The supporters' Combat Power, bonuses included. Raised by your stars, ${stars.stars}/${stars.max}: +${Math.round(stars.stars * league.starRate) / 100}%. Every base 3★ hero you own counts, placed or not.`}>
            {now.cp > 0 ? `${num(now.cp)} CP` : "CP —"}<Then now={now.cp} then={then.cp} />
          </span>
        )}
      </div>
    </div>
  );
}
/** K, the hero: the game shows the same face on the Break. */
const K_CHAR_ID = "2000001";

const STEP = { heroes: "Hero", again: "Best heroes, second search", fours: "Sharing the pieces, four", orders: "Best four, build order" };

/** Where the pass is: the hero, the count, and the search moving. */
function Progress({ pass, name, store }: { pass: TeamBuildState; name: string | null; store: SolveCountsStore | undefined }) {
  const counts = useSyncExternalStore(store?.subscribe ?? NO_STORE.subscribe, store?.get ?? NO_STORE.get, store?.get ?? NO_STORE.get);
  return (
    <div role="status" className="flex flex-col gap-1">
      <span className="text-[11.5px] text-cyan-100">
        {name ? `${STEP[pass.step ?? "heroes"]} ${Math.min(pass.done + 1, pass.total)} of ${pass.total}${pass.step === "fours" ? " at most" : ""}: ${name}` : "Starting…"}
        {counts.permutations > 0 && <span className="font-mono tabular-nums text-zinc-400">{` · ${num(counts.permutations)} combinations tried`}</span>}
        {counts.retry && <span className="text-amber-200">{` · ${RETRY_TEXT}`}</span>}
      </span>
      <div className="h-1 overflow-hidden rounded bg-white/8"><div className="h-full bg-cyan-400/80 transition-[width]" style={{ width: `${(100 * pass.done) / Math.max(1, pass.total)}%` }} /></div>
    </div>
  );
}
const ZERO = { permutations: 0, searched: 0 };
const NO_STORE: Pick<SolveCountsStore, "get" | "subscribe"> = { get: () => ZERO, subscribe: () => () => {} };
