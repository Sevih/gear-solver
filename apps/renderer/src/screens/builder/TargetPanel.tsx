/**
 * "Target" popover — the boss the solve builds for (sevih, 20/12): a
 * Dimensional Singularity boss and the EX Buff it is fought with, or a World Boss
 * or Guild Raid one, its fight, its rank or stage and the Geas (22/12). The damage
 * ratings then score against it, its +15 passives count, and the results come
 * sorted by them. The model is all in `lib/solver/target.ts`.
 */
import type { Dispatch, ReactNode } from "react";
import { useState } from "react";
import type { BossTarget, BossTargetMode, GameData, TargetPassive } from "@gear-solver/core";
import { cx } from "../../design/cx.js";
import type { SolverAction } from "../../lib/solver/builderFilters.js";
import {
  GUILD_RAID_MODE, SINGULARITY_MODE, TARGET_MODES, againstBoss, bossCounts, exBuffHits, fightOf, fightsOf, tierOf, exOf, giftCounted, maxTimes, passivesFor, resolveTarget, targetInForce, targetMode, twiceCounted, uncountedModules, withCount, withCondition, withStates, knownTarget, unreadOf,
  type TargetChoice, type TargetModeId, type TargetHero, type TargetHeroDef,
} from "../../lib/solver/target.js";
import { countsOf, launchOf, statesOf, type FightCount, type LaunchBuffs } from "../../lib/launchBonus.js";
import { gearConditionsOf, gearForOthers, type GearCondition } from "../../lib/solver/gearEffects.js";
import { GIVEN_BUFFS, refuses, type Immunity } from "../../lib/solver/givenBuffs.js";
import { bossLabel, modesOf, type ModeView } from "../../lib/teams/teamModes.js";
import { Panel } from "./Panel.js";
import { SOLVER_RATINGS } from "./statColumns.js";

const CLASS_LABEL: Record<string, string> = {
  CCT_ATTACKER: "Striker", CCT_DEFENDER: "Defender", CCT_RANGER: "Ranger", CCT_MAGE: "Mage", CCT_PRIEST: "Healer",
};
const kindLabel = (k: { element?: string; class?: string }): string => {
  const el = k.element?.replace("CET_", "").toLowerCase();
  return el ? el[0]!.toUpperCase() + el.slice(1) : CLASS_LABEL[k.class ?? ""] ?? "";
};
const signed = (pct: number): string => `${pct < 0 ? "−" : "+"}${Math.round(Math.abs(pct) * 10) / 10}%`;
const EFFECT: Record<TargetPassive["effect"], string> = { dmg: "DMG", crit_dmg: "CHD", chc: "CHC", chc_rate: "of the CHC", def: "boss DEF", pen: "PEN", atk: "ATK", hp: "HP", hero_def: "DEF", eff: "EFF", eff_flat: "EFF", advantage: "Element advantage" };
/** What a passive gives, as text. Past −900 % nothing the hero has makes up for it. */
const gives = (p: TargetPassive): string => {
  const v = p.value ?? 0;
  if (p.effect === "advantage") return EFFECT.advantage;
  if (p.effect === "dmg" && v <= -9000) return "DMG held at its 30% floor";
  return p.effect === "eff_flat" ? `${v < 0 ? "−" : "+"}${Math.abs(v)} EFF` : `${signed(v / 10)} ${EFFECT[p.effect]}`;
};
const WHEN: Record<NonNullable<TargetPassive["when"]>, string> = {
  advantage: "with the element advantage", equal: "without an element advantage either way", disadvantage: "at an element disadvantage",
};
/** When, or per what, a passive counts. */
function whenOf(p: TargetPassive): string {
  const need = p.team ? `exactly ${p.team.count} ${kindLabel(p.team)}${p.team.count > 1 ? "s" : ""} in the team` : null;
  return [
    p.state?.en, need, p.each && `per ${kindLabel(p.each)} in the team, this hero included`,
    p.per && (p.per === "hero_buffs" ? "per buff on the hero" : "per debuff on the hero"), p.stacks && "per stack",
    p.when && WHEN[p.when], p.skills && `on ${p.skills.join(", ")}`,
    p.range && (p.range === "all" ? "on attacks that hit all enemies" : "on attacks that hit one enemy"),
    p.turns && `for ${p.turns} turns`,
  ].filter(Boolean).join(", ") || "always";
}

