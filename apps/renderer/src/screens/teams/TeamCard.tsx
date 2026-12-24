/**
 * One team of the Teams tab: its card (`TeamCard`), its compact line
 * (`TeamLine`) and a member's row (`MemberRow`), which the World Boss plan
 * uses too. See `TeamsScreen.tsx`.
 */
import { useMemo, useRef, useState, type ReactNode } from "react";
import type { Character, GameData, GearPiece, Inventory } from "@gear-solver/core";
import { isChaosSlot } from "@gear-solver/core";
import { SlotMini } from "../../design/EquipmentIcon.js";
import { GearCardBody } from "../../design/GearCard.js";
import { RichTooltip } from "../../design/RichTooltip.js";
import { HeroPicker } from "../../design/HeroPicker.js";
import { cx } from "../../design/cx.js";
import { toUiPiece } from "../../design/adapter.js";
import { toEngineSlot } from "../../design/tokens.js";
import { GearGrid } from "../../design/GearGrid.js";
import { buildSlotUid } from "../../lib/solver/buildSlots.js";
import type { WorklistEntry } from "../../lib/storage/worklist.js";
import { buildStaleness, TEAM_MAX_MEMBERS, TEAM_NAME_MAX, validTeamName, type BuildStaleness, type LooseGems, type Team, type TeamMember, type TeamOutside } from "../../lib/teams/teams.js";
import { samePlace, type MoveTarget, type TeamPlace } from "../../lib/teams/teamModes.js";
import { teamWorklistFor, type TeamWorklist } from "../../lib/teams/teamWorklist.js";
import type { TeamBuildState } from "./useTeamBuild.js";
import { lineupBuildMissing } from "../../lib/teams/gameTeams.js";
import { playedOf } from "../../lib/teams/riftPlayed.js";
import { usesText, type HeroUses } from "../../lib/teams/riftUses.js";
import { RiftHero } from "./RiftHero.js";
import { defaultRuleOfClass, type PickRule } from "../../lib/solver/pickRule.js";
import { RulePicker } from "../../design/RulePicker.js";
import { num } from "../../lib/format.js";

export interface HeroView {
  name: string;
  displayCharId: number;
  cls: string | null;
  element: string | null;
}

export const newId = () => crypto.randomUUID();

/** What the rest of a World Boss plan keeps from a member (`planOutside`). */
export type OutsideOf = (heroUid: string) => TeamOutside | undefined;

/** What "+ Worklist" would push now, and the members it leaves out. */
export function worklistPlanOf(team: Team, inventory: Inventory, game: GameData | null, nameOf: (uid: string) => string, loose?: LooseGems): { plan: TeamWorklist; skipped: string[] } {
  const plan = teamWorklistFor(team, inventory, game, () => "", 0, undefined, loose);
  const skipped = [
    plan.stale.length > 0 && `${plan.stale.length} stale (${plan.stale.map(nameOf).join(", ")})`,
    plan.noBuild.length > 0 && `${plan.noBuild.length} without a build (${plan.noBuild.map(nameOf).join(", ")})`,
    plan.unchanged.length > 0 && `${plan.unchanged.length} already wearing it (${plan.unchanged.map(nameOf).join(", ")})`,
    plan.notInRoster.length > 0 && `${plan.notInRoster.length} no longer in the roster`,
  ].filter((s): s is string => !!s);
  return { plan, skipped };
}

/** « Played » / « Won » on a team kept from the Chaos Rift. */
function PlayedBadge({ team }: { team: Team }) {
  const played = playedOf(team);
  if (!played) return null;
  return (
    <span
      title={`${played.won ? "Won" : "Played"} in the Chaos Rift, last on ${new Date(played.at).toLocaleString()}. Kept with the gear its heroes wore when Gear Solver read the fight.`}
      className={cx("rounded-full border px-1.5 text-[10.5px]", played.won ? "border-emerald-400/40 bg-emerald-500/12 text-emerald-200" : "border-white/12 bg-white/5 text-zinc-300")}
    >{played.won ? "Won" : "Played"}</span>
  );
}

/** "Build team" / Cancel and "+ Worklist" — the card's header and the
 *  compact line share them. */
