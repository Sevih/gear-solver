/**
 * Teams screen — mode › boss › teams (sevih, 16/12; `lib/teams/teamModes.ts`).
 * The hub shows one card per game mode (World Boss, Guild Raid, Chaos Rift,
 * Dimensional Singularity, from `team-bosses.json`), the custom modes, and
 * Unsorted for the teams without a place; a mode shows its bosses ("Live now"
 * on the current rotation), a boss its teams. A custom mode may hold bosses of
 * its own, or its teams directly. The breadcrumb goes back up; where the user
 * is and Normal / Compact are kept across a tab switch (`gs.teams.view`).
 *
 * A team (`lib/teams/teams.ts`) is built for one fight: its name (renamable),
 * its 1 to 4 members in order (⠿ drag, or ▲ / ▼) and, for each, the build
 * retained for them: its pieces on the game's grid (the piece card on hover,
 * as on Presets), its CP and solve mode, and a "stale" mark with its reason (a
 * piece gone from the inventory, or taken by a member placed before, or a
 * Talisman of the main stat of an earlier member's Talisman). "Move to…" puts
 * it under another mode or boss. In Compact, each team is one line (its
 * members, how many are built or stale, Build team and + Worklist), unfolded
 * on a click, several at once.
 *
 * "Optimize →" opens the Optimizer on the member in team context (their own
 * filters, any piece but the never-use ones and the earlier members' builds;
 * "Use for team" there retains a result). "+ Add hero" picks from the roster
 * (the team's heroes greyed out, 4 at most), each new member starting on the
 * blank defaults. "+ Worklist" queues one entry per member with a build that
 * isn't stale (`lib/teams/teamWorklist.ts`) and says which members it leaves
 * out. "Build team" rebuilds every member in team order (`lib/teams/
 * buildTeam.ts`, run by App): the member being solved says "Solving…", Cancel
 * stops after it, and a member left without a build says why. One pass at a
 * time, none while the Optimizer solves: the button is greyed out, the reason
 * on hover. Nothing is written to the game.
 *
 * Under the hub's modes, the game's own teams and saved lineups, read only
 * (`GameTeams.tsx`).
 *
 * App owns the team list (`gs.teams`, `lib/storage/teams.ts`) and the
 * Optimizer's team context; this screen owns the custom modes
 * (`gs.teams.modes`, `lib/storage/teamModes.ts`).
 */
import { useMemo, useState, type Dispatch, type SetStateAction } from "react";
import type { GameData, GearPiece, Inventory, Lineup, RiftState, RiftWins, UserGeasLevels, WorldBossDeck } from "@gear-solver/core";
import type { Ranked } from "../../hooks/useLineups.js";
import { effectiveCharacter } from "@gear-solver/core";
import { CyanButton } from "../../design/Shell.js";
import { cx } from "../../design/cx.js";
import { usePersistedState, useSessionState } from "../../hooks/usePersistedState.js";
import { filterDefaults } from "../../lib/solver/builderFilters.js";
import type { ReforgeMode } from "../../lib/solver/engine.js";
import { displayNameOf } from "../../lib/heroes/heroName.js";
import { heroListOrder } from "../../lib/heroes/heroListOrder.js";
import type { HeroPriority } from "../../lib/storage/heroPriority.js";
import type { WorklistEntry } from "../../lib/storage/worklist.js";
import { TEAM_MODES_KEY, parseTeamModes } from "../../lib/storage/teamModes.js";
import {
  addMember, addTeam, createTeam, defaultTeamName, freeTeamName, moveMember, moveTeam, removeMember, removeTeam, renameTeam, setMemberRule, setMemberTeamCritRate,
  TEAM_NAME_MAX, validTeamName, type Team,
  type LooseGems, type PlanPart,
} from "../../lib/teams/teams.js";
import {
  addCustomBoss, addCustomMode, bossLabel, modesOf, moveTargets, removeCustomBoss, removeCustomMode, resolvePlace, samePlace,
  type CustomMode, type TeamPlace,
} from "../../lib/teams/teamModes.js";
import { buildTeamBlockedReason } from "../../lib/teams/buildTeam.js";
import type { TeamBuildState } from "./useTeamBuild.js";
import { GameTeams } from "./GameTeams.js";
import { lineupBossOf, teamOfGameTeam, teamsOfLineup, wornGear, type TeamImport } from "../../lib/teams/gameTeams.js";
import { RiftPlan } from "./RiftPlan.js";
import { CHAOS_RIFT_MODE, needsText } from "../../lib/teams/riftPlan.js";
import { heroUsesOf } from "../../lib/teams/riftUses.js";
import { draftBlock, riftNeeds } from "../../lib/teams/riftDraft.js";
import { DraftBar, DraftsElsewhere } from "./RiftDraft.js";
import { useTeamDrafts } from "./useTeamDrafts.js";
import { WorldBossPlan, type WorldBossPlanProps } from "./WorldBossPlan.js";
import { seasonAt, WORLD_BOSS_MODE } from "../../lib/teams/worldBossPlan.js";
import type { SolveCountsStore } from "../builder/solveCounts.js";
import { BossGrid, Breadcrumb, ModeHub, PlaceArt } from "./TeamsModes.js";
import { newId, TeamCard, TeamLine, type HeroView } from "./TeamCard.js";