/** « Extreme League, phase 2 », « Main boss: Gornolf ». `all`: the boss's fights, a
 *  league of one phase doesn't say it. */
const fightLabel = (b: BossTarget, all: readonly { boss: BossTarget }[]): string =>
  b.role ? `${b.role === "main" ? "Main boss" : "Sub-boss"}: ${b.name ?? ""}` : [b.league, b.phase && all.filter((f) => f.boss.league === b.league).length > 1 && `phase ${b.phase}`].filter(Boolean).join(", ") || b.name || "";
const elementOf = (b: BossTarget): string => kindLabel({ element: b.element });

/** The ratings counted against the target. */
const DAMAGE_RATINGS = new Set(["dmg", "dmgs", "mcd", "mcds", "dmgh"]);

type Targets = Pick<GameData, "bossTargets" | "teamBosses" | "chaosModuleOptions" | "gearEffects">;

/** The bosses of the mode the data has numbers for, as the Teams tab names them. */
function bossesOf(game: Targets | null | undefined, id: string): { mode: ModeView; bosses: ModeView["bosses"] } | null {
  const table = targetMode(game, id);
  const mode = modesOf(game?.teamBosses, []).find((m) => m.id === id);
  return table && mode ? { mode, bosses: mode.bosses.filter((b) => fightsOf(table, b.id).length > 0) } : null;
}

/** « Skuld (light) · EX Earth +200% », « Drakhan · Extreme League, phase 2 ·
 *  rank SSS », null when the target is unknown. */
export function targetLabel(game: Targets | null | undefined, choice: TargetChoice | null | undefined): string | null {
  const table = choice ? targetMode(game, choice.mode) : undefined;
  const list = choice ? bossesOf(game, choice.mode) : null;
  const boss = choice && list?.bosses.find((b) => b.id === choice.boss);
  if (!table || !list || !boss) return null;
  if (choice.mode !== SINGULARITY_MODE) {
    const fight = fightOf(table, choice)!.boss, geas = (fight.geas ?? []).filter((g) => choice.geas?.includes(g.id)).length;
    return [
      ...(fight.role ? [fight.name ?? boss.name] : [bossLabel(boss, list.mode), fightLabel(fight, fightsOf(table, choice.boss))]), `${tierWord(choice.mode)} ${tierOf(fight, choice)}`,
      geas > 0 && `${geas} Geas`, choice.form && "transformed",
    ].filter(Boolean).join(" · ");
  }
  const ex = exOf(table, choice);
  const buff = ex != null ? table.exBuffs?.[ex] : undefined;
  return `${bossLabel(boss, list.mode)} · ${buff ? `EX ${kindLabel(buff)} ${signed(buff.value / 10)}` : "no EX Buff"}${choice.form ? " · transformed" : ""}`;
}

const tierWord = (mode: TargetModeId): string => (mode === GUILD_RAID_MODE ? "stage" : "rank");

const NO_GEAR: ReadonlyMap<string, string> = new Map();

