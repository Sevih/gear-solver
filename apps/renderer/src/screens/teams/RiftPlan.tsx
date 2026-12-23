/**
 * Teams › Chaos Rift — the Rift plan (sevih, 22/12): the five fights the game
 * drew, wave by wave, with the user's teams under each boss. One team per
 * wave; a hero plays at most two waves of one Rift, so the heroes of the plan
 * are counted, and « Suggest » goes through the plans that keep the limit. The
 * Depths have their own tab, only when they are open. The other bosses of the
 * mode are greyed in the grid below (`children`).
 */
import { useMemo, useState, type ReactNode } from "react";
import type { ChaosRiftFight, ChaosRiftTable, GameData, RiftKind, RiftState } from "@gear-solver/core";
import { usePersistedState } from "../../hooks/usePersistedState.js";
import { cx } from "../../design/cx.js";
import type { DesignRarity } from "../../design/tokens.js";
import { CyanButton, GhostButton } from "../../design/Shell.js";
import { CharacterPortrait, raritySlotBg, SlotIcon } from "../../design/EquipmentIcon.js";
import { itemLabel } from "../../data.js";
import type { ModeView } from "../../lib/teams/teamModes.js";
import { TEAM_MAX_MEMBERS, type Team } from "../../lib/teams/teams.js";
import {
  atTier, depthsOpen, entriesLeft, heroWaves, missingNeeds, overusedIn, parseRiftPlans, pickedTeams, suggestPlans, wavesOf, waveStatus,
  type RiftPlan as Plan, type RiftPlans, type WaveStatus,
} from "../../lib/teams/riftPlan.js";
import { PlaceArt } from "./TeamsModes.js";
import { num } from "../../lib/format.js";

const CODEC = { deserialize: parseRiftPlans };
const KIND_NAME: Record<RiftKind, string> = { rift: "Rift", depths: "Depths" };
const STATUS_NAME: Record<WaveStatus, string> = { cleared: "Cleared", now: "You are here", next: "To come" };
const STATUS_TONE: Record<WaveStatus, string> = {
  cleared: "border-emerald-400/35 text-emerald-200", now: "border-violet-300/60 bg-violet-400/20 text-violet-50", next: "border-white/12 text-zinc-400",
};
const elementName = (e: string) => e.replace(/^CET_/, "").toLowerCase().replace(/^./, (c) => c.toUpperCase());

interface Hero { name: string; displayCharId: number; cls: string | null; element: string | null }

interface RiftPlanProps {
  table: ChaosRiftTable;
  state: RiftState | null;
  mode: ModeView;
  game: GameData;
  heroes: ReadonlyMap<string, Hero>;
  now: number;
  /** The teams placed at a boss of the mode. */
  teamsOf: (boss: string) => readonly Team[];
  onOpenBoss: (boss: string) => void;
  /** The mode's boss cards, given the bosses of the draw (null: none known). */
  children: (drawn: ReadonlySet<string> | null) => ReactNode;
}

