/**
 * Teams › World Boss — the plan of a season (sevih, 23/12): the two teams that
 * take turns, then the four supporters, whose Combat Power sets K's damage on
 * the boss's Break. Rules in `lib/teams/worldBossPlan.ts`; the two teams are the
 * tab's own cards. « Build all » goes through the twelve in order.
 */
import { useMemo, useState, useSyncExternalStore, type Dispatch, type ReactNode, type SetStateAction } from "react";
import type { Character, GameData, GearPiece, Inventory, UserGeasLevels, WorldBossDeck, WorldBossLeague, WorldBossSeason } from "@gear-solver/core";
import { cx } from "../../design/cx.js";
import { CyanButton, GhostButton } from "../../design/Shell.js";
import { HeroPicker } from "../../design/HeroPicker.js";
import { num } from "../../lib/format.js";
import type { SolverFilters } from "../../lib/solver/builderFilters.js";
import type { WorklistEntry } from "../../lib/storage/worklist.js";
import { buildPieces, buildStaleness, moveMember, removeMember, setMemberRule, setMemberTeamCritRate, TEAM_MAX_MEMBERS, updateTeam, type PlanPart, type Team, type TeamMember } from "../../lib/teams/teams.js";
import type { ModeView } from "../../lib/teams/teamModes.js";
import {
  addToPlan, placeSupporters, bonusMet, clearPlan, countedCp, importDeck, kDamage, leagueOf, moveSupporter, PART_NAME, partsOf, planHeroes, planOf, planOutside, starsOwned, supporterAt,
} from "../../lib/teams/worldBossPlan.js";
import { teamWorklistFor } from "../../lib/teams/teamWorklist.js";
import { composeSelected } from "../builder/composition.js";
import type { SolveCountsStore } from "../builder/solveCounts.js";
import { MemberRow, newId, TeamCard, type HeroView, type OutsideOf, type PlanCard } from "./TeamCard.js";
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
  teams: Team[];
  onTeamsChange: Dispatch<SetStateAction<Team[]>>;
  inventory: Inventory;
  game: GameData;
  userGeasLevels: UserGeasLevels | null;
  userCodexLevel: number | null;
  heroes: ReadonlyMap<string, HeroView>;
  roster: Character[];
  pieceByUid: ReadonlyMap<string, GearPiece>;
  blankFilters: () => SolverFilters;
  now: number;
  teamBuild: TeamBuildState | null;
  progress?: SolveCountsStore;
  reasons: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** Why nothing can be built now, null when it can. */
  blockedOf: (team: Team) => string | null;
  onBuild?: (ids: string | readonly string[], label?: string) => void;
  onCancel?: () => void;
  /** Look for the best four supporters; `proposal` is what it found. */
  onSuggest?: (boss: string, league: WorldBossLeague, filters: () => SolverFilters) => void;
  proposal?: SupporterProposal | null;
  onDismiss?: () => void;
  onOptimize: (teamId: string, heroUid: string) => void;
  onAddToWorklist?: (name: string, entries: WorklistEntry[]) => void;
}