function TeamActions({ loose, team, inventory, game, nameOf, building, buildBlocked, blocked = null, onAddToWorklist, onBuild, onCancelBuild, showSkipped }: {
  /** The inventory's stacks, its loose gems among them (`buildStaleness`). */
  loose?: LooseGems;
  /** Why "+ Worklist" waits (a team not saved), null when it doesn't. */
  blocked?: string | null;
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
  const { plan, skipped } = useMemo(() => worklistPlanOf(team, inventory, game, nameOf, loose), [team, inventory, game, nameOf, loose]);
  const queue = () => {
    if (!onAddToWorklist) return;
    const fresh = teamWorklistFor(team, inventory, game, newId, Date.now(), undefined, loose);
    if (fresh.entries.length > 0) onAddToWorklist(team.name, fresh.entries);
  };
  return (
    <>
      {building ? (
        <button
          type="button"
          onClick={onCancelBuild}
          disabled={building.stopping || !onCancelBuild}
          title="Stop now — the builds retained so far stay, the member being solved and those not reached keep their previous build"
          className="inline-flex h-7 items-center rounded-md border border-rose-400/40 bg-rose-500/12 px-2.5 text-[11.5px] text-rose-100 hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-60"
        >{building.stopping ? "Stopping…" : "Cancel"}</button>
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
        disabled={plan.entries.length === 0 || !onAddToWorklist || blocked != null}
        title={blocked ?? `Queue one Worklist entry per member with a build that isn't stale — each replaces the entry its hero already has.${skipped.length > 0 ? ` Left out: ${skipped.join(" · ")}.` : ""}`}
        className="inline-flex h-7 items-center rounded-md border border-white/8 bg-white/3 px-2.5 text-[11.5px] font-medium text-white transition-colors hover:bg-white/6 disabled:cursor-not-allowed disabled:text-white/45 disabled:hover:bg-white/3"
      >{`+ Worklist${plan.entries.length > 0 ? ` (${plan.entries.length})` : ""}`}</button>
    </>
  );
}

/** A team on one line (Compact): name, members, how many are built / stale,
 *  Build team and + Worklist; a click on the name unfolds it. */
export function TeamLine({ team, game, inventory, heroes, pieceByUid, building, buildBlocked, blocked = null, onAddToWorklist, onBuild, onCancelBuild, onUnfold, uses = null, loose }: {
  /** The inventory's stacks, its loose gems among them (`buildStaleness`). */
  loose?: LooseGems;
  blocked?: string | null;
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
  uses?: HeroUses | null;
}) {
  const nameOf = (uid: string) => heroes.get(uid)?.name ?? "Unknown hero";
  const built = team.members.filter((m) => m.build).length;
  const stale = team.members.filter((m) => buildStaleness(team, m.heroUid, pieceByUid, undefined, loose)?.stale).length;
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
        <PlayedBadge team={team} />
        <span className="font-mono text-[11px] tabular-nums text-zinc-400">{`${team.members.length}/${TEAM_MAX_MEMBERS}`}</span>
      </button>
      <div className="flex items-center gap-1">
        {team.members.map((m) => {
          const h = heroes.get(m.heroUid);
          return h
            ? <RiftHero key={m.heroUid} uid={m.heroUid} uses={uses} charId={h.displayCharId} name={h.name} cls={h.cls} element={h.element} size={26} />
            : <div key={m.heroUid} className="h-[26px] w-[26px] rounded-md border border-dashed border-white/12" />;
        })}
      </div>
      <span className={cx("text-[11px]", stale > 0 ? "text-amber-200" : solving >= 0 ? "text-cyan-200" : "text-zinc-400")}>{summary}</span>
      <div className="ml-auto flex items-center gap-1.5">
        <TeamActions loose={loose} team={team} inventory={inventory} game={game} nameOf={nameOf} building={building} buildBlocked={buildBlocked} blocked={blocked} onAddToWorklist={onAddToWorklist} onBuild={onBuild} onCancelBuild={onCancelBuild} showSkipped={false} />
      </div>
    </div>
  );
}

/** "Move to…": the modes and bosses as one picker, by mode. */
function MoveToPicker({ team, targets, refusal, onMoveTo }: { team: Team; targets: readonly MoveTarget[]; refusal?: (place: TeamPlace) => string | null; onMoveTo: (place: TeamPlace) => void }) {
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
            {targets.map((t, i) => {
              if (t.group !== g) return null;
              const why = i === current ? null : refusal?.(t.place);
              return <option key={i} value={i} disabled={i === current || !!why}>{why ? `${t.label} (${why})` : t.label}</option>;
            })}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

export function TeamCard({
  team, game, inventory, heroes, roster, pieceByUid, onRename, onDelete, onAddMember, onRemoveMember, onMoveMember, onSetTeamCrit, onSetRule, onOptimize, onAddToWorklist,
  building, buildBlocked, noBuildReasons, onBuild, onCancelBuild, foldable = false, onFold, moveTargets: targets = [], moveRefusal, onMoveTo, banner, blocked = null, uses = null, loose,
}: {
  /** The inventory's stacks, its loose gems among them (`buildStaleness`). */
  loose?: LooseGems;
  /** A Chaos Rift team: the waves each hero won in the Rift in progress. */
  uses?: HeroUses | null;
  /** Under the header: what the team waits for (a draft's bar). */
  banner?: ReactNode;
  /** Why Optimize and "+ Worklist" wait, null when they don't. */
  blocked?: string | null;
  /** Why a "Move to…" destination refuses the team, null when it doesn't. */
  moveRefusal?: (place: TeamPlace) => string | null;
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
            <PlayedBadge team={team} />
            <button type="button" onClick={() => setDraft(team.name)} title={`Rename (${TEAM_NAME_MAX} characters max)`} className="text-[11px] text-zinc-400 hover:text-zinc-200">Rename</button>
          </>
        )}
        <span className="font-mono text-[11px] tabular-nums text-zinc-400">{`${team.members.length}/${TEAM_MAX_MEMBERS}`}</span>
        {onMoveTo && <MoveToPicker team={team} targets={targets} refusal={moveRefusal} onMoveTo={onMoveTo} />}
        <div className="ml-auto flex items-center gap-1.5">
          <TeamActions loose={loose} team={team} inventory={inventory} game={game} nameOf={nameOf} building={building} buildBlocked={buildBlocked} blocked={blocked} onAddToWorklist={onAddToWorklist} onBuild={onBuild} onCancelBuild={onCancelBuild} showSkipped />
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
      {banner}

      <div className="flex flex-col gap-1.5">
        {team.members.length === 0 && <span className="text-[11.5px] italic text-zinc-400">No hero yet — add the heroes of this fight, in the order you want them built.</span>}
        {team.members.map((m, i) => (
          <MemberRow
            key={m.heroUid}
            member={m}
            index={i}
            count={team.members.length}
            hero={heroes.get(m.heroUid) ?? null}
            staleness={buildStaleness(team, m.heroUid, pieceByUid, undefined, loose)}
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
            blocked={blocked}
            uses={uses}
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
            <HeroPicker mode="single" heroes={roster} game={game} value={null} onChange={(uid) => { if (uid) onAddMember(uid); }} disabledUids={memberUids} disabledTitle="Already in this team" noteOf={uses ? (uid) => ({ text: usesText(uses, uid), crossed: uses.of(uid) >= uses.max }) : undefined} />
          )}
        </div>
      </div>
    </section>
  );
}

export function MemberRow({
  member, index, count, hero, staleness, nameOf, positionOf, game, pieceByUid, dragOver, onDragStart, onDragOver, onDragLeave, onDrop, onMove, onOptimize, onRemove, onSetTeamCrit, onSetRule,
  solving = false, noBuildReason = null, lead, tag, idle, blocked = null, uses = null,
}: {
  /** A World Boss plan: the member's team, after the order's buttons. */
  tag?: ReactNode;
  uses?: HeroUses | null;
  /** Why "Optimize →" waits, null when it doesn't. */
  blocked?: string | null;
  /** A World Boss supporter: their position in place of the order's buttons,
   *  and nothing about the fight. */
  lead?: ReactNode;
  /** What to say without a build. */
  idle?: ReactNode;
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
      return `${n} piece${n === 1 ? "" : "s"} taken by ${nameOf(by)}${positionOf(by) > 0 ? ` (member ${positionOf(by)})` : ""}`;
    }),
    ...[...new Set(staleness.talismanMainTaken.map((t) => t.byHeroUid))].map((by) => `same talisman main stat as ${nameOf(by)} (member ${positionOf(by)})`),
    ...[...new Set(staleness.gemsTaken?.map((t) => t.byHeroUid))].map((by) => `gems already used by ${nameOf(by)}${positionOf(by) > 0 ? ` (member ${positionOf(by)})` : ""}`),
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
      {lead ?? <div className="flex shrink-0 items-center gap-1.5">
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
      </div>}
      {tag}
      <div className="flex w-44 shrink-0 items-center gap-2">
        {hero ? <RiftHero uid={member.heroUid} uses={uses} charId={hero.displayCharId} name={hero.name} cls={hero.cls} element={hero.element} size={32} /> : <div className="h-8 w-8 rounded-md border border-dashed border-white/12" />}
        <span className="truncate text-[12px] font-medium text-white">{hero?.name ?? "Not in the roster"}</span>
      </div>
      {solving && <span className="shrink-0 animate-pulse text-[10.5px] uppercase tracking-wider text-cyan-300/80">Solving…</span>}

      {build ? (
        <div className="flex min-w-70 flex-1 flex-wrap items-center gap-3">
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
            <span className="text-zinc-400">{build.fromLineup ? "Saved lineup" : build.worn ? "Worn at import" : build.mode === "cp" ? "Solve CP" : "Solve Score"}{build.noGems && ", no gems"}</span>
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
        <span className="min-w-0 flex-1 text-[11.5px] text-amber-200/85"><b className="font-semibold">No build</b>{` — ${noBuildReason}`}{idle && <span className="block text-zinc-400">{idle}</span>}</span>
      ) : (
        <span className="min-w-0 flex-1 text-[11.5px] italic text-zinc-400">{idle ?? "No build yet — Optimize →, then Use for team on a result."}</span>
      )}

      <div className="flex shrink-0 items-center gap-1.5">
        {!lead && <><RulePicker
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
        </label></>}
        <button
          type="button"
          onClick={onOptimize}
          disabled={!hero || blocked != null}
          title={blocked ?? "Open the Optimizer on this member, with their filters for this team"}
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