export function TargetPanel({ picked, ofTeam: placed, hero, kit, gear = NO_GEAR, reads = [], team, game, ratingFilters = {}, dispatch }: {
  /** `SolverFilters.target`. */
  picked: TargetChoice | null | undefined;
  /** The target of the team's place, if any. */
  ofTeam?: TargetChoice;
  hero: TargetHeroDef | null;
  /** What the hero's attacks carry, for the states of the fight it asks for. */
  kit?: LaunchBuffs | null;
  /** The unique effects of the weapons and accessories the search can take: id → a piece's name. */
  gear?: ReadonlyMap<string, string>;
  /** The stats the hero's damage is drawn from. */
  reads?: readonly string[];
  /** The team's members, null outside one. */
  team: readonly TargetHero[] | null;
  game?: Targets | null;
  /** `SolverFilters.ratingFilters`, for the minimums the target changes the meaning of. */
  ratingFilters?: Readonly<Record<string, { min?: number } | undefined>>;
  dispatch: Dispatch<SolverAction>;
}) {
  const ofTeam = knownTarget(game, placed);
  const choice = targetInForce(picked, ofTeam);
  const modes = TARGET_MODES.filter((m) => bossesOf(game, m)?.bosses.length);
  // The mode whose bosses show: the target's until another tab is clicked.
  const [tab, setTab] = useState<TargetModeId | null>(null);
  const mode = [tab, choice?.mode].find((m) => m && modes.includes(m)) ?? modes[0] ?? SINGULARITY_MODE;
  const list = bossesOf(game, mode);
  const table = choice ? targetMode(game, choice.mode) : undefined;
  const fight = choice ? fightOf(table, choice) : undefined;
  const boss = fight?.boss;
  const states = kit ? statesOf(kit) : [];
  const own = kit ? countsOf(kit) : [];
  const counts = boss && choice && hero ? countsOf({ pen: [], advantage: [], ...kit, dmg: [...(kit?.dmg ?? []), ...bossCounts(boss, choice, hero)] }) : own;
  // A count the kit asks for already: one input for both.
  const gearRows = gearConditionsOf(game?.gearEffects, gear).filter((r) => !counts.some((c) => c.id === r.key));
  const forOthers = gearForOthers(game?.gearEffects, gear);
  const set = (target: TargetChoice | null | undefined) => dispatch({ type: "setTarget", target });
  // What concerns the hero, kept from one boss to the next.
  const kept = [...states.flatMap((s) => s.ids), ...own.map((c) => c.id)];
  const fights = choice ? fightsOf(table, choice.boss) : [];
  const tiers = boss && choice && choice.mode !== SINGULARITY_MODE ? Object.keys(boss.tiers) : [];
  const ex = table && choice ? exOf(table, choice) : null;
  const mins = SOLVER_RATINGS.filter((r) => DAMAGE_RATINGS.has(r.key) && ratingFilters[r.key]?.min != null).map((r) => r.label);
  const unread = boss && hero ? unreadOf(boss.passives, hero).length : 0;
  const uncounted = uncountedModules(game?.chaosModuleOptions, hero?.cls);
  const numbers = game && choice && hero ? resolveTarget(game, choice, hero, team) : null;
  // The best skill's own: an attack may always have the element advantage.
  const final = numbers ? numbers.final * ((kit && hero && launchOf(kit, hero, numbers)?.mult) || 1) : 0;
  return (
    <Panel
      title="Target"
      width="w-[32rem]"
      hintWidth={320}
      hint="The boss this build is for: Dimensional Singularity, World Boss or Guild Raid. Dmg, DmgS, Mcd, McdS and DmgH are then counted against it: its DEF and damage reduction, the EX Buff, the element, what the boss gives the team, and the +15 passives that work there (against the boss's element, and those of Dimensional Singularity in that mode). The results come sorted by damage, and a minimum on Dmg in Ratings reads those numbers. Stats, CP, Score and EHP don't change. The numbers follow the game's formula and haven't all been checked in battle yet: compare builds with them rather than expect the exact hit."
      action={choice ? (
        <button type="button" onClick={() => set(ofTeam && picked !== undefined ? undefined : ofTeam ? null : undefined)} className="text-[10px] text-white/55 hover:text-white/80 hover:underline">
          {ofTeam && picked !== undefined ? "back to the team's boss" : "no target"}
        </button>
      ) : ofTeam ? (
        <button type="button" onClick={() => set(undefined)} className="text-[10px] text-white/55 hover:text-white/80 hover:underline">back to the team&apos;s boss</button>
      ) : undefined}
    >
      {!list ? (
        <div className="text-[10.5px] italic text-white/65">The bosses arrive with the game data.</div>
      ) : (
        <div className="space-y-2.5">
          {ofTeam && picked === undefined && <div className="text-[10.5px] text-violet-200/85">The boss the team is placed at.</div>}
          {modes.length > 1 && (
            <div className="flex flex-wrap gap-1" role="group" aria-label="Mode">
              {modes.map((m) => <Choice key={m} on={mode === m} onClick={() => setTab(m)}>{bossesOf(game, m)!.mode.name}</Choice>)}
            </div>
          )}
          <div className="grid grid-cols-3 gap-1" role="group" aria-label="Boss">
            {list.bosses.map((b) => (
              <Choice key={b.id} on={choice?.mode === mode && choice.boss === b.id} onClick={() => set(againstBoss(choice, b.id, kept, { mode }))}>
                {b.image && <img src={`/img/${b.image}.webp`} alt="" className="h-6 w-6 shrink-0 rounded object-cover" loading="lazy" />}
                <span className="min-w-0 leading-tight">{bossLabel(b, list.mode)}</span>
              </Choice>
            ))}
          </div>
          {choice && boss && table && choice.mode === mode && (
            <>
              {fights.length > 1 && (
                <Section title="Fight">
                  <div className="grid grid-cols-2 gap-1" role="group" aria-label="Fight">
                    {fights.map((f) => (
                      <Choice key={f.key} on={f.key === fight!.key} onClick={() => set(againstBoss(choice, choice.boss, kept, { fight: f.key }))} title={f.boss.name}>
                        <span className="min-w-0 leading-tight">{fightLabel(f.boss, fights)} <span className="text-white/55">· {elementOf(f.boss)}</span></span>
                      </Choice>
                    ))}
                  </div>
                </Section>
              )}
              {tiers.length > 1 && (
                <Section title={choice.mode === GUILD_RAID_MODE ? "Stage" : "Rank reached"}>
                  <div className="flex flex-wrap gap-1" role="group" aria-label={choice.mode === GUILD_RAID_MODE ? "Stage" : "Rank reached"}>
                    {tiers.map((t) => <Choice key={t} on={tierOf(boss, choice) === t} onClick={() => set({ ...choice, tier: t })}>{t}</Choice>)}
                  </div>
                </Section>
              )}
              {(boss.geas?.length ?? 0) > 0 && (
                <Section title="Geas taken (those that change this damage)">
                  <div className="max-h-40 space-y-1 overflow-y-auto" role="group" aria-label="Geas">
                    {boss.geas!.map((g) => {
                      const on = !!choice.geas?.includes(g.id);
                      return (
                        <label key={g.id} className="flex cursor-pointer items-center gap-2 text-[11px]">
                          <span className="flex w-12 justify-center">
                            <input type="checkbox" checked={on} onChange={() => { const { geas = [], ...rest } = choice, next = on ? geas.filter((id) => id !== g.id) : [...geas, g.id]; set(next.length > 0 ? { ...rest, geas: next } : rest); }} className="accent-cyan-400" />
                          </span>
                          <span>{g.desc.en.replace(/\s*(\\n|\n)\s*/g, ", ")}{hero && unreadOf(g.passives, hero).length > 0 && <span className="text-amber-200/90"> · not counted, or only in part: this version can&apos;t read it</span>}</span>
                        </label>
                      );
                    })}
                  </div>
                </Section>
              )}
              {table.exBuffs && <Section title="EX Buff">
                <div className="flex flex-wrap gap-1" role="group" aria-label="EX Buff">
                  <Choice on={ex == null} onClick={() => set({ ...choice, ex: null })} title="Up to rank SSS, before the EX ranks">None</Choice>
                  {Object.entries(table.exBuffs ?? {}).map(([id, b]) => (
                    <Choice
                      key={id}
                      on={ex === id}
                      onClick={() => set({ ...choice, ex: id })}
                      title={`${kindLabel(b)} heroes: ${signed(b.value / 10)} damage${boss.tiers.EX?.exBuff === id ? " — this boss's own" : ""}`}
                    >
                      <span className={cx(hero && exBuffHits(table, id, hero) && "text-emerald-300")}>{kindLabel(b)}{boss.tiers.EX?.exBuff === id ? " ★" : ""}</span>
                    </Choice>
                  ))}
                </div>
              </Section>}
              {hero?.form && (
                <Section title="Form rated">
                  <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Form rated">
                    {[false, true].map((form) => (
                      <Choice key={String(form)} on={!!choice.form === form} onClick={() => { const { form: _was, ...rest } = choice; set(form ? { ...rest, form } : rest); }}>
                        {form ? "Transformed" : "Normal"}
                      </Choice>
                    ))}
                    <span className="text-[10.5px] text-white/65">The damage is this form&apos;s alone, never a mix of both.</span>
                  </div>
                </Section>
              )}
              {hero && <Conditions table={table} choice={choice} hero={hero} states={states} counts={counts} bossBuffs={numbers?.buffs ?? 0} team={team} set={set} />}
              <BuffsInForce choice={choice} boss={boss} reads={[...reads, ...(numbers?.effShort || comparesEff(game, hero) ? ["eff"] : [])]} set={set} />
              {gearRows.length > 0 && <GearConditions rows={gearRows} choice={choice} boss={boss} set={set} />}
              {!game?.gearEffects ? (
                <div className="text-[10.5px] leading-snug text-amber-200/90" data-target-gear-effects="">
                  The unique effects of weapons and accessories aren&apos;t counted: they come with the game data.
                </div>
              ) : forOthers.length > 0 && (
                <div className="text-[10.5px] leading-snug text-amber-200/90" data-target-gear-effects="">
                  {forOthers.length > 1
                    ? `${forOthers.join(", ")}: their effects go to the allies, not to the hero wearing them, so they aren't counted here.`
                    : `${forOthers[0]}: its effect goes to the allies, not to the hero wearing it, so it isn't counted here.`}
                </div>
              )}
              {hero && (boss.uncounted ?? []).filter((u) => (!u.element || u.element === hero.element) && (!u.class || u.class === hero.cls)).map((u) => (
                <div key={u.what.en} className="text-[10.5px] leading-snug text-amber-200/90" data-target-boss-uncounted="">{`Not counted: ${u.what.en}`}</div>
              ))}
              {unread > 0 && (
                <div className="text-[10.5px] leading-snug text-amber-200/90" data-target-unread="">
                  {`Not counted: ${unread} effect${unread > 1 ? "s" : ""} of this boss that this version of the app can't read, so the damage may be off.`}
                </div>
              )}
              {uncounted.length > 0 && (
                <div className="text-[10.5px] leading-snug text-amber-200/90" data-target-uncounted="">
                  {`Chaos Modules: ${uncounted.join(" and ")} ${uncounted.length > 1 ? "aren't" : "isn't"} counted, so ${uncounted.length > 1 ? "those modules are" : "that module is"} never picked for the damage.`}
                </div>
              )}
              {mins.length > 0 && (
                <div className="text-[10.5px] leading-snug text-amber-200/90" data-target-mins="">
                  {`Your minimum on ${mins.join(", ")} (Ratings) is now compared with the damage against this boss, usually much lower: one set before may leave no build.`}
                </div>
              )}
              {numbers && (
                <div className="font-mono text-[10.5px] tabular-nums text-white/65" data-target-numbers="">
                  {`DEF ${Math.round(numbers.def)} · damage rate ${signed(numbers.rate * 100)} · final ×${Math.round(final * 100) / 100}`}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Panel>
  );
}

/** What each count of the fight asks for. */
const COUNT_TEXT: Readonly<Record<FightCount["per"], string>> = {
  missing_ally: "per ally missing, empty places included (hero's own skills)",
  own_stack: "per stack of the hero's own",
  hero_buffs: "per buff on the hero",
  hero_debuffs: "per debuff on the hero",
  team_buffs: "per buff on the team",
  target_buffs: "per buff on the boss",
  target_debuffs: "per debuff on the boss",
};
const BUFFS_TITLE = "Count the game's buffs and debuffs, not the icons: some have no icon, some icons aren't one. Include those you tick under Buffs in force.";
const COUNT_TITLE: Readonly<Record<FightCount["per"], string>> = {
  missing_ally: "A place left empty in the team counts as an ally lost.",
  own_stack: "The stacks this hero has when the attack starts.",
  hero_buffs: BUFFS_TITLE, hero_debuffs: BUFFS_TITLE,
  team_buffs: `${BUFFS_TITLE} The buffs with turns left on every member, fallen ones included. The buffs the hero puts on when the attack starts are counted for you: the +15 bonuses of the build's weapon and accessory that work against this boss, and the Quirks that put one on (with the element advantage).`,
  target_buffs: `${BUFFS_TITLE} Those the boss always has are counted for you: type only the others.`,
  target_debuffs: `${BUFFS_TITLE} The debuffs the attack itself puts on before it hits are counted for you, unless the boss is immune.`,
};

/** What changes this hero's damage in the fight: a box or a count for what the
 *  player has to say, a mark for what the team decides. */
function Conditions({ table, choice, hero, states, counts, bossBuffs, team, set }: {
  table: BossTargetMode; choice: TargetChoice; hero: TargetHeroDef; states: ReturnType<typeof statesOf>; counts: ReturnType<typeof countsOf>;
  /** The buffs the boss always has, counted for the player. */
  bossBuffs: number;
  team: readonly TargetHero[] | null; set: (t: TargetChoice) => void;
}) {
  const rows = passivesFor(table, choice, hero, team);
  if (rows.length === 0 && states.length === 0 && counts.length === 0 && !hero.infusion) return null;
  return (
    <Section title="In this fight">
      <div className="space-y-1">
        {rows.map(({ passives, declared, times, members, ofBuild }) => {
          const p = passives.find((q) => q.turns) ?? passives[0];
          const value = passives.map(gives).join(", ");
          const max = maxTimes(p);
          const what = whenOf(p);
          const needs = p.needs && team && !team.some((m) => (!p.needs!.class || m.cls === p.needs!.class) && (!p.needs!.element || m.element === p.needs!.element));
          const why = members != null && p.team ? ` — this team has ${members || "none"}` : needs ? ` — only with a ${kindLabel(p.needs!)} in the team` : "";
          // Members the player counts: this hero is one already.
          const n = p.each ? times : choice.on?.[p.id] ?? 0;
          const text = <><span className="text-white">{value}</span> <span className="text-white/65">{what}{why}</span></>;
          if (!declared) {
            return (
              <div key={p.id} className={cx("flex items-center gap-2 text-[11px]", times === 0 && !ofBuild && "opacity-50")}>
                <span className="w-12 text-center text-[10px] text-white/60" title={ofBuild ? "Checked on each build: its Effectiveness against the boss's." : undefined}>{ofBuild ? "by build" : times > 1 ? `×${times}` : times > 0 ? "on" : "off"}</span>
                <span>{text}</span>
              </div>
            );
          }
          const put = (n: number) => set(withCondition(table, choice, p.id, n));
          return (
            <label key={p.id} className={cx("flex items-center gap-2 text-[11px]", why ? "opacity-50" : "cursor-pointer")}>
              <span className="flex w-12 justify-center">
                {max === 1
                  ? <input type="checkbox" checked={(p.state ? times : n) > 0} disabled={!!needs} onChange={(e) => put(e.target.checked ? 1 : 0)} className="accent-cyan-400" />
                  : <input
                      type="number" min={0} max={max} value={why ? 0 : n} disabled={!!why}
                      onChange={(e) => put(Math.max(0, Math.min(max, Math.floor(Number(e.target.value) || 0))))}
                      className="h-5 w-12 rounded border border-white/14 bg-black/30 px-1 text-right font-mono text-[10.5px] text-white"
                    />}
              </span>
              <span>{text}{max > 1 && <span className="text-white/45"> (max {max})</span>}</span>
            </label>
          );
        })}
        {states.map((s) => (
          <label key={s.text} className="flex cursor-pointer items-center gap-2 text-[11px]">
            <span className="flex w-12 justify-center">
              <input type="checkbox" checked={s.ids.some((id) => (choice.on?.[id] ?? 0) > 0)} onChange={(e) => set(withStates(choice, s.ids, e.target.checked))} className="accent-cyan-400" />
            </span>
            <span><span className="text-white">{[s.dmg && `${signed(s.dmg / 10)} DMG`, s.pen && `${signed(s.pen / 10)} PEN`, s.dot && "damage over time"].filter(Boolean).join(", ") || "Element advantage"}</span> <span className="text-white/65">{s.text} (hero&apos;s own skills or EE)</span></span>
          </label>
        ))}
        {counts.map((c) => (
          <label key={c.id} className="flex cursor-pointer items-center gap-2 text-[11px]" title={COUNT_TITLE[c.per]}>
            <span className="flex w-12 justify-center">
              <input
                type="number" min={0} max={c.max} value={choice.on?.[c.id] ?? 0}
                onChange={(e) => set(withCount(choice, c.id, Math.max(0, Math.min(c.max, Math.floor(Number(e.target.value) || 0)))))}
                className="h-5 w-12 rounded border border-white/14 bg-black/30 px-1 text-right font-mono text-[10.5px] text-white"
              />
            </span>
            <span><span className="text-white">{signed(c.value / 10)} DMG</span> <span className="text-white/65">{COUNT_TEXT[c.per]}{c.per === "target_buffs" && bossBuffs > 0 && `, besides the ${bossBuffs} it always has (counted)`}</span><span className="text-white/45"> (max {c.max})</span></span>
          </label>
        ))}
        {hero.infusion && (
          <label className="flex cursor-pointer items-center gap-2 text-[11px]" title="One hero a day, until the daily reset. Ticked for you when today's capture shows it. In a fight it also counts twice, for this hero alone, the stats they give the team: their Talisman's main stat and their transcendence bonus, until they transform.">
            <span className="flex w-12 justify-center">
              <input type="checkbox" checked={giftCounted(choice, hero)} onChange={(e) => set({ ...choice, gift: e.target.checked })} className="accent-cyan-400" />
            </span>
            <span><span className="text-white">{signed(hero.infusion.value / 10)} DMG</span> <span className="text-white/65">Quirk Infusion given today{twiceCounted({ ...choice, gift: true }, hero) && ", and this hero's own team bonuses twice"}</span></span>
          </label>
        )}
      </div>
    </Section>
  );
}

/** Whether a Chaos Module of the hero's class compares their Effectiveness with the boss's. */
const comparesEff = (game: Targets | null | undefined, hero: TargetHeroDef | null): boolean =>
  Object.values(game?.chaosModuleOptions ?? {}).some((o) => o.classLimit === hero?.cls && o.combatEffects.some((e) => e.condStat === "ST_BUFF_CHANCE"));

const IMMUNE = " — this boss is immune";

/** The buffs on the hero and on the boss that every build gets. */
function BuffsInForce({ choice, boss, reads, set }: { choice: TargetChoice; boss: Immunity; reads: readonly string[]; set: (t: TargetChoice) => void }) {
  return (
    <Section title="Buffs in force">
      <div className="mb-1 text-[10.5px] leading-snug text-white/65">Counted for every build, whoever puts them on: an ally or the hero. The same buff from a weapon or an accessory doesn&apos;t add up.</div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-1" data-target-buffs="">
        {GIVEN_BUFFS.map((b) => {
          const on = (choice.on?.[b.key] ?? 0) > 0, no = refuses(boss, b.bucket);
          if (b.reads && !on && !reads.includes(b.reads)) return null;
          return (
            <label key={b.key} className={cx("flex items-center gap-2 text-[11px]", no ? "opacity-50" : "cursor-pointer")}>
              <input type="checkbox" checked={on && !no} disabled={no} onChange={(e) => set(withCount(choice, b.key, e.target.checked ? 1 : 0))} className="shrink-0 accent-cyan-400" />
              <span className="min-w-0"><span className="text-white">{b.what}</span> <span className="text-white/65">{b.name}{no && IMMUNE}</span></span>
            </label>
          );
        })}
      </div>
    </Section>
  );
}

/** The unique effects of the weapons and accessories that wait for the player:
 *  a box, or a count. Counted for whichever piece the build wears. */
function GearConditions({ rows, choice, boss, set }: { rows: readonly GearCondition[]; choice: TargetChoice; boss: Immunity; set: (t: TargetChoice) => void }) {
  return (
    <Section title="Weapon and accessory effects">
      <div className="mb-1 text-[10.5px] leading-snug text-white/65">Counted only in the builds that wear the piece.</div>
      <div className="space-y-1" data-target-gear="">
        {rows.map((r) => {
          const no = refuses(boss, r.bucket ?? null);
          const n = no ? 0 : choice.on?.[r.key] ?? 0;
          return (
            <label key={r.key} className={cx("flex items-center gap-2 text-[11px]", no ? "opacity-50" : "cursor-pointer")}>
              <span className="flex w-12 justify-center">
                {r.max === 1
                  ? <input type="checkbox" checked={n > 0} disabled={no} onChange={(e) => set(withCount(choice, r.key, e.target.checked ? 1 : 0))} className="accent-cyan-400" />
                  : <input
                      type="number" min={0} max={r.max} value={n}
                      onChange={(e) => set(withCount(choice, r.key, Math.max(0, Math.min(r.max, Math.floor(Number(e.target.value) || 0)))))}
                      className="h-5 w-12 rounded border border-white/14 bg-black/30 px-1 text-right font-mono text-[10.5px] text-white"
                    />}
              </span>
              <span className="min-w-0">
                <span className="text-white">{r.gives.map((g) => `${g.names.join(", ")} (${g.what})`).join("; ")}</span>
                <span className="text-white/65">: {r.when}{no && IMMUNE}</span>
                {r.max > 1 && <span className="text-white/45"> (max {r.max})</span>}
              </span>
            </label>
          );
        })}
      </div>
    </Section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-[10px] uppercase tracking-wider text-white/50">{title}</div>
      {children}
    </div>
  );
}

function Choice({ on, onClick, title, children }: { on: boolean; onClick: () => void; title?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      title={title}
      className={cx(
        "flex min-h-7 min-w-0 items-center gap-1.5 rounded-md border px-2 text-left text-[11px]",
        on ? "border-cyan-400/55 bg-cyan-500/15 text-cyan-50" : "border-white/12 bg-white/3 text-white/90 hover:bg-white/8",
      )}
    >{children}</button>
  );
}