export function WorldBossPlan(props: WorldBossPlanProps) {
  const { season, mode, deck, teams, onTeamsChange, inventory, game, userGeasLevels, userCodexLevel, heroes, roster, pieceByUid, blankFilters, now, teamBuild, progress, reasons, blockedOf, onBuild, onCancel, onSuggest, proposal, onDismiss, onOptimize, onAddToWorklist } = props;
  const [picked, setPicked] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"import" | "clear" | "use" | null>(null);
  const boss = mode.bosses.find((b) => b.id === season.boss) ?? null;
  const league = season.leagues.find((l) => l.id === picked) ?? leagueOf(season, deck);
  const plan = useMemo(() => planOf(teams, season.boss), [teams, season.boss]);
  // Only the parts this league plays hold a hero back; the others keep theirs
  // for a harder league.
  const taken = useMemo(() => planHeroes(Object.fromEntries((league ? partsOf(league) : []).map((p) => [p, plan[p]]))), [plan, league]);
  const stars = useMemo(() => starsOwned(inventory.characters, game.characters), [inventory, game]);
  const supporters = plan.supporters;
  // Each supporter's Combat Power, as they stand and with their build.
  const cps = useMemo(() => {
    const cpOf = (uid: string, gear: GearPiece[]) => composeSelected({
      inventory: { ...inventory, gear: gear.map((g) => ({ ...g, equippedBy: uid })) }, game, selected: inventory.characters.find((c) => c.uid === uid) ?? null,
      userGeasLevels, userCodexLevel, teamBuffs: [], targetChoice: null, team: null,
    })?.currentCp ?? null;
    const planned = new Set(Object.values(plan).flatMap((t) => t.members.flatMap((m) => (m.build ? buildPieces(m.build) : []))));
    return new Map((supporters?.members ?? []).map((m) => {
      const worn = inventory.gear.filter((g) => g.equippedBy === m.heroUid);
      const wears = cpOf(m.heroUid, worn);
      const then = m.build ? m.build.cp ?? cpOf(m.heroUid, buildPieces(m.build).flatMap((u) => pieceByUid.get(u) ?? [])) : worn.some((g) => planned.has(g.uid)) ? cpOf(m.heroUid, worn.filter((g) => !planned.has(g.uid))) : wears;
      return [m.heroUid, { wears, then }] as const;
    }));
  }, [supporters, plan, inventory, game, userGeasLevels, userCodexLevel, pieceByUid]);

  if (!league) return null;
  const parts = partsOf(league);
  const live = now >= Date.parse(season.start) && now < Date.parse(season.end);
  const io = { newId, now };
  const edit = (id: string, update: (t: Team) => Team | null) => onTeamsChange((ts) => updateTeam(ts, id, update));
  const outsideOf = (team: Team): OutsideOf => (uid) => planOutside(teams, team, uid, pieceByUid);
  const built = parts.flatMap((p) => plan[p] ?? []);
  const members = built.reduce((n, t) => n + t.members.length, 0);
  const pass = teamBuild && (teamBuild.suggestFor === season.boss || built.some((t) => t.id === teamBuild.teamId)) ? teamBuild : null;
  const blocked = built.find((t) => t.members.length > 0) ? blockedOf(built.find((t) => t.members.length > 0)!) : "Add a hero first";
  // The suggestion needs no hero in the plan, only a free solver.
  const suggestBlocked = blockedOf({ id: "", name: PLAN_LABEL, createdAt: 0, members: [{ heroUid: "", filters: blankFilters(), build: null }] });
  // The game holds the team of the season being fought only.
  const deckHere = deck?.season === season.season;
  const inRoster = deckHere ? deck.heroes.filter((u) => u && heroes.has(u)).length : 0;
  const doImport = () => { if (deck) onTeamsChange((ts) => importDeck(ts, season.boss, deck, { roster: new Set(heroes.keys()), filters: blankFilters, ...io })); setConfirm(null); };
  const entries = built.flatMap((t) => teamWorklistFor(t, inventory, game, () => "", 0, outsideOf(t)).entries);
  const nameOf = (uid: string) => heroes.get(uid)?.name ?? "Unknown hero";

  const slots = Array.from({ length: TEAM_MAX_MEMBERS }, (_, slot) => {
    const member = supporterAt(supporters, slot);
    const bonus = league.supporters?.[slot];
    const met = bonusMet(bonus, member ? heroes.get(member.heroUid) ?? null : null);
    const cp = member ? cps.get(member.heroUid) : undefined;
    return { slot, member, bonus, met, wears: countedCp(cp?.wears ?? 0, bonus, met), then: countedCp(cp?.then ?? 0, bonus, met), cp };
  });
  const found = proposal?.boss === season.boss && league.supporters ? proposal.members.map((m) => {
    const bonus = league.supporters?.[m.slot ?? 0];
    const met = bonusMet(bonus, heroes.get(m.heroUid) ?? null);
    return { member: m, bonus, met, cp: m.build?.cp ?? 0, counted: countedCp(m.build?.cp ?? 0, bonus, met) };
  }) : null;
  const placeFound = () => {
    if (found) onTeamsChange((ts) => placeSupporters(ts, season.boss, found.map((x) => x.member), io));
    onDismiss?.();
    setConfirm(null);
  };
  const kNow = kDamage(league, slots.map((s) => s.wears), stars.stars);
  const kThen = kDamage(league, slots.map((s) => s.then), stars.stars);

  return (
    <section aria-label={PLAN_LABEL} className="flex flex-col gap-2.5 rounded-xl border border-white/8 bg-black/15 p-3">
      <header className="flex flex-wrap items-center gap-3">
        <PlaceArt path={boss?.image ?? null} name={boss?.name ?? PLAN_LABEL} size={40} />
        <div className="flex flex-col">
          <h3 className="font-display text-[14px] font-semibold text-white">{PLAN_LABEL}</h3>
          <span className="text-[11.5px] text-zinc-400">
            {`${boss?.name ?? "Unknown boss"} · ${live ? `fights until ${day(season.end)}` : now < Date.parse(season.start) ? `from ${day(season.start)} to ${day(season.end)}` : `ended ${day(season.end)}`}`}
          </span>
        </div>
        <select value={league.id} onChange={(e) => setPicked(e.target.value)} aria-label="League" className="h-7 rounded-md border border-white/8 bg-bg-elev-2 px-1.5 text-[11.5px] text-white">
          {season.leagues.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {confirm === "import" || confirm === "clear" ? (
            <span className="flex items-center gap-2 text-[11.5px] text-amber-100">
              {confirm === "import" ? "Replace the plan and its builds with the game's team?" : "Empty the plan?"}
              <GhostButton onClick={confirm === "import" ? doImport : () => { onTeamsChange((ts) => clearPlan(ts, season.boss)); setConfirm(null); }}>Yes</GhostButton>
              <GhostButton onClick={() => setConfirm(null)}>No</GhostButton>
            </span>
          ) : (
            <>
              <span title={inRoster > 0 ? "The World Boss team set in the game, with what its heroes wear now. Nothing changes in the game." : deck && !deckHere ? "The team set in the game is for another season's boss" : "Open the World Boss screen in the game once, with the capture plugin up to date (Settings › Setup)"}>
                <GhostButton onClick={() => (planHeroes(plan).size > 0 ? setConfirm("import") : doImport())} disabled={inRoster === 0 || pass != null}>Import from the game</GhostButton>
              </span>
              <GhostButton onClick={() => setConfirm("clear")} disabled={planHeroes(plan).size === 0 || pass != null}>Clear</GhostButton>
              <span title="Queue every build of the plan that isn't stale">
                <GhostButton onClick={() => onAddToWorklist?.(PLAN_LABEL, stamped(entries))} disabled={!onAddToWorklist || entries.length === 0 || pass != null}>{`+ Worklist${entries.length > 0 ? ` (${entries.length})` : ""}`}</GhostButton>
              </span>
            </>
          )}
          {pass ? (
            <GhostButton onClick={onCancel} disabled={pass.stopping}>{pass.stopping ? "Stopping…" : "Cancel"}</GhostButton>
          ) : (
            <span title={blocked ?? `Build every hero of the plan in order: ${league.supporters ? "the teams, then the supporters by Combat Power, on what the teams leave" : "each one on what those before leave"}. Any piece can be taken, whoever outside the plan wears it.`}>
              <CyanButton size="sm" onClick={() => onBuild?.(built.map((t) => t.id), PLAN_LABEL)} disabled={!onBuild || blocked != null}>Build all</CyanButton>
            </span>
          )}
        </div>
      </header>
      {pass && <Progress pass={pass} name={pass.heroUid ? nameOf(pass.heroUid) : null} store={progress} />}
      {members === 0 && <p className="text-[11.5px] text-zinc-400">Import the team set in the game, or add the heroes below. A hero and a piece serve once over the whole plan.</p>}

      {parts.filter((p) => p !== "supporters").map((part) => {
        const team = plan[part] ?? { id: `new:${part}`, name: PART_NAME[part], members: [], createdAt: 0, plan: part };
        const card: PlanCard = { title: TITLE[part], taken, outsideOf: outsideOf(team) };
        return (
          <TeamCard
            key={part}
            team={team} plan={card} game={game} inventory={inventory} heroes={heroes} roster={roster} pieceByUid={pieceByUid}
            building={teamBuild?.teamId === team.id ? teamBuild : null}
            buildBlocked={blockedOf(team)}
            noBuildReasons={reasons[team.id] ?? {}}
            onAddMember={(uid) => onTeamsChange((ts) => addToPlan(ts, season.boss, part, uid, blankFilters(), io, undefined, parts))}
            onRemoveMember={(uid) => edit(team.id, (t) => removeMember(t, uid))}
            onMoveMember={(uid, to) => edit(team.id, (t) => moveMember(t, uid, to))}
            onSetTeamCrit={(uid, v) => edit(team.id, (t) => setMemberTeamCritRate(t, uid, v))}
            onSetRule={(uid, rule) => edit(team.id, (t) => setMemberRule(t, uid, rule))}
            onOptimize={(uid) => onOptimize(team.id, uid)}
            onAddToWorklist={onAddToWorklist}
            onBuild={onBuild ? () => onBuild(team.id) : undefined}
            onCancelBuild={onCancel}
          />
        );
      })}

      {league.supporters ? (
        <section aria-label="Supporters" className="flex flex-col gap-1.5 rounded-xl border border-white/7 bg-bg-elev-2 px-3 py-2.5">
          <div className="flex flex-wrap items-baseline gap-2">
            <h4 className="font-display text-[13px] font-semibold text-white">{TITLE.supporters}</h4>
            <span className="text-[11px] text-zinc-400">They don't fight: their Combat Power sets the damage K deals each time the boss breaks.</span>
            <span className="ml-auto" title={suggestBlocked ?? "Look for the four heroes whose Combat Power gives K the most damage, on what the two teams leave (their builds, or what they wear without one). You decide: nothing is placed before « Use these »."}>
              <GhostButton onClick={() => onSuggest?.(season.boss, league, blankFilters)} disabled={!onSuggest || teamBuild != null || suggestBlocked != null}>Suggest supporters</GhostButton>
            </span>
          </div>
          {found && (
            <div aria-label="Suggested supporters" className="flex flex-col gap-1.5 rounded-lg border border-cyan-400/30 bg-cyan-500/5 px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12px] font-semibold text-cyan-100">Suggested</span>
                <span className="font-mono text-[12px] tabular-nums text-white">{`K ${num(kDamage(league, found.map((x) => x.counted), stars.stars))}`}</span>
                <span className="text-[11px] text-zinc-400">{`with new builds; your four: ${num(kNow)} now, ${num(kThen)} with their builds`}</span>
                <span className="ml-auto flex gap-1.5">
                  {confirm === "use" ? (
                    <span className="flex items-center gap-2 text-[11.5px] text-amber-100">
                      Replace your supporters and their builds?
                      <GhostButton onClick={placeFound}>Yes</GhostButton>
                      <GhostButton onClick={() => setConfirm(null)}>No</GhostButton>
                    </span>
                  ) : (
                    <>
                      <CyanButton size="sm" onClick={() => (supporters?.members.length ? setConfirm("use") : placeFound())}>Use these</CyanButton>
                      <GhostButton onClick={onDismiss}>Dismiss</GhostButton>
                    </>
                  )}
                </span>
              </div>
              {found.map((x) => (
                <div key={x.member.heroUid} className="flex flex-wrap items-center gap-3 text-[12px] text-white">
                  <SlotLead slot={x.member.slot ?? 0} bonus={x.bonus} met={x.met} />
                  <span className="w-44 truncate font-medium">{nameOf(x.member.heroUid)}</span>
                  <span className="font-mono text-[11.5px] tabular-nums text-zinc-300">{`${num(x.cp)} CP${x.met ? `, counts as ${num(x.counted)}` : ""}`}</span>
                </div>
              ))}
            </div>
          )}
          {slots.map(({ slot, member, bonus, met, then, cp }) => {
            const lead = (
              <SlotLead
                slot={slot} bonus={bonus} met={met}
                onMove={member && supporters ? (to) => edit(supporters.id, (t) => moveSupporter(t, member.heroUid, to)) : undefined}
              />
            );
            if (!member || !supporters) {
              return (
                <div key={slot} className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-white/10 bg-black/20 px-2 py-1.5">
                  {lead}
                  <div className="w-56">
                    <HeroPicker mode="single" heroes={roster} game={game} value={null} onChange={(uid) => { if (uid) onTeamsChange((ts) => addToPlan(ts, season.boss, "supporters", uid, blankFilters(), io, slot, parts)); }} disabledUids={taken} disabledTitle="Already in the plan" />
                  </div>
                </div>
              );
            }
            return (
              <div key={slot} className="flex flex-col gap-0.5">
                <SupporterRow {...{ member, lead, props, team: supporters, outsideOf: outsideOf(supporters), solving: teamBuild?.heroUid === member.heroUid, reason: reasons[supporters.id]?.[member.heroUid] ?? null, nameOf }}
                  idle={cp?.wears == null ? "Combat Power unknown" : `Wears ${num(cp.wears)} CP`}
                  onRemove={() => edit(supporters.id, (t) => removeMember(t, member.heroUid))}
                  onOptimize={() => onOptimize(supporters.id, member.heroUid)}
                />
                {met && <span className="pl-2 text-[11px] text-emerald-300">{`Counts as ${num(then)} CP with the bonus`}</span>}
              </div>
            );
          })}
          <Total league={league} now={{ cp: slots.reduce((n, s) => n + s.wears, 0), k: kNow }} then={{ cp: slots.reduce((n, s) => n + s.then, 0), k: kThen }} planned={supporters?.members.some((m) => m.build) || kNow !== kThen} stars={stars} />
        </section>
      ) : (
        <p className="text-[11.5px] text-zinc-400">{`This league has no supporters: K deals ${num(league.minDamage)} each time the boss breaks.`}</p>
      )}
    </section>
  );
}

/** The entries as queued now, each with its own id. */
function stamped(entries: WorklistEntry[]): WorklistEntry[] {
  const createdAt = Date.now();
  return entries.map((e) => ({ ...e, id: newId(), createdAt }));
}

/** A supporter's row: the member's own, without what belongs to a fight. */
function SupporterRow({ member, lead, props, team, outsideOf, solving, reason, idle, nameOf, onRemove, onOptimize }: {
  member: TeamMember; lead: ReactNode; props: WorldBossPlanProps; team: Team; outsideOf: OutsideOf; solving: boolean; reason: string | null;
  idle: string; nameOf: (uid: string) => string; onRemove: () => void; onOptimize: () => void;
}) {
  const nothing = () => {};
  return (
    <MemberRow
      member={member} index={member.slot ?? 0} count={TEAM_MAX_MEMBERS} hero={props.heroes.get(member.heroUid) ?? null}
      staleness={buildStaleness(team, member.heroUid, props.pieceByUid, outsideOf(member.heroUid))}
      nameOf={nameOf} positionOf={() => 0} game={props.game} pieceByUid={props.pieceByUid}
      lead={lead} idle={idle} solving={solving} noBuildReason={reason}
      dragOver={false} onDragStart={nothing} onDragOver={nothing} onDragLeave={nothing} onDrop={nothing} onMove={nothing} onSetTeamCrit={nothing} onSetRule={nothing}
      onOptimize={onOptimize} onRemove={onRemove}
    />
  );
}

/** A supporter position: its number, its bonus, lit once the hero fits. */
function SlotLead({ slot, bonus, met, onMove }: { slot: number; bonus: NonNullable<WorldBossLeague["supporters"]>[number] | undefined; met: boolean | null; onMove?: (to: number) => void }) {
  const what = bonus?.class ? CLASS_NAME[bonus.class] ?? bonus.class : bonus?.element ? elementName(bonus.element) : null;
  const arrow = "grid h-5 w-5 place-items-center rounded border border-white/8 bg-white/3 text-[9px] text-zinc-300 hover:bg-white/6 disabled:cursor-not-allowed disabled:opacity-30";
  return (
    <div className="flex w-48 shrink-0 items-center gap-1.5">
      <span className="w-4 text-center font-mono text-[12px] tabular-nums text-zinc-300">{slot + 1}</span>
      {onMove && (
        <div className="flex flex-col gap-0.5">
          <button type="button" className={arrow} disabled={slot === 0} onClick={() => onMove(slot - 1)} aria-label="Move up" title="Trade places with the position above">▲</button>
          <button type="button" className={arrow} disabled={slot === TEAM_MAX_MEMBERS - 1} onClick={() => onMove(slot + 1)} aria-label="Move down" title="Trade places with the position below">▼</button>
        </div>
      )}
      {what && bonus?.rate ? (
        <span
          title={met ? "The hero here gets this position's bonus" : `A ${what} here has their Combat Power raised by ${bonus.rate / 10}%`}
          className={cx("rounded border px-1.5 py-0.5 text-[11px]", met ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-100" : "border-white/10 bg-white/3 text-zinc-400")}
        >{`${met ? "✓ " : ""}${what} +${bonus.rate / 10}% CP`}</span>
      ) : <span className="text-[11px] text-zinc-500">No bonus</span>}
    </div>
  );
}

function Total({ league, now, then, planned, stars }: { league: WorldBossLeague; now: { cp: number; k: number }; then: { cp: number; k: number }; planned: boolean; stars: { stars: number; max: number } }) {
  const cell = (label: string, a: number, b: number) => (
    <div className="flex flex-col">
      <span className="text-[11px] text-zinc-400">{label}</span>
      <span className="font-mono text-[15px] tabular-nums text-white">
        {num(a)}
        {planned && <span className={cx("ml-2", b > a ? "text-emerald-300" : b < a ? "text-rose-200" : "text-zinc-300")} title="With the builds of the plan">{`→ ${num(b)}`}</span>}
      </span>
    </div>
  );
  return (
    <div aria-label="K's damage" className="mt-1 flex flex-wrap items-end gap-x-8 gap-y-2 border-t border-white/7 pt-2.5">
      {cell("Supporters' Combat Power, bonuses included", now.cp, then.cp)}
      {cell("K's damage per Break", now.k, then.k)}
      <span className="text-[11px] text-zinc-400" title="Every base 3★ hero you own counts, placed or not">{`Stars ${stars.stars}/${stars.max}: +${Math.round(stars.stars * league.starRate) / 100}%`}</span>
      {planned && <span className="text-[11px] text-zinc-500">now → with the plan's builds</span>}
    </div>
  );
}

/** Where the pass is: the hero, the count, and the search moving. */
function Progress({ pass, name, store }: { pass: TeamBuildState; name: string | null; store: SolveCountsStore | undefined }) {
  const counts = useSyncExternalStore(store?.subscribe ?? NO_STORE.subscribe, store?.get ?? NO_STORE.get, store?.get ?? NO_STORE.get);
  return (
    <div role="status" className="flex flex-col gap-1">
      <span className="text-[11.5px] text-cyan-100">
        {name ? `Hero ${Math.min(pass.done + 1, pass.total)} of ${pass.total}: ${name}` : "Starting…"}
        {counts.permutations > 0 && <span className="font-mono tabular-nums text-zinc-400">{` · ${num(counts.permutations)} combinations tried`}</span>}
      </span>
      <div className="h-1 overflow-hidden rounded bg-white/8"><div className="h-full bg-cyan-400/80 transition-[width]" style={{ width: `${(100 * pass.done) / Math.max(1, pass.total)}%` }} /></div>
    </div>
  );
}
const ZERO = { permutations: 0, searched: 0 };
const NO_STORE: Pick<SolveCountsStore, "get" | "subscribe"> = { get: () => ZERO, subscribe: () => () => {} };