export function RiftPlan({ table, state, mode, game, heroes, now, teamsOf, onOpenBoss, children }: RiftPlanProps) {
  const [plans, setPlans] = usePersistedState<RiftPlans>("gs.teams.rift", {}, CODEC);
  const [tab, setTab] = useState<RiftKind | null>(null);
  const [nothing, setNothing] = useState(false);
  const depths = !!state && depthsOpen(table, state);
  const kind: RiftKind = (depths ? tab ?? state.run?.kind : null) ?? "rift";
  const draw = state?.draws[kind];
  const waves = useMemo(() => wavesOf(table, draw?.group), [table, draw?.group]);
  const tabs = depths && (
    <div role="group" aria-label="Rift or Depths" className="flex h-7 items-center gap-0.5 rounded-lg border border-white/10 bg-white/4 p-0.5">
      {(["rift", "depths"] as const).map((k) => (
        <button key={k} type="button" aria-pressed={k === kind} onClick={() => setTab(k)} className={cx("h-full rounded px-3 text-[11.5px]", k === kind ? "bg-cyan-400/18 text-cyan-100" : "text-zinc-400 hover:text-zinc-200")}>{KIND_NAME[k]}</button>
      ))}
    </div>
  );
  if (!state || !draw || waves.length === 0) {
    return (
      <>
        <Frame>
          {tabs && <div className="flex">{tabs}</div>}
          <p className="text-[11.5px] text-zinc-400">
            {!draw
              ? "The bosses of your current Rift show here once the capture plugin is up to date (Settings › Setup) and the game has reached the lobby."
              : "The game data doesn't have this Rift's bosses yet: update it in Settings › Data."}
          </p>
        </Frame>
        {children(null)}
      </>
    );
  }

  const run = state.run?.kind === kind ? state.run : null;
  const stored = plans[kind];
  const plan: Plan = stored?.group === draw.group ? stored : { group: draw.group, picks: {} };
  const tier = plan.tier ?? run?.tier ?? Math.max(1, draw.highest);
  const save = (next: Partial<Plan>) => { setNothing(false); setPlans((cur) => ({ ...cur, [kind]: { ...plan, ...next } })); };
  const elementOf = (uid: string) => heroes.get(uid)?.element ?? null;
  // A team without the heroes its boss asks for can't enter: never picked.
  const picked = pickedTeams(waves, plan.picks, (b) => teamsOf(b).filter((t) => missingNeeds(table, b, t, elementOf).length === 0));
  const played = heroWaves(picked);
  const lastWave = waves[waves.length - 1]!.wave;
  const nameOf = (uid: string) => heroes.get(uid)?.name ?? "Unknown hero";
  const suggest = () => {
    const found = suggestPlans(table, waves, teamsOf, elementOf, (uid) => heroes.has(uid));
    if (found.length === 0) { setNothing(true); return; }
    const key = (p: Plan["picks"]) => waves.map((w) => `${p[w.wave]?.boss ?? ""}:${p[w.wave]?.team ?? ""}`).join("|");
    // Clicked again, the next one.
    save({ picks: found[(found.findIndex((p) => key(p) === key(plan.picks)) + 1) % found.length]! });
  };
  const entries = entriesLeft(table, state, now);

  return (
    <>
      <Frame>
        <div className="flex flex-wrap items-center gap-2.5">
          <h3 className="font-display text-[14px] font-semibold text-white">Rift plan</h3>
          {tabs}
          <span className="text-[11.5px] text-zinc-400">
            {run
              ? run.wave > lastWave ? "Every wave cleared" : `In progress: tier ${run.tier}, wave ${run.wave}`
              : kind === "depths" ? "Open"
              : `${entries.left > 0 ? `${entries.left} entr${entries.left === 1 ? "y" : "ies"} left today` : "No entry left today"}${entries.buy > 0 ? ` · ${entries.buy} more for ${table.entries.price} Ether` : ""}`}
            {!depths && ` · Depths ${Math.min(state.gauge, table.depthsGauge)}/${table.depthsGauge} (1 per wave cleared)`}
          </span>
          <label className="ml-auto flex items-center gap-1.5 text-[11.5px] text-zinc-400">
            Rewards at
            <select value={tier} onChange={(e) => save({ tier: Number(e.target.value) })} aria-label="Tier" className="h-7 rounded-md border border-white/8 bg-bg-elev-2 px-1.5 text-[11.5px] text-white">
              {Object.entries(table.tiers).map(([t, rate]) => <option key={t} value={t}>{`Tier ${t} · ${rate / 10}%`}</option>)}
            </select>
          </label>
          <CyanButton size="sm" onClick={suggest}>Suggest</CyanButton>
          <GhostButton onClick={() => save({ picks: {} })} disabled={Object.keys(plan.picks).length === 0}>Clear</GhostButton>
        </div>
        {nothing && <p className="text-[11.5px] text-amber-200/90">No team can enter one of these fights yet: place teams at these bosses, with the elements they ask for.</p>}

        <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${waves.length}, minmax(230px, 1fr))` }}>
          {waves.map(({ wave, fights }) => {
            const at = run ? waveStatus(wave, run.wave) : null;
            return (
            <section
              key={wave} aria-label={`Wave ${wave}`} aria-current={at === "now" ? "step" : undefined}
              className={cx("flex min-w-0 flex-col gap-2 rounded-lg border p-2", at === "now" ? "border-violet-400/60 bg-violet-500/10" : "border-transparent", at === "cleared" && "opacity-55")}
            >
              <h4 className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-zinc-300">
                {`Wave ${wave}`}{fights.length > 1 && <span className="font-normal normal-case tracking-normal text-zinc-400"> · one of {fights.length}</span>}
                {at && <span className={cx("ml-auto rounded-full border px-2 py-px text-[10px] normal-case tracking-normal", STATUS_TONE[at])}>{STATUS_NAME[at]}</span>}
              </h4>
              {fights.map((f) => (
                <Fight
                  key={f.boss} fight={f} table={table} tier={tier} drawn={draw.effects[f.boss]} mode={mode} game={game}
                  teams={teamsOf(f.boss)}
                  pick={picked.get(wave)?.boss === f.boss ? picked.get(wave)!.team.id : null}
                  heroes={heroes}
                  missingOf={(t) => missingNeeds(table, f.boss, t, elementOf)}
                  issuesOf={(t) => overusedIn(t, wave, picked, table.heroUses).map((uid) => `${nameOf(uid)} already plays ${table.heroUses} waves`)}
                  onPick={(team) => {
                    const { [String(wave)]: _, ...rest } = plan.picks;
                    save({ picks: team ? { ...rest, [wave]: { boss: f.boss, team } } : rest });
                  }}
                  onOpen={() => onOpenBoss(f.boss)}
                />
              ))}
            </section>
            );
          })}
        </div>

        {played.size > 0 && (
          <ul aria-label="Heroes of the plan" className="flex flex-wrap gap-2 border-t border-white/7 pt-2.5">
            {[...played].sort((a, b) => b[1].length - a[1].length).map(([uid, at]) => {
              const h = heroes.get(uid);
              const over = at.length > table.heroUses;
              return (
                <li key={uid} title={`${nameOf(uid)}: wave${at.length === 1 ? "" : "s"} ${at.join(", ")}`} className={cx("flex items-center gap-2 rounded-lg border px-2 py-1", over ? "border-rose-400/50 bg-rose-500/12" : "border-white/8 bg-black/20")}>
                  {h && <CharacterPortrait charId={h.displayCharId} name={h.name} cls={h.cls} element={h.element} size={28} />}
                  <span className="flex flex-col">
                    <span className="text-[11.5px] text-white">{nameOf(uid)} <span className={cx("font-mono tabular-nums", over ? "text-rose-200" : "text-zinc-400")}>{`${at.length}/${table.heroUses}`}</span></span>
                    {over ? <span className="text-[10.5px] text-rose-200">too many waves</span> : at.includes(lastWave) && at.length < table.heroUses && <span className="text-[10.5px] text-zinc-400">{`kept for wave ${lastWave}`}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Frame>
      {children(new Set(waves.flatMap((w) => w.fights.map((f) => f.boss))))}
    </>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return <section aria-label="Rift plan" className="flex flex-col gap-3 overflow-x-auto rounded-xl border border-white/8 bg-bg-elev-2 p-3">{children}</section>;
}

/** One fight: the boss, what is drawn on it, what it gives, and its teams. */
function Fight({ fight, table, tier, drawn, mode, game, heroes, teams, pick, missingOf, issuesOf, onPick, onOpen }: {
  fight: ChaosRiftFight;
  table: ChaosRiftTable;
  tier: number;
  /** The effects drawn, undefined before the draw. */
  drawn: readonly string[] | undefined;
  mode: ModeView;
  game: GameData;
  teams: readonly Team[];
  /** The team picked here, null when none is. */
  pick: string | null;
  heroes: ReadonlyMap<string, Hero>;
  /** The heroes the boss asks for that the team lacks: it can't be picked. */
  missingOf: (team: Team) => Array<{ element: string; count: number }>;
  issuesOf: (team: Team) => string[];
  onPick: (team: string | null) => void;
  onOpen: () => void;
}) {
  const boss = mode.bosses.find((b) => b.id === fight.boss);
  const name = boss?.name ?? `Boss ${fight.boss}`;
  const needs = table.bosses[fight.boss]?.needs ?? [];
  return (
    <div className={cx("flex flex-col gap-2 rounded-lg border bg-black/20 p-2.5", pick ? "border-cyan-400/45" : "border-white/8")}>
      <div className="flex items-start gap-2.5">
        <PlaceArt path={boss?.image ?? null} name={name} size={48} />
        <div className="flex min-w-0 flex-col gap-0.5 text-[11px] text-zinc-400">
          <span className="flex min-w-0 items-center gap-1.5">
            {boss?.element && <ElementIcon element={boss.element} label={`${elementName(boss.element)} boss`} />}
            <button type="button" onClick={onOpen} title="Open this boss's teams" className="truncate text-left text-[12.5px] font-semibold text-white hover:underline">{name}</button>
          </span>
          {needs.length > 0 && (
            <span className="flex gap-1.5">
              {needs.map((n) => {
                const what = `Needs ${n.count} ${elementName(n.element)} hero${n.count === 1 ? "" : "es"} in the team`;
                return (
                  <span key={n.element} role="img" aria-label={what} title={what} className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-white/5 py-0.5 pl-1 pr-1.5 text-[12px] font-semibold tabular-nums text-white">
                    <ElementIcon element={n.element} />{n.count}
                  </span>
                );
              })}
            </span>
          )}
        </div>
      </div>
      <ul className="flex flex-col gap-0.5 text-[11px] leading-snug text-zinc-300">
        {fight.effects === 0 ? <li className="text-zinc-500">No effect</li>
          : drawn && drawn.length > 0 ? drawn.map((id) => <li key={id}>{table.effects[id]?.desc.en ?? `Effect ${id}`}</li>)
          : <li className="text-zinc-500">{`${fight.effects} effect${fight.effects === 1 ? "" : "s"}, not drawn yet`}</li>}
      </ul>
      <ul aria-label="Rewards" className="flex flex-wrap gap-1.5">
        <Reward icon="CM_Goods_Gold" count={atTier(table, tier, fight.gold)} name="gold" note="before your account's gold bonuses" />
        {fight.items.map((i) => {
          const item = game.items?.[i.id];
          return <Reward key={i.id} icon={item?.icon ?? null} plate={PLATE[item?.grade ?? ""]} count={atTier(table, tier, i.count)} name={itemLabel(game, i.id)} />;
        })}
        <GearDrops up={fight.dropUp ?? false} />
      </ul>
      <div role="group" aria-label={`Teams for ${name}`} className="flex flex-col gap-1">
        {teams.length === 0 ? (
          <button type="button" onClick={onOpen} className="self-start text-[11px] text-cyan-200 hover:underline">No team yet: make one</button>
        ) : teams.map((t) => {
          const on = t.id === pick;
          const missing = missingOf(t);
          const lacks = missing.map((n) => `${n.count} more ${elementName(n.element)} hero${n.count === 1 ? "" : "es"} needed`);
          const issues = issuesOf(t);
          const free = TEAM_MAX_MEMBERS - t.members.length;
          const label = [
            t.name, t.members.map((m) => heroes.get(m.heroUid)?.name ?? "Unknown hero").join(", "),
            free > 0 && `${free} empty place${free === 1 ? "" : "s"}`, ...lacks, ...issues,
          ].filter(Boolean).join(" · ");
          return (
            <button
              key={t.id} type="button" aria-pressed={on} aria-disabled={missing.length > 0} aria-label={label} title={label}
              onClick={() => { if (missing.length === 0) onPick(on ? null : t.id); }}
              className={cx(
                "flex flex-col gap-1 rounded-md border px-2 py-1.5 text-left",
                on ? "border-cyan-400/45 bg-cyan-400/15" : missing.length > 0 ? "cursor-not-allowed border-rose-400/40 bg-rose-500/8" : "border-white/8 bg-white/3 hover:bg-white/6",
              )}
            >
              <span className="flex items-center gap-2">
                <span className={cx("flex gap-1.5", missing.length > 0 && "opacity-60")}>
                  {t.members.map((m) => {
                    const h = heroes.get(m.heroUid);
                    return h ? <CharacterPortrait key={m.heroUid} charId={h.displayCharId} name={h.name} cls={h.cls} element={h.element} size={44} />
                      : <EmptyPlace key={m.heroUid}>?</EmptyPlace>;
                  })}
                  {Array.from({ length: Math.max(0, free) }, (_, i) => <EmptyPlace key={i}>+</EmptyPlace>)}
                </span>
                {missing.map((n) => (
                  <span key={n.element} className="ml-auto inline-flex items-center gap-1 text-[11.5px] font-semibold tabular-nums text-rose-200">
                    <ElementIcon element={n.element} />{`${n.count} missing`}
                  </span>
                ))}
              </span>
              {issues.map((i) => <span key={i} className="text-[10.5px] text-amber-200/90">{i}</span>)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** An element's icon; decorative (its parent says it) without a `label`. */
function ElementIcon({ element, label }: { element: string; label?: string }) {
  return <img src={`/img/ui/elem/IG_Turn_Element_${elementName(element)}.webp`} alt={label ?? ""} title={label} className="h-4.5 w-4.5 shrink-0 object-contain" draggable={false} />;
}

/** The plate under an item's art, by its grade. */
const PLATE: Partial<Record<string, DesignRarity>> = { IG_NORMAL: "normal", IG_MAGIC: "superior", IG_RARE: "epic", IG_UNIQUE: "legendary" };
const TILE = "relative grid h-10 w-10 shrink-0 place-items-center rounded-md bg-cover";

/** A reward the fight always gives: its icon and how many; its name written
 *  out when it has no icon. */
function Reward({ icon, plate, count, name, note }: { icon: string | null; plate?: DesignRarity; count: number; name: string; note?: string }) {
  const what = `${num(count)} ${name === "gold" ? name : `× ${name}`}`;
  return (
    <li title={`${what} (always given${note ? `, ${note}` : ""})`} aria-label={what} className="flex items-center gap-1 text-[12px] font-semibold tabular-nums text-white">
      {icon ? (
        <>
          <span className={cx(TILE, !plate && "bg-white/5")} style={plate ? { backgroundImage: `url(/img/ui/bg/${raritySlotBg(plate)}.webp)` } : undefined}>
            <img src={`/img/items/${icon}.webp`} alt="" className="h-8 w-8 object-contain" draggable={false} />
          </span>
          {num(count)}
        </>
      ) : what}
    </li>
  );
}

/** The gear the fight may drop, marked when the game raises its drop rates. */
function GearDrops({ up }: { up: boolean }) {
  const what = up ? "Random drops, Chaos gear among them: better drop rates in this fight" : "Random drops, Chaos gear among them";
  return (
    <li title={what} aria-label={what} className="flex items-center">
      <span className={cx(TILE, "bg-white/5", up && "ring-1 ring-emerald-400/60")}>
        <SlotIcon slot="reactor" size={28} />
        {up && <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 grid h-4.5 w-4.5 place-items-center rounded-full bg-emerald-500 text-[10px] font-bold leading-none text-black">▲</span>}
      </span>
    </li>
  );
}

/** A place of a team no hero holds. */
function EmptyPlace({ children }: { children: ReactNode }) {
  return <span aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-dashed border-white/25 text-[14px] text-white/35">{children}</span>;
}
