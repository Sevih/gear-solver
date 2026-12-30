/**
 * "Context" popover — what is true in the fight besides the boss (sevih,
 * 27/12: apart from Target, too tall on a small screen): the buffs in force,
 * with or without a target, and against one the form rated, the conditions of
 * the fight and those of the weapons' and accessories' effects.
 */
import type { Dispatch } from "react";
import type { BossTargetMode, TargetPassive } from "@gear-solver/core";
import { cx } from "../../design/cx.js";
import type { SolverAction } from "../../lib/solver/builderFilters.js";
import {
  bossCounts, fightOf, giftCounted, knownTarget, maxTimes, passivesFor, resolveTarget, targetInForce, targetMode, twiceCounted, withCondition, withCount, withStates,
  type TargetChoice, type TargetHero, type TargetHeroDef,
} from "../../lib/solver/target.js";
import { countsOf, statesOf, type FightCount, type LaunchBuffs } from "../../lib/launchBonus.js";
import { gearConditionsOf, gearForOthers, type GearCondition } from "../../lib/solver/gearEffects.js";
import { CHC_BUFF, GIVEN_BUFFS, enhanced, refuses, valueInForce, withBuff, type DeclaredBuffs, type Immunity } from "../../lib/solver/givenBuffs.js";
import { Panel } from "./Panel.js";
import { Choice, Section, TargetNumbers, kindLabel, signed, type Targets } from "./TargetPanel.js";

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

const CHC_VALUE = GIVEN_BUFFS.find((b) => b.key === CHC_BUFF)!.value;

const NO_GEAR: ReadonlyMap<string, string> = new Map();

export interface ContextInput {
  /** `SolverFilters.buffs`. */
  buffs: DeclaredBuffs | undefined;
  /** `SolverFilters.target`. */
  picked: TargetChoice | null | undefined;
  /** The target of the team's place, if any. */
  ofTeam?: TargetChoice;
  hero: TargetHeroDef | null;
  /** What the hero's attacks carry, for the states of the fight it asks for. */
  kit?: LaunchBuffs | null;
  /** The unique effects of the weapons and accessories the search can take: id → a piece's name. */
  gear?: ReadonlyMap<string, string>;
  /** The team's members, null outside one. */
  team: readonly TargetHero[] | null;
  game?: Targets | null;
}

/** What the panel asks, and how many things are declared in it. */
function contextOf({ buffs, picked, ofTeam, hero, kit, gear = NO_GEAR, team, game }: ContextInput) {
  const choice = targetInForce(picked, knownTarget(game, ofTeam));
  const table = choice ? targetMode(game, choice.mode) : undefined;
  const boss = choice ? fightOf(table, choice)?.boss : undefined;
  const fight = choice && table && boss ? { choice, table, boss } : null;
  const states = kit ? statesOf(kit) : [];
  const counts = fight && hero ? countsOf({ pen: [], advantage: [], ...kit, dmg: [...(kit?.dmg ?? []), ...bossCounts(fight.boss, fight.choice, hero, team)] }) : [];
  // A count the kit asks for already: one input for both.
  const gearRows = gearConditionsOf(game?.gearEffects, gear).filter((r) => !counts.some((c) => c.id === r.key));
  const said = (id: string) => (choice?.on?.[id] ?? 0) > 0;
  const declared = GIVEN_BUFFS.filter((b) => (buffs?.[b.key] ?? 0) > 0 && !refuses(boss ?? {}, b.bucket)).length + (fight ? [
    !!hero?.form && !!fight.choice.form,
    ...(hero ? passivesFor(fight.table, fight.choice, hero, team).map((r) => r.declared && r.passives.some((p) => said(p.id))) : []),
    ...states.map((s) => s.ids.some(said)),
    ...counts.map((c) => said(c.id)),
    ...gearRows.map((r) => said(r.key) && !refuses(fight.boss, r.bucket ?? null)),
    !!hero?.infusion && giftCounted(fight.choice, hero),
  ].filter(Boolean).length : 0);
  return { fight, states, counts, gearRows, forOthers: gearForOthers(game?.gearEffects, gear), declared };
}

/** The Context button's badge. */
export const contextCount = (input: ContextInput): number => contextOf(input).declared;