interface TeamsScreenProps {
  /** The inventory's stacks, its loose gems among them (`buildStaleness`). */
  loose?: LooseGems;
  inventory: Inventory | null;
  game: GameData | null;
  teams: Team[];
  onTeamsChange: Dispatch<SetStateAction<Team[]>>;
  /** App's hero ranks — order of the "+ Add hero" picker (`heroListOrder`). */
  heroPriority: HeroPriority;
  /** Settings › Solver — the blank filters a new member starts on. */
  defaultReforgeMode: ReforgeMode;
  defaultRerollPotential: boolean;
  /** Open the Optimizer on a member, in team context. */
  onOptimizeMember: (teamId: string, heroUid: string) => void;
  /** Queue a team's entries (App's batch `addToWorklist`, one toast). */
  onAddToWorklist?: (teamName: string, entries: WorklistEntry[]) => void;
  /** The "Build team" pass in progress (App's `useTeamBuild`), null when none. */
  teamBuild?: TeamBuildState | null;
  /** teamId → heroUid → why the last pass found no build for the member. */
  teamBuildReasons?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** A solve is running in the Optimizer ("Build team" waits for it). */
  optimizerSolving?: boolean;
  /** « Re-optimize presets » is running: no Build team meanwhile. */
  presetsPassRunning?: boolean;
  /** Build a team, or the teams of a plan in order. */
  onBuildTeam?: (ids: string | readonly string[], label?: string, played?: readonly PlanPart[]) => void;
  /** « Suggest supporters » of a World Boss plan, and what it found. */
  onSuggestSupporters?: WorldBossPlanProps["onSuggest"];
  supporterProposal?: WorldBossPlanProps["proposal"];
  onDismissProposal?: () => void;
  /** The search of the member being solved. */
  teamBuildProgress?: SolveCountsStore;
  onCancelTeamBuild?: () => void;
  /** The lineups saved in the game (`hooks/useLineups.ts`). */
  lineups?: readonly Lineup[];
  /** The World Boss team set in the game. */
  worldBossDeck?: WorldBossDeck | null;
  /** The World Boss ranking, and the teams opened in it. */
  ranked?: Ranked | null;
  /** The account-wide levels the Combat Power reads. */
  userGeasLevels?: UserGeasLevels | null;
  userCodexLevel?: number | null;
  /** The Chaos Rift draw, entries and gauge (`hooks/useChaosRift.ts`). */
  rift?: RiftState | null;
  /** The waves won in the Rift in progress (`hooks/useChaosRift.ts`). */
  riftWins?: RiftWins | null;
  /** Wall-clock ms for "Live now" (tests pin it); `Date.now()` by default. */
  now?: number;
}

/** Where the tab is: the hub (no mode), a mode, a boss of it, or Unsorted. */
export interface TeamsView {
  mode: string | null;
  boss: string | null;
  unsorted: boolean;
  compact: boolean;
}
const HUB: TeamsView = { mode: null, boss: null, unsorted: false, compact: false };

const stampNow = () => Date.now();
const TEAM_MODES_CODEC = { deserialize: parseTeamModes };

