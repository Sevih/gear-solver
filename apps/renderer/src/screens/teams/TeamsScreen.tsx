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
import { useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { Character, GameData, GearPiece, Inventory, Lineup, RiftState } from "@gear-solver/core";
import { effectiveCharacter, isChaosSlot } from "@gear-solver/core";
import { CharacterPortrait, SlotMini } from "../../design/EquipmentIcon.js";
import { GearCardBody } from "../../design/GearCard.js";
import { RichTooltip } from "../../design/RichTooltip.js";
import { HeroPicker } from "../../design/HeroPicker.js";
import { CyanButton } from "../../design/Shell.js";
import { cx } from "../../design/cx.js";
import { toUiPiece } from "../../design/adapter.js";
import { toEngineSlot } from "../../design/tokens.js";
import { GearGrid } from "../../design/GearGrid.js";
import { usePersistedState, useSessionState } from "../../hooks/usePersistedState.js";
import { filterDefaults } from "../../lib/solver/builderFilters.js";
import type { ReforgeMode } from "../../lib/solver/engine.js";
import { buildSlotUid } from "../../lib/solver/buildSlots.js";
import { displayNameOf } from "../../lib/heroes/heroName.js";
import { heroListOrder } from "../../lib/heroes/heroListOrder.js";
import type { HeroPriority } from "../../lib/storage/heroPriority.js";
import type { WorklistEntry } from "../../lib/storage/worklist.js";
import { TEAM_MODES_KEY, parseTeamModes } from "../../lib/storage/teamModes.js";
import {
  addMember, addTeam, buildStaleness, createTeam, defaultTeamName, freeTeamName, moveMember, moveTeam, removeMember, removeTeam, renameTeam, setMemberRule, setMemberTeamCritRate, updateTeam,
  TEAM_MAX_MEMBERS, TEAM_NAME_MAX, validTeamName, type BuildStaleness, type Team, type TeamMember,
} from "../../lib/teams/teams.js";
import {
  addCustomBoss, addCustomMode, bossLabel, modesOf, moveTargets, removeCustomBoss, removeCustomMode, resolvePlace, samePlace,
  type CustomMode, type MoveTarget, type TeamPlace,
} from "../../lib/teams/teamModes.js";
import { teamWorklistFor, type TeamWorklist } from "../../lib/teams/teamWorklist.js";
import { buildTeamBlockedReason } from "../../lib/teams/buildTeam.js";
import type { TeamBuildState } from "./useTeamBuild.js";
import { GameTeams } from "./GameTeams.js";
import { lineupBossOf, lineupBuildMissing, teamOfGameTeam, teamsOfLineup, type TeamImport } from "../../lib/teams/gameTeams.js";
import { RiftPlan } from "./RiftPlan.js";
import { CHAOS_RIFT_MODE } from "../../lib/teams/riftPlan.js";
import { BossGrid, Breadcrumb, ModeHub, PlaceArt } from "./TeamsModes.js";
import { defaultRuleOfClass, type PickRule } from "../../lib/solver/pickRule.js";
import { RulePicker } from "../../design/RulePicker.js";
import { num } from "../../lib/format.js";

interface TeamsScreenProps {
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
  onBuildTeam?: (teamId: string) => void;
  onCancelTeamBuild?: () => void;
  /** The lineups saved in the game (`hooks/useLineups.ts`). */
  lineups?: readonly Lineup[];
  /** The Chaos Rift draw, entries and gauge (`hooks/useChaosRift.ts`). */
  rift?: RiftState | null;
  /** Wall-clock ms for "Live now" (tests pin it); `Date.now()` by default. */
  now?: number;
}

interface HeroView {
  name: string;
  displayCharId: number;
  cls: string | null;
  element: string | null;
}

/** Where the tab is: the hub (no mode), a mode, a boss of it, or Unsorted. */
export interface TeamsView {
  mode: string | null;
  boss: string | null;
  unsorted: boolean;
  compact: boolean;
}
const HUB: TeamsView = { mode: null, boss: null, unsorted: false, compact: false };

const newId = () => crypto.randomUUID();
const stampNow = () => Date.now();
const TEAM_MODES_CODEC = { deserialize: parseTeamModes };

export function TeamsScreen({ inventory, game, teams, onTeamsChange, heroPriority, defaultReforgeMode, defaultRerollPotential, onOptimizeMember, onAddToWorklist, teamBuild = null, teamBuildReasons = {}, optimizerSolving = false, presetsPassRunning = false, onBuildTeam, onCancelTeamBuild, lineups = [], rift = null, now: nowProp }: TeamsScreenProps) {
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
    const p = placed.get(t.id);
    return p && p.mode.id === modeId && (bossId === undefined || (p.boss?.id ?? null) === bossId);
  }).length;

  // The place new teams go to, and the teams listed here.
  const here: TeamPlace | null = level === "teams" ? { mode: mode!.id, boss: boss!.id } : level === "mode" && mode!.custom ? { mode: mode!.id } : null;
  const listed = level === "unsorted" ? unsorted
    : here ? teams.filter((t) => placed.get(t.id) && samePlace(t.place, here))
    : [];
  const headName = level === "unsorted" ? "Unsorted" : boss ? bossLabel(boss, mode!) : mode?.name ?? "";
  // The name a new team gets when none is typed (the mock-up): « New Drakhan
  // team », numbered when taken (« New Drakhan team 2 »), « Team N » when
  // that runs past 40 characters.
  const newTeamName = freeTeamName(`New ${headName} team`, teams) ?? defaultTeamName(teams);

  const create = () => {
    if (!here) return;
    const team = createTeam(validTeamName(draftName) ?? newTeamName, newId(), stampNow(), here);
    if (!team) return;
    onTeamsChange((ts) => addTeam(ts, team));
    setDraftName("");
  };
  const edit = (id: string, update: (t: Team) => Team | null) => onTeamsChange((ts) => updateTeam(ts, id, update));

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
          onImportTeam={(t) => { const made = teamOfGameTeam(t, importIo()); if (made) importTeams([made]); }}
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
              mode={mode}
              game={game}
              heroes={heroes}
              now={now}
              teamsOf={(b) => teams.filter((t) => samePlace(t.place, { mode: mode.id, boss: b }))}
              onOpenBoss={(b) => go({ mode: mode.id, boss: b })}
            >
              {bossGrid}
            </RiftPlan>
          ) : bossGrid(null)}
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

          {listed.length === 0 ? (
            <p className="text-[11.5px] italic text-zinc-400">{level === "mode" ? "No team kept in the mode itself — name one above, or open a boss." : "No team for this boss yet — name one above."}</p>
          ) : listed.map((team) => {
            const common = {
              team, game, inventory, heroes, pieceByUid,
              building: teamBuild?.teamId === team.id ? teamBuild : null,
              buildBlocked: buildTeamBlockedReason(team, { passTeam: teamBuild ? { id: teamBuild.teamId, name: teamBuild.teamName } : null, optimizerSolving, presetsPass: presetsPassRunning, ready: !!game }),
              onAddToWorklist,
              onBuild: onBuildTeam ? () => onBuildTeam(team.id) : undefined,
              onCancelBuild: onCancelTeamBuild,
            };
            return view.compact && !unfolded.has(team.id) ? (
              <TeamLine key={team.id} {...common} onUnfold={() => toggleUnfolded(team.id)} />
            ) : (
              <TeamCard
                key={team.id}
                {...common}
                roster={pickerHeroes}
                foldable={view.compact}
                onFold={() => toggleUnfolded(team.id)}
                moveTargets={targets}
                onMoveTo={(place) => edit(team.id, (t) => moveTeam(t, place))}
                onRename={(name) => {
                  if (!validTeamName(name)) return false;
                  edit(team.id, (t) => renameTeam(t, name));
                  return true;
                }}
                onDelete={() => onTeamsChange((ts) => removeTeam(ts, team.id))}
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

/** What "+ Worklist" would push now, and the members it leaves out. */
function worklistPlanOf(team: Team, inventory: Inventory, game: GameData | null, nameOf: (uid: string) => string): { plan: TeamWorklist; skipped: string[] } {
  const plan = teamWorklistFor(team, inventory, game, () => "", 0);
  const skipped = [
    plan.stale.length > 0 && `${plan.stale.length} stale (${plan.stale.map(nameOf).join(", ")})`,
    plan.noBuild.length > 0 && `${plan.noBuild.length} without a build (${plan.noBuild.map(nameOf).join(", ")})`,
    plan.unchanged.length > 0 && `${plan.unchanged.length} already wearing it (${plan.unchanged.map(nameOf).join(", ")})`,
    plan.notInRoster.length > 0 && `${plan.notInRoster.length} no longer in the roster`,
  ].filter((s): s is string => !!s);
  return { plan, skipped };
}

/** "Build team" / Cancel and "+ Worklist" — the card's header and the
 *  compact line share them. */
function TeamActions({ team, inventory, game, nameOf, building, buildBlocked, onAddToWorklist, onBuild, onCancelBuild, showSkipped }: {
  team: Team;
  inventory: Inventory;
  game: GameData | null;
  nameOf: (uid: string) => string;
  building: TeamBuildState | null;
  buildBlocked: string | null;
  onAddToWorklist?: (teamName: string, entries: WorklistEntry[]) => void;
  onBuild?: () => void;
  onCancelBuild?: () => void;
  /** Say whom "+ Worklist" leaves out next to it (the card; the line keeps
   *  it in the tooltip). */
  showSkipped: boolean;
}) {
  const { plan, skipped } = useMemo(() => worklistPlanOf(team, inventory, game, nameOf), [team, inventory, game, nameOf]);
  const queue = () => {
    if (!onAddToWorklist) return;
    const fresh = teamWorklistFor(team, inventory, game, newId, Date.now());
    if (fresh.entries.length > 0) onAddToWorklist(team.name, fresh.entries);
  };
  return (
    <>
      {building ? (
        <button
          type="button"
          onClick={onCancelBuild}
          disabled={building.stopping || !onCancelBuild}
          title="Stop after the member being solved — the builds retained so far stay, the members not reached keep their previous build"
          className="inline-flex h-7 items-center rounded-md border border-rose-400/40 bg-rose-500/12 px-2.5 text-[11.5px] text-rose-100 hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-60"
        >{building.stopping ? "Stopping after this member…" : "Cancel"}</button>
      ) : onBuild && (
        <button
          type="button"
          onClick={onBuild}
          disabled={buildBlocked != null}
          title={buildBlocked ?? "Rebuild every member in team order — each one solved with their own filters and mode, on everything but the never-use pieces and the builds just retained by the members before; the best result becomes their build"}
          className="inline-flex h-7 items-center rounded-md border border-cyan-400/40 bg-cyan-500/15 px-2.5 text-[11.5px] text-cyan-100 hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-40"
        >Build team</button>
      )}
      {showSkipped && skipped.length > 0 && <span className="text-[11px] text-zinc-400">{`Leaves out ${skipped.join(" · ")}`}</span>}
      <button
        type="button"
        onClick={queue}
        disabled={plan.entries.length === 0 || !onAddToWorklist}
        title={`Queue one Worklist entry per member with a build that isn't stale — each replaces the entry its hero already has.${skipped.length > 0 ? ` Left out: ${skipped.join(" · ")}.` : ""}`}
        className="inline-flex h-7 items-center rounded-md border border-white/8 bg-white/3 px-2.5 text-[11.5px] font-medium text-white transition-colors hover:bg-white/6 disabled:cursor-not-allowed disabled:text-white/45 disabled:hover:bg-white/3"
      >{`+ Worklist${plan.entries.length > 0 ? ` (${plan.entries.length})` : ""}`}</button>
    </>
  );
}

/** A team on one line (Compact): name, members, how many are built / stale,
 *  Build team and + Worklist; a click on the name unfolds it. */
function TeamLine({ team, game, inventory, heroes, pieceByUid, building, buildBlocked, onAddToWorklist, onBuild, onCancelBuild, onUnfold }: {
  team: Team;
  game: GameData | null;
  inventory: Inventory;
  heroes: ReadonlyMap<string, HeroView>;
  pieceByUid: ReadonlyMap<string, GearPiece>;
  building: TeamBuildState | null;
  buildBlocked: string | null;
  onAddToWorklist?: (teamName: string, entries: WorklistEntry[]) => void;
  onBuild?: () => void;
  onCancelBuild?: () => void;
  onUnfold: () => void;
}) {
  const nameOf = (uid: string) => heroes.get(uid)?.name ?? "Unknown hero";
  const built = team.members.filter((m) => m.build).length;
  const stale = team.members.filter((m) => buildStaleness(team, m.heroUid, pieceByUid)?.stale).length;
  const incomplete = team.members.filter((m) => m.build && lineupBuildMissing(m.build) > 0).length;
  const solving = building ? team.members.findIndex((m) => m.heroUid === building.heroUid) : -1;
  const summary = [
    solving >= 0 && `Solving ${solving + 1}/${team.members.length}…`,
    team.members.length === 0 ? "No hero yet" : `${built}/${team.members.length} built`,
    incomplete > 0 && `${incomplete} with slots missing`,
    stale > 0 && `${stale} stale`,
  ].filter(Boolean).join(" · ");
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/7 bg-bg-elev-2 px-3 py-1.5">
      <button type="button" onClick={onUnfold} aria-expanded={false} title="Unfold this team" className="flex min-w-0 items-center gap-2 text-left">
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="shrink-0 text-zinc-400"><path d="M3.5 2l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
        <span className="truncate font-display text-[13px] font-semibold text-white">{team.name}</span>
        <span className="font-mono text-[11px] tabular-nums text-zinc-400">{`${team.members.length}/${TEAM_MAX_MEMBERS}`}</span>
      </button>
      <div className="flex items-center gap-1">
        {team.members.map((m) => {
          const h = heroes.get(m.heroUid);
          return h
            ? <CharacterPortrait key={m.heroUid} charId={h.displayCharId} name={h.name} cls={h.cls} element={h.element} size={26} />
            : <div key={m.heroUid} className="h-[26px] w-[26px] rounded-md border border-dashed border-white/12" />;
        })}
      </div>
      <span className={cx("text-[11px]", stale > 0 ? "text-amber-200" : solving >= 0 ? "text-cyan-200" : "text-zinc-400")}>{summary}</span>
      <div className="ml-auto flex items-center gap-1.5">
        <TeamActions team={team} inventory={inventory} game={game} nameOf={nameOf} building={building} buildBlocked={buildBlocked} onAddToWorklist={onAddToWorklist} onBuild={onBuild} onCancelBuild={onCancelBuild} showSkipped={false} />
      </div>
    </div>
  );
}

/** "Move to…": the modes and bosses as one picker, by mode. */
function MoveToPicker({ team, targets, onMoveTo }: { team: Team; targets: readonly MoveTarget[]; onMoveTo: (place: TeamPlace) => void }) {
  const groups = [...new Set(targets.map((t) => t.group))];
  const current = targets.findIndex((t) => samePlace(t.place, team.place));
  return (
    <label className="relative inline-flex h-7 items-center rounded-md border border-white/8 bg-white/3 px-2 text-[11px] text-zinc-300 hover:bg-white/6" title="Move this team to another mode or boss">
      Move to…
      <select
        aria-label="Move this team to"
        value=""
        disabled={targets.length === 0}
        onChange={(e) => { const t = targets[Number(e.target.value)]; if (t) onMoveTo(t.place); }}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        <option value="" disabled>Move to…</option>
        {groups.map((g) => (
          <optgroup key={g} label={g}>
            {targets.map((t, i) => (t.group === g ? <option key={i} value={i} disabled={i === current}>{t.label}</option> : null))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

function TeamCard({
  team, game, inventory, heroes, roster, pieceByUid, onRename, onDelete, onAddMember, onRemoveMember, onMoveMember, onSetTeamCrit, onSetRule, onOptimize, onAddToWorklist,
  building, buildBlocked, noBuildReasons, onBuild, onCancelBuild, foldable = false, onFold, moveTargets: targets = [], onMoveTo,
}: {
  /** Compact: a ⌄ folds the card back to its line. */
  foldable?: boolean;
  onFold?: () => void;
  /** "Move to…" destinations; the picker is hidden without `onMoveTo`. */
  moveTargets?: readonly MoveTarget[];
  onMoveTo?: (place: TeamPlace) => void;
  team: Team;
  game: GameData | null;
  inventory: Inventory;
  heroes: ReadonlyMap<string, HeroView>;
  roster: Character[];
  pieceByUid: ReadonlyMap<string, GearPiece>;
  /** False when the name is refused. */
  onRename: (name: string) => boolean;
  onDelete: () => void;
  onAddMember: (heroUid: string) => void;
  onRemoveMember: (heroUid: string) => void;
  onMoveMember: (heroUid: string, to: number) => void;
  /** The crit chance the rest of the fight brings a member (0 = none). */
  onSetTeamCrit: (heroUid: string, value: number) => void;
  /** How « Build team » picks a member's build (null = their class's default). */
  onSetRule: (heroUid: string, rule: PickRule | null) => void;
  onOptimize: (heroUid: string) => void;
  onAddToWorklist?: (teamName: string, entries: WorklistEntry[]) => void;
  /** This team's "Build team" pass, null when it isn't being built. */
  building: TeamBuildState | null;
  /** Why "Build team" is greyed out, null when it can run. */
  buildBlocked: string | null;
  noBuildReasons: Readonly<Record<string, string>>;
  onBuild?: () => void;
  onCancelBuild?: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const dragged = useRef<string | null>(null);
  const memberUids = useMemo(() => new Set(team.members.map((m) => m.heroUid)), [team.members]);
  const full = team.members.length >= TEAM_MAX_MEMBERS;
  const nameOf = (uid: string) => heroes.get(uid)?.name ?? "Unknown hero";
  const valid = draft != null ? validTeamName(draft) : null;
  const submitRename = () => { if (draft != null && onRename(draft)) setDraft(null); };

  return (
    // No backdrop-filter on the card: it would make it a stacking context, and
    // the HeroPicker list (z-30) would then slide under the next card.
    <section className="relative flex flex-col gap-2.5 rounded-xl border border-white/7 bg-bg-elev-2 px-3 py-2.5">
      <header className="flex flex-wrap items-center gap-2">
        {foldable && (
          <button type="button" onClick={onFold} aria-label="Fold this team" title="Fold to one line" className="grid h-6 w-6 place-items-center rounded-md text-zinc-400 hover:bg-white/6 hover:text-zinc-200">
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden><path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
          </button>
        )}
        {draft != null ? (
          <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); submitRename(); }}>
            <input
              autoFocus
              value={draft}
              maxLength={TEAM_NAME_MAX}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") setDraft(null); }}
              aria-label="Team name"
              className="h-7 w-64 rounded-md border border-white/8 bg-black/30 px-1.5 text-[12px] text-white focus:border-cyan-400/40 focus:outline-none"
            />
            <button type="submit" disabled={!valid} className="inline-flex h-7 items-center rounded-md border border-cyan-400/40 bg-cyan-500/15 px-2 text-[11px] text-cyan-100 hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-40">Save</button>
            <button type="button" onClick={() => setDraft(null)} className="px-1 text-[11px] text-zinc-400 hover:text-zinc-200">Cancel</button>
          </form>
        ) : (
          <>
            <span className="font-display text-[13px] font-semibold text-white">{team.name}</span>
            <button type="button" onClick={() => setDraft(team.name)} title={`Rename (${TEAM_NAME_MAX} characters max)`} className="text-[11px] text-zinc-400 hover:text-zinc-200">Rename</button>
          </>
        )}
        <span className="font-mono text-[11px] tabular-nums text-zinc-400">{`${team.members.length}/${TEAM_MAX_MEMBERS}`}</span>
        {onMoveTo && <MoveToPicker team={team} targets={targets} onMoveTo={onMoveTo} />}
        <div className="ml-auto flex items-center gap-1.5">
          <TeamActions team={team} inventory={inventory} game={game} nameOf={nameOf} building={building} buildBlocked={buildBlocked} onAddToWorklist={onAddToWorklist} onBuild={onBuild} onCancelBuild={onCancelBuild} showSkipped />
          <button
            type="button"
            onClick={() => { if (confirmDelete) onDelete(); else setConfirmDelete(true); }}
            onBlur={() => setConfirmDelete(false)}
            title={confirmDelete ? "Click again to delete this team" : "Delete this team (its members' filters and builds go with it)"}
            className={cx(
              "inline-flex h-7 items-center rounded-md border px-2 text-[11px] transition-colors",
              confirmDelete ? "border-rose-400/50 bg-rose-500/15 text-rose-200" : "border-white/8 bg-white/3 text-zinc-400 hover:text-rose-300",
            )}
          >{confirmDelete ? "Delete team?" : "Delete team"}</button>
        </div>
      </header>

      <div className="flex flex-col gap-1.5">
        {team.members.length === 0 && <span className="text-[11.5px] italic text-zinc-400">No hero yet — add the heroes of this fight, in the order you want them built.</span>}
        {team.members.map((m, i) => (
          <MemberRow
            key={m.heroUid}
            member={m}
            index={i}
            count={team.members.length}
            hero={heroes.get(m.heroUid) ?? null}
            staleness={buildStaleness(team, m.heroUid, pieceByUid)}
            nameOf={nameOf}
            positionOf={(uid) => team.members.findIndex((x) => x.heroUid === uid) + 1}
            game={game}
            pieceByUid={pieceByUid}
            dragOver={dragOver === i}
            onDragStart={() => { dragged.current = m.heroUid; }}
            onDragOver={() => setDragOver(i)}
            onDragLeave={() => setDragOver((d) => (d === i ? null : d))}
            onDrop={() => {
              setDragOver(null);
              const uid = dragged.current;
              dragged.current = null;
              if (uid) onMoveMember(uid, i);
            }}
            onMove={(to) => onMoveMember(m.heroUid, to)}
            onOptimize={() => onOptimize(m.heroUid)}
            onRemove={() => onRemoveMember(m.heroUid)}
            onSetTeamCrit={(v) => onSetTeamCrit(m.heroUid, v)}
            onSetRule={(rule) => onSetRule(m.heroUid, rule)}
            solving={building?.heroUid === m.heroUid}
            noBuildReason={noBuildReasons[m.heroUid] ?? null}
          />
        ))}
      </div>

      <div className="flex items-center gap-2">
        <span className="text-[11px] uppercase tracking-wider text-zinc-400">+ Add hero</span>
        <div className="w-56" title={full ? `A team holds ${TEAM_MAX_MEMBERS} heroes at most` : undefined}>
          {full ? (
            <div className="rounded-md border border-white/6 bg-black/20 px-2 py-1 text-[11.5px] italic text-white/45">{`Team full (${TEAM_MAX_MEMBERS} heroes)`}</div>
          ) : (
            <HeroPicker mode="single" heroes={roster} game={game} value={null} onChange={(uid) => { if (uid) onAddMember(uid); }} disabledUids={memberUids} disabledTitle="Already in this team" />
          )}
        </div>
      </div>
    </section>
  );
}

function MemberRow({
  member, index, count, hero, staleness, nameOf, positionOf, game, pieceByUid, dragOver, onDragStart, onDragOver, onDragLeave, onDrop, onMove, onOptimize, onRemove, onSetTeamCrit, onSetRule,
  solving = false, noBuildReason = null,
}: {
  member: TeamMember;
  index: number;
  count: number;
  hero: HeroView | null;
  staleness: BuildStaleness | null;
  nameOf: (uid: string) => string;
  positionOf: (uid: string) => number;
  game: GameData | null;
  pieceByUid: ReadonlyMap<string, GearPiece>;
  dragOver: boolean;
  onDragStart: () => void;
  onDragOver: () => void;
  onDragLeave: () => void;
  onDrop: () => void;
  onMove: (to: number) => void;
  onOptimize: () => void;
  onRemove: () => void;
  onSetTeamCrit: (value: number) => void;
  onSetRule: (rule: PickRule | null) => void;
  /** "Build team" is solving this member now. */
  solving?: boolean;
  /** Why the last "Build team" found no build for them (shown while they
   *  have none). */
  noBuildReason?: string | null;
}) {
  const build = member.build;
  const slotsMissing = build ? lineupBuildMissing(build) : 0;
  const stale = staleness?.stale ?? false;
  const takenBy = new Map(staleness?.taken.map((t) => [t.pieceUid, t.byHeroUid]) ?? []);
  const missing = new Set(staleness?.missing ?? []);
  const reasons = staleness ? [
    staleness.missing.length > 0 && `${staleness.missing.length} piece${staleness.missing.length === 1 ? " is" : "s are"} no longer in your inventory`,
    ...[...new Set(staleness.taken.map((t) => t.byHeroUid))].map((by) => {
      const n = staleness.taken.filter((t) => t.byHeroUid === by).length;
      return `${n} piece${n === 1 ? "" : "s"} taken by ${nameOf(by)} (member ${positionOf(by)})`;
    }),
    ...[...new Set(staleness.talismanMainTaken.map((t) => t.byHeroUid))].map((by) => `same talisman main stat as ${nameOf(by)} (member ${positionOf(by)})`),
  ].filter((s): s is string => !!s) : [];
  // The Talisman whose main stat an earlier member's Talisman carries.
  const mainTakenBy = staleness?.talismanMainTaken[0]?.byHeroUid ?? null;
  const arrow = "grid h-5 w-5 place-items-center rounded border border-white/8 bg-white/3 text-[9px] text-zinc-300 hover:bg-white/6 disabled:cursor-not-allowed disabled:opacity-30";

  return (
    <div
      className={cx(
        "relative flex flex-wrap items-center gap-3 rounded-lg border bg-black/20 px-2 py-1.5",
        dragOver ? "border-cyan-400/60" : solving ? "border-cyan-400/45" : stale ? "border-amber-400/35" : "border-white/6",
      )}
      onDragOver={(e) => { e.preventDefault(); onDragOver(); }}
      onDragLeave={onDragLeave}
      onDrop={(e) => { e.preventDefault(); onDrop(); }}
    >
      <div className="flex shrink-0 items-center gap-1.5">
        <span
          draggable
          onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; onDragStart(); }}
          className="cursor-grab select-none text-[13px] text-zinc-400 hover:text-zinc-200"
          title="Drag to reorder — the members are built in this order"
          aria-hidden
        >⠿</span>
        <span className="w-4 text-center font-mono text-[12px] tabular-nums text-zinc-300">{index + 1}</span>
        <div className="flex flex-col gap-0.5">
          <button type="button" className={arrow} disabled={index === 0} onClick={() => onMove(index - 1)} aria-label="Move up" title="Move up">▲</button>
          <button type="button" className={arrow} disabled={index === count - 1} onClick={() => onMove(index + 1)} aria-label="Move down" title="Move down">▼</button>
        </div>
      </div>
      <div className="flex w-44 shrink-0 items-center gap-2">
        {hero ? <CharacterPortrait charId={hero.displayCharId} name={hero.name} cls={hero.cls} element={hero.element} size={32} /> : <div className="h-8 w-8 rounded-md border border-dashed border-white/12" />}
        <span className="truncate text-[12px] font-medium text-white">{hero?.name ?? "Not in the roster"}</span>
      </div>
      {solving && <span className="shrink-0 animate-pulse text-[10.5px] uppercase tracking-wider text-cyan-300/80">Solving…</span>}

      {build ? (
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
          <GearGrid gap="gap-1" cell={(designSlot) => {
              const slot = toEngineSlot(designSlot);
              // The Chaos reactor / module: the build's `chaosUids`, by slot.
              const uid = isChaosSlot(slot)
                ? build.chaosUids?.find((u) => pieceByUid.get(u)?.slot === slot) ?? ""
                : buildSlotUid(build.pieceUids, slot);
              const piece = uid ? pieceByUid.get(uid) ?? null : null;
              const ui = piece ? toUiPiece(piece, game) : null;
              const tile = <SlotMini slot={designSlot} piece={ui?.iconPiece ?? null} size={36} />;
              const flag = missing.has(uid) ? "missing" : takenBy.has(uid) ? "taken" : mainTakenBy && piece?.slot === "ooparts" ? "mainTaken" : null;
              return (
                <div
                  key={designSlot}
                  className={cx("rounded-md", flag === "missing" && "ring-1 ring-rose-400/60", (flag === "taken" || flag === "mainTaken") && "ring-1 ring-amber-400/60")}
                  title={flag === "missing" ? "No longer in your inventory" : flag === "taken" ? `Taken by ${nameOf(takenBy.get(uid)!)}` : flag === "mainTaken" ? `Same main stat as ${nameOf(mainTakenBy!)}'s Talisman — a Talisman's main stat doesn't stack in a team` : undefined}
                >
                  {ui ? <RichTooltip placement="right" className="cursor-help" content={<GearCardBody piece={ui} game={game} effects="card" inTooltip />}>{tile}</RichTooltip> : tile}
                </div>
              );
          }} />
          <div className="flex flex-col text-[11px] leading-tight">
            <span className="font-mono tabular-nums text-white">{build.cp != null ? `${num(Math.round(build.cp))} CP` : "CP —"}</span>
            <span className="text-zinc-400">{build.fromLineup ? "Saved lineup" : build.mode === "cp" ? "Solve CP" : "Solve Score"}</span>
          </div>
          {slotsMissing > 0 && (
            <span className="rounded border border-amber-400/40 bg-amber-500/12 px-1.5 py-0.5 text-[10.5px] text-amber-100" title="The game's save has no piece for these slots: the Worklist leaves what the hero wears there">
              {`${slotsMissing} slot${slotsMissing === 1 ? "" : "s"} missing`}
            </span>
          )}
          {stale && (
            <span className="rounded border border-amber-400/40 bg-amber-500/12 px-1.5 py-0.5 text-[10.5px] text-amber-100" title="A stale build stays shown but isn't sent to the Worklist — Optimize → again to rebuild it">
              <b className="font-semibold uppercase tracking-wider">Stale</b>{` — ${reasons.join(" · ")}`}
            </span>
          )}
        </div>
      ) : noBuildReason ? (
        <span className="min-w-0 flex-1 text-[11.5px] text-amber-200/85"><b className="font-semibold">No build</b>{` — ${noBuildReason}`}</span>
      ) : (
        <span className="min-w-0 flex-1 text-[11.5px] italic text-zinc-400">No build yet — Optimize →, then Use for team on a result.</span>
      )}

      <div className="flex shrink-0 items-center gap-1.5">
        <RulePicker
          rule={member.rule ?? null}
          fallback={defaultRuleOfClass(hero?.cls)}
          onChange={onSetRule}
          label="How Build team picks this member's build"
          title="How Build team picks this member's build among the results: the best Damage, DPS, EHP or EHP × SPD, or the first by Score. By default, the one of the hero's class."
        />
        <label
          className="inline-flex h-7 items-center gap-1 rounded-md border border-white/8 bg-black/25 px-1.5 text-[11px] text-zinc-300"
          title="Crit chance the rest of the fight brings this member (another member's skill…), counted on top of the team's Talismans and passives, which are already in: the Optimizer aims for 100% minus this, and the damage counts it"
        >
          <span>CHC from team +</span>
          <input
            type="number"
            min={0}
            max={100}
            step={1}
            inputMode="numeric"
            value={member.teamCritRate ?? ""}
            placeholder="0"
            onChange={(e) => onSetTeamCrit(e.target.value === "" ? 0 : Number(e.target.value))}
            aria-label="Crit chance from the team, in %"
            className="w-9 bg-transparent text-right font-mono text-[11px] tabular-nums text-white placeholder:text-zinc-500 focus:outline-none"
          />
          <span>%</span>
        </label>
        <button
          type="button"
          onClick={onOptimize}
          disabled={!hero}
          title="Open the Optimizer on this member, with their filters for this team"
          className="inline-flex h-7 items-center rounded-md border border-cyan-400/40 bg-cyan-500/15 px-2.5 text-[11.5px] text-cyan-100 hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-40"
        >Optimize →</button>
        <button
          type="button"
          onClick={onRemove}
          title="Remove from this team (their filters and build for it go with them)"
          className="inline-flex h-7 items-center rounded-md border border-white/8 bg-white/3 px-2 text-[11px] text-zinc-400 transition-colors hover:text-rose-300"
        >Remove</button>
      </div>
    </div>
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