export function ContextPanel({ reads = [], dispatch, ...input }: ContextInput & {
  /** The stats the hero's damage is drawn from. */
  reads?: readonly string[];
  dispatch: Dispatch<SolverAction>;
}) {
  const { buffs, hero, kit, team, game } = input;
  const { fight, states, counts, gearRows, forOthers } = contextOf(input);
  const set = (target: TargetChoice) => dispatch({ type: "setTarget", target });
  const numbers = game && fight && hero ? resolveTarget(game, fight.choice, hero, team) : null;
  return (
    <Panel
      title="Context"
      width="w-[32rem]"
      hintWidth={320}
      hint="What is true in the fight, whatever the build: tick only what you can count on. The damage ratings count it, with a boss picked in Target or against the usual enemy. Of all this, only the CHC buff shows in the stats."
    >
      <div className="space-y-2.5">
        <BuffsInForce buffs={buffs} boss={fight?.boss ?? {}} reads={[...reads, ...(numbers?.effShort || comparesEff(game, hero) ? ["eff"] : [])]} set={(next) => dispatch({ type: "setBuffs", buffs: next })} />
        {!fight ? (
          <div className="text-[10.5px] leading-snug text-white/65" data-context-no-target="">The conditions of the fight and those of the weapons&apos; and accessories&apos; unique effects show once a boss is picked in Target.</div>
        ) : (
          <>
            {hero?.form && (
              <Section title="Form rated">
                <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Form rated">
                  {[false, true].map((form) => (
                    <Choice key={String(form)} on={!!fight.choice.form === form} onClick={() => { const { form: _was, ...rest } = fight.choice; set(form ? { ...rest, form } : rest); }}>
                      {form ? "Transformed" : "Normal"}
                    </Choice>
                  ))}
                  <span className="text-[10.5px] text-white/65">The damage is this form&apos;s alone, never a mix of both.</span>
                </div>
              </Section>
            )}
            {hero && <Conditions table={fight.table} choice={fight.choice} hero={hero} states={states} counts={counts} bossBuffs={numbers?.buffs ?? 0} team={team} set={set} />}
            {gearRows.length > 0 && <GearConditions rows={gearRows} choice={fight.choice} boss={fight.boss} set={set} />}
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
            <TargetNumbers numbers={numbers} hero={hero} kit={kit} />
          </>
        )}
      </div>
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
                <span className="w-12 shrink-0 text-center text-[10px] text-white/60" title={ofBuild ? "Checked on each build: its Effectiveness against the boss's." : undefined}>{ofBuild ? "by build" : times > 1 ? `×${times}` : times > 0 ? "on" : "off"}</span>
                <span>{text}</span>
              </div>
            );
          }
          const put = (n: number) => set(withCondition(table, choice, p.id, n));
          return (
            <label key={p.id} className={cx("flex items-center gap-2 text-[11px]", why ? "opacity-50" : "cursor-pointer")}>
              <span className="flex w-12 shrink-0 justify-center">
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
            <span className="flex w-12 shrink-0 justify-center">
              <input type="checkbox" checked={s.ids.some((id) => (choice.on?.[id] ?? 0) > 0)} onChange={(e) => set(withStates(choice, s.ids, e.target.checked))} className="accent-cyan-400" />
            </span>
            <span><span className="text-white">{[s.dmg && `${signed(s.dmg / 10)} DMG`, s.pen && `${signed(s.pen / 10)} PEN`, s.dot && "damage over time"].filter(Boolean).join(", ") || "Element advantage"}</span> <span className="text-white/65">{s.text} (hero&apos;s own skills or EE)</span></span>
          </label>
        ))}
        {counts.map((c) => (
          <label key={c.id} className="flex cursor-pointer items-center gap-2 text-[11px]" title={COUNT_TITLE[c.per]}>
            <span className="flex w-12 shrink-0 justify-center">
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
            <span className="flex w-12 shrink-0 justify-center">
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
function BuffsInForce({ buffs, boss, reads, set }: { buffs: DeclaredBuffs | undefined; boss: Immunity; reads: readonly string[]; set: (b: DeclaredBuffs | undefined) => void }) {
  const typed = buffs?.[CHC_BUFF] ?? 0, twice = enhanced(buffs), chc = typed * (twice ? 2 : 1);
  return (
    <Section title="Buffs in force">
      <div className="mb-1 text-[10.5px] leading-snug text-white/65">Counted for every build, whoever puts them on: an ally or the hero. The same buff from a weapon or an accessory doesn&apos;t add up.</div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-1" data-target-buffs="">
        {GIVEN_BUFFS.map((b) => {
          const value = buffs?.[b.key] ?? 0, on = value > 0, no = refuses(boss, b.bucket);
          if (b.reads && !on && !reads.includes(b.reads)) return null;
          return (
            <label key={b.key} className={cx("flex items-center gap-2 text-[11px]", no ? "opacity-50" : "cursor-pointer")}>
              <input type="checkbox" checked={on && !no} disabled={no} onChange={(e) => set(withBuff(buffs, b, e.target.checked))} className="shrink-0 accent-cyan-400" />
              <span className="min-w-0"><span className="text-white">{on ? b.what.replace(String(b.value), String(valueInForce(buffs, b))) : b.what}</span> <span className="text-white/65">{b.name}{no && IMMUNE}</span></span>
            </label>
          );
        })}
      </div>
      {twice && (
        <div className="mt-1 text-[10.5px] leading-snug text-cyan-200/90" data-context-enhance="">
          Buff Enhancement doubles the buffs on the hero: those ticked here, those of the weapon and the accessory, and the Increased Penetration of the hero&apos;s own attacks. Not what is on the boss. The game only doubles the buffs given after it: Demiurge Saeran&apos;s Ultimate gives it before its own DEF and CHD.
        </div>
      )}
      {chc > 0 && (
        <div className="mt-1 text-[10.5px] leading-snug text-cyan-200/90" data-context-chc="">
          {`The CHC shown includes these ${chc}%: the search, your bounds and the Score aim for 100% with them, so ${chc >= 100 ? "the gear needs none" : `the gear only needs ${100 - chc}%`}. The CP doesn't count them.`}
          {typed !== CHC_VALUE && ` ${typed}% is what was typed for this hero in Teams${twice ? ", the value before doubling" : ""}: untick then tick for the game's ${CHC_VALUE}%.`}
        </div>
      )}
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
              <span className="flex w-12 shrink-0 justify-center">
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