export function TeamsScreen({ loose, inventory, game, teams, onTeamsChange, heroPriority, defaultReforgeMode, defaultRerollPotential, onOptimizeMember, onAddToWorklist, teamBuild = null, teamBuildReasons = {}, optimizerSolving = false, presetsPassRunning = false, onBuildTeam, onCancelTeamBuild, teamBuildProgress, onSuggestSupporters, supporterProposal = null, onDismissProposal, lineups = [], worldBossDeck = null, ranked = null, userGeasLevels = null, userCodexLevel = null, rift = null, riftWins = null, now: nowProp }: TeamsScreenProps) {
  const [draftName, setDraftName] = useState("");
  // "Live now" is read at mount (a tab reopened reads it again).
  const [mountedAt] = useState(stampNow);
  const now = nowProp ?? mountedAt;
  const [view, setView] = useSessionState<TeamsView>("gs.teams.view", HUB);
  const [customModes, setCustomModes] = usePersistedState<CustomMode[]>(TEAM_MODES_KEY, [], TEAM_MODES_CODEC);
  // Compact: the teams unfolded by a click (several at once, as the mock-up).
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set());
  const toggleUnfolded = (id: string) => setUnfolded((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const pickerHeroes = useMemo(() => heroListOrder(inventory?.characters ?? [], { rank: heroPriority }), [inventory, heroPriority]);
  const heroes = useMemo(() => {
    const m = new Map<string, HeroView>();
    for (const c of inventory?.characters ?? []) {
      const { charId, def } = effectiveCharacter(c, game?.characters);
      m.set(c.uid, { name: displayNameOf(c, def), displayCharId: charId, cls: def?.cls ?? null, element: def?.element ?? null });
    }
    return m;
  }, [inventory, game]);
  const pieceByUid = useMemo(() => new Map<string, GearPiece>(inventory?.gear.map((g) => [g.uid, g]) ?? []), [inventory]);
  const modes = useMemo(() => modesOf(game?.teamBosses, customModes), [game, customModes]);
  const targets = useMemo(() => moveTargets(modes), [modes]);
  // Each team's resolved place; null → Unsorted.
  const placed = useMemo(() => new Map(teams.map((t) => [t.id, resolvePlace(t.place, modes)])), [teams, modes]);
  const unsorted = teams.filter((t) => !placed.get(t.id));
  // A Chaos Rift team its boss refuses isn't saved: it waits as a draft.
  const missing = useMemo(() => riftNeeds(game?.chaosRift, (uid) => heroes.get(uid)?.element ?? null), [game, heroes]);
  const uses = useMemo(() => (game?.chaosRift ? heroUsesOf(riftWins, inventory?.characters ?? [], game.chaosRift.heroUses) : null), [game, riftWins, inventory]);
  const drafts = useTeamDrafts(teams, onTeamsChange, missing);

  if (!inventory) {
    return <Empty title="No capture yet" subtitle="Install the capture plugin (Settings, top right) and play OUTERPLANE to the lobby: your roster imports by itself, then build your teams here." />;
  }

  // The view, checked against what exists now (a mode or boss gone → up).
  const mode = view.mode ? modes.find((m) => m.id === view.mode) ?? null : null;
  const boss = mode && view.boss ? mode.bosses.find((b) => b.id === view.boss) ?? null : null;
  const level: "hub" | "mode" | "teams" | "unsorted" =
    view.unsorted && unsorted.length > 0 ? "unsorted" : !mode ? "hub" : boss ? "teams" : "mode";
  const go = (v: Partial<TeamsView>) => { setUnfolded(new Set()); setView((cur) => ({ ...HUB, compact: cur.compact, ...v })); };

  const teamCount = (modeId: string, bossId?: string | null) => teams.filter((t) => {
    // A plan shows on its own, not among the boss's teams.
    if (t.plan) return false;
    const p = placed.get(t.id);
    return p && p.mode.id === modeId && (bossId === undefined || (p.boss?.id ?? null) === bossId);
  }).length;

  // The place new teams go to, and the teams listed here.
  const here: TeamPlace | null = level === "teams" ? { mode: mode!.id, boss: boss!.id } : level === "mode" && mode!.custom ? { mode: mode!.id } : null;
  const listed = level === "unsorted" ? unsorted
    : here ? drafts.shown(teams.filter((t) => !t.plan && placed.get(t.id) && samePlace(t.place, here)), (t) => samePlace(t.place, here))
    : [];
  const draftsElsewhere = drafts.drafts.filter((d) => !listed.some((t) => t.id === d.id));
  const headName = level === "unsorted" ? "Unsorted" : boss ? bossLabel(boss, mode!) : mode?.name ?? "";
  // The name a new team gets when none is typed (the mock-up): « New Drakhan
  // team », numbered when taken (« New Drakhan team 2 »), « Team N » when
  // that runs past 40 characters.
  const newTeamName = freeTeamName(`New ${headName} team`, [...teams, ...drafts.drafts]) ?? defaultTeamName([...teams, ...drafts.drafts]);

  const create = () => {
    if (!here) return;
    const team = createTeam(validTeamName(draftName) ?? newTeamName, newId(), stampNow(), here);
    if (!team) return;
    drafts.create(team);
    setDraftName("");
  };
  const edit = drafts.edit;

  // The game's teams and lineups as new teams here, then the list they land in.
  const importTeams = (made: Team[]) => {
    const place = made[0]?.place;
    if (made.length === 0) return;
    onTeamsChange((ts) => [...made].reverse().reduce<Team[]>((l, t) => addTeam(l, t), ts));
    go(place ? { mode: place.mode, boss: place.boss ?? null } : { unsorted: true });
  };
  const importIo = (): TeamImport => ({
    roster: new Set(heroes.keys()), teams, filters: () => filterDefaults(defaultReforgeMode, defaultRerollPotential), newId, now: stampNow(),
  });

  const blockedOf = (team: Team) => buildTeamBlockedReason(team, { passTeam: teamBuild ? { id: teamBuild.teamId, name: teamBuild.teamName } : null, optimizerSolving, presetsPass: presetsPassRunning, ready: !!game });
  // World Boss: the season's plan above the bosses, a boss's own on its page.
  const season = mode?.id === WORLD_BOSS_MODE && level !== "unsorted" ? seasonAt(game?.teamBosses, boss?.id ?? null, now) : null;
  const worldBossPlan = season && game && mode && (
    <WorldBossPlan
      key={season.season}
      season={season} mode={mode} deck={worldBossDeck} ranked={ranked} teams={teams} onTeamsChange={onTeamsChange}
      inventory={inventory} game={game} userGeasLevels={userGeasLevels} userCodexLevel={userCodexLevel}
      heroes={heroes} roster={pickerHeroes} pieceByUid={pieceByUid} loose={loose}
      blankFilters={() => filterDefaults(defaultReforgeMode, defaultRerollPotential)} now={now}
      teamBuild={teamBuild} progress={teamBuildProgress} reasons={teamBuildReasons} blockedOf={blockedOf}
      onBuild={onBuildTeam} onCancel={onCancelTeamBuild} onSuggest={onSuggestSupporters} proposal={supporterProposal} onDismiss={onDismissProposal} onOptimize={onOptimizeMember} onAddToWorklist={onAddToWorklist}
    />
  );

  /** The mode's boss cards; `drawn`: the bosses of the Rift plan. */
  const bossGrid = (drawn: ReadonlySet<string> | null) => mode && (
    <BossGrid
      mode={mode}
      drawn={drawn}
      teamCount={(b) => teamCount(mode.id, b)}
      now={now}
      onOpenBoss={(b) => go({ mode: mode.id, boss: b })}
      onAddBoss={mode.custom ? (name) => {
        const next = addCustomBoss(customModes, mode.id, name, newId());
        if (next) setCustomModes(next);
        return !!next;
      } : undefined}
      onRemoveBoss={mode.custom ? (b) => setCustomModes((ms) => removeCustomBoss(ms, mode.id, b)) : undefined}
    />
  );

  const trail = [
    { label: "Teams", go: level === "hub" ? null : () => go({}) },
    ...(level === "unsorted" ? [{ label: "Unsorted", go: null }] : []),
    ...(mode && level !== "unsorted" ? [{ label: mode.name, go: boss ? () => go({ mode: mode.id }) : null }] : []),
    ...(boss && level !== "unsorted" ? [{ label: bossLabel(boss, mode!), go: null }] : []),
  ];

  return (
    <div className="flex flex-col gap-3 px-6 py-4">
      <Breadcrumb trail={trail} />
      <DraftsElsewhere
        drafts={draftsElsewhere.map((d) => {
          const p = resolvePlace(d.place, modes);
          return { id: d.id, label: p?.boss ? `${d.name} · ${bossLabel(p.boss, p.mode)}` : d.name };
        })}
        onOpen={(id) => { const p = drafts.drafts.find((d) => d.id === id)?.place; if (p) go({ mode: p.mode, boss: p.boss ?? null }); }}
      />

      {level === "hub" && (
        <ModeHub
          modes={modes}
          teamCount={teamCount}
          unsortedCount={unsorted.length}
          now={now}
          gameModesMissing={!game?.teamBosses}
          onOpenMode={(id) => go({ mode: id })}
          onOpenUnsorted={() => go({ unsorted: true })}
          onAddMode={(name) => {
            const next = addCustomMode(customModes, name, modes, newId(), stampNow());
            if (next) setCustomModes(next);
            return !!next;
          }}
        />
      )}
      {level === "hub" && (
        <GameTeams
          gameTeams={inventory.gameTeams ?? []}
          lineups={lineups}
          game={game}
          heroes={heroes}
          pieceByUid={pieceByUid}
          onImportTeam={(t) => { const made = teamOfGameTeam(t, wornGear(inventory?.gear ?? []), importIo()); if (made) importTeams([made]); }}
          onImportLineup={(l) => importTeams(teamsOfLineup(l, lineupBossOf(l, game), importIo()))}
        />
      )}

      {level === "mode" && mode && (
        <section aria-label="Bosses" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <PlaceArt path={mode.icon} name={mode.name} size={40} />
            <h2 className="font-display text-[16px] font-semibold text-white">{mode.name}</h2>
            <span className="text-[11.5px] text-zinc-400">
              {`${teamCount(mode.id)} team${teamCount(mode.id) === 1 ? "" : "s"}`}
              {mode.bosses.length > 0 && ` · ${mode.bosses.filter((b) => teamCount(mode.id, b.id) > 0).length} of ${mode.bosses.length} boss${mode.bosses.length === 1 ? "" : "es"} with a team`}
            </span>
            {mode.custom && (
              <DeleteButton
                className="ml-auto"
                label="Delete mode"
                confirmLabel="Delete mode?"
                title="Delete this custom mode (its teams go to Unsorted)"
                onConfirm={() => { setCustomModes((ms) => removeCustomMode(ms, mode.id)); go({}); }}
              />
            )}
          </div>
          {mode.id === CHAOS_RIFT_MODE && game?.chaosRift ? (
            <RiftPlan
              table={game.chaosRift}
              state={rift}
              uses={uses}
              mode={mode}
              game={game}
              heroes={heroes}
              now={now}
              teamsOf={(b) => teams.filter((t) => samePlace(t.place, { mode: mode.id, boss: b }))}
              onOpenBoss={(b) => go({ mode: mode.id, boss: b })}
            >
              {bossGrid}
            </RiftPlan>
          ) : <>{worldBossPlan}{bossGrid(null)}</>}
        </section>
      )}

      {(level === "teams" || level === "unsorted" || (level === "mode" && mode?.custom)) && (
        <section aria-label={level === "unsorted" ? "Unsorted teams" : `Teams of ${headName}`} className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-3">
            {level === "teams" && <PlaceArt path={boss!.image} name={boss!.name} size={44} />}
            <div className="flex flex-col">
              <h2 className="font-display text-[15px] font-semibold text-white">{level === "mode" ? `Teams in ${mode!.name}` : headName}</h2>
              <span className="text-[11px] text-zinc-400">
                {level === "unsorted"
                  ? "Teams without a boss: imported from the game, made before game modes, or whose mode or boss is gone — open one and use Move to… in its header."
                  : `${listed.length} team${listed.length === 1 ? "" : "s"}${level === "teams" ? ` · ${mode!.name}` : ""}`}
              </span>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <div role="group" aria-label="Display" className="flex h-8 items-center gap-0.5 rounded-lg border border-white/10 bg-white/4 p-0.5">
                {([false, true] as const).map((c) => (
                  <button
                    key={String(c)}
                    type="button"
                    aria-pressed={view.compact === c}
                    onClick={() => { setUnfolded(new Set()); setView((v) => ({ ...v, compact: c })); }}
                    className={cx("h-full rounded px-3 text-[11.5px]", view.compact === c ? "bg-cyan-400/18 text-cyan-100" : "text-zinc-400 hover:text-zinc-200")}
                  >{c ? "Compact" : "Normal"}</button>
                ))}
              </div>
              {here && (
                <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); create(); }}>
                  <input
                    value={draftName}
                    maxLength={TEAM_NAME_MAX}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder={newTeamName}
                    aria-label="New team name"
                    className="h-8 w-56 rounded-md border border-white/8 bg-black/30 px-2 text-[11.5px] text-white placeholder:text-white/45 focus:border-cyan-400/40 focus:outline-none"
                  />
                  <CyanButton type="submit">+ New team</CyanButton>
                </form>
              )}
            </div>
          </div>

          {level === "teams" && worldBossPlan}
          {listed.length === 0 ? (
            <p className="text-[11.5px] italic text-zinc-400">{level === "mode" ? "No team kept in the mode itself — name one above, or open a boss." : "No team for this boss yet — name one above."}</p>
          ) : listed.map((team) => {
            const lacks = missing(team), isDraft = drafts.isDraft(team.id);
            const blocked = draftBlock(isDraft, lacks);
            const common = {
              blocked,
              uses: team.place?.mode === CHAOS_RIFT_MODE ? uses : null,
              team, game, inventory, heroes, pieceByUid, loose,
              building: teamBuild?.teamId === team.id ? teamBuild : null,
              buildBlocked: blocked ?? blockedOf(team),
              onAddToWorklist,
              onBuild: onBuildTeam ? () => onBuildTeam(team.id) : undefined,
              onCancelBuild: onCancelTeamBuild,
            };
            return view.compact && !isDraft && !unfolded.has(team.id) ? (
              <TeamLine key={team.id} {...common} onUnfold={() => toggleUnfolded(team.id)} />
            ) : (
              <TeamCard
                key={team.id}
                {...common}
                roster={pickerHeroes}
                foldable={view.compact && !isDraft}
                banner={blocked != null && (
                  <DraftBar
                    state={!isDraft ? "refused" : teams.some((t) => t.id === team.id) ? "changed" : "new"}
                    missing={lacks}
                    onSave={() => drafts.save(team.id)}
                    onDiscard={() => drafts.discard(team.id)}
                  />
                )}
                moveRefusal={(place) => needsText(missing({ ...team, place })) || null}
                onFold={() => toggleUnfolded(team.id)}
                moveTargets={targets}
                onMoveTo={(place) => edit(team.id, (t) => moveTeam(t, place))}
                onRename={(name) => {
                  if (!validTeamName(name)) return false;
                  edit(team.id, (t) => renameTeam(t, name));
                  return true;
                }}
                onDelete={() => { onTeamsChange((ts) => removeTeam(ts, team.id)); drafts.discard(team.id); }}
                onAddMember={(uid) => edit(team.id, (t) => addMember(t, uid, filterDefaults(defaultReforgeMode, defaultRerollPotential)))}
                onRemoveMember={(uid) => edit(team.id, (t) => removeMember(t, uid))}
                onMoveMember={(uid, to) => edit(team.id, (t) => moveMember(t, uid, to))}
                onSetTeamCrit={(uid, v) => edit(team.id, (t) => setMemberTeamCritRate(t, uid, v))}
                onSetRule={(uid, rule) => edit(team.id, (t) => setMemberRule(t, uid, rule))}
                onOptimize={(uid) => onOptimizeMember(team.id, uid)}
                noBuildReasons={teamBuildReasons[team.id] ?? {}}
              />
            );
          })}
        </section>
      )}
    </div>
  );
}

/** A two-click delete ("Delete mode" → "Delete mode?"). */
function DeleteButton({ label, confirmLabel, title, onConfirm, className }: { label: string; confirmLabel: string; title: string; onConfirm: () => void; className?: string }) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      type="button"
      onClick={() => { if (armed) onConfirm(); else setArmed(true); }}
      onBlur={() => setArmed(false)}
      title={armed ? `Click again: ${title.charAt(0).toLowerCase()}${title.slice(1)}` : title}
      className={cx(
        "inline-flex h-7 items-center rounded-md border px-2 text-[11px] transition-colors",
        armed ? "border-rose-400/50 bg-rose-500/15 text-rose-200" : "border-white/8 bg-white/3 text-zinc-400 hover:text-rose-300",
        className,
      )}
    >{armed ? confirmLabel : label}</button>
  );
}

/** Centered empty-state panel (title + subtitle), e.g. before any capture. */
function Empty({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-24 text-center">
      <h2 className="font-display text-[18px] font-semibold text-white">{title}</h2>
      <p className="max-w-sm text-[12.5px] leading-relaxed text-white/60">{subtitle}</p>
    </div>
  );
}
