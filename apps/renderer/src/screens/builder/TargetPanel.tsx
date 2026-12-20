/**
 * "Target" popover — the boss the solve builds for (sevih, 20/12): a
 * Dimensional Singularity boss and the EX Buff it is fought with. The damage
 * ratings then score against it, its +15 passives count, and the results come
 * sorted by them. The model is all in `lib/solver/target.ts`.
 */
import type { Dispatch, ReactNode } from "react";
import type { GameData, TargetPassive } from "@gear-solver/core";
import { cx } from "../../design/cx.js";
import type { SolverAction } from "../../lib/solver/builderFilters.js";
import {
  SINGULARITY_MODE, againstBoss, exBuffHits, exOf, giftCounted, maxTimes, passivesFor, resolveTarget, targetInForce, targetMode, twiceCounted, uncountedModules, withCount, withCondition, withStates,
  type TargetChoice, type TargetHero, type TargetHeroDef,
} from "../../lib/solver/target.js";
import { countsOf, launchOf, statesOf, type FightCount, type LaunchBuffs } from "../../lib/launchBonus.js";
import { gearConditionsOf, gearForOthers, type GearCondition } from "../../lib/solver/gearEffects.js";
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
const EFFECT: Record<TargetPassive["effect"], string> = { dmg: "DMG", crit_dmg: "CHD", chc: "CHC", def: "boss DEF" };

/** The ratings counted against the target. */
const DAMAGE_RATINGS = new Set(["dmg", "dmgs", "mcd", "mcds", "dmgh"]);

type Targets = Pick<GameData, "bossTargets" | "teamBosses" | "chaosModuleOptions" | "gearEffects">;

/** The bosses of the mode the data has numbers for, as the Teams tab names them. */
function bossesOf(game: Targets | null | undefined): { mode: ModeView; bosses: ModeView["bosses"] } | null {
  const table = targetMode(game);
  const mode = modesOf(game?.teamBosses, []).find((m) => m.id === SINGULARITY_MODE);
  return table && mode ? { mode, bosses: mode.bosses.filter((b) => table.bosses[b.id]) } : null;
}

/** « Skuld (light) · EX Earth +200% », null when the target is unknown. */
export function targetLabel(game: Targets | null | undefined, choice: TargetChoice | null | undefined): string | null {
  const table = targetMode(game);
  const list = bossesOf(game);
  const boss = choice && list?.bosses.find((b) => b.id === choice.boss);
  if (!table || !list || !boss) return null;
  const ex = exOf(table, choice);
  const buff = ex != null ? table.exBuffs?.[ex] : undefined;
  return `${bossLabel(boss, list.mode)} · ${buff ? `EX ${kindLabel(buff)} ${signed(buff.value / 10)}` : "no EX Buff"}${choice.form ? " · transformed" : ""}`;
}

const NO_GEAR: ReadonlyMap<string, string> = new Map();

export function TargetPanel({ picked, ofTeam, hero, kit, gear = NO_GEAR, team, game, ratingFilters = {}, dispatch }: {
  /** `SolverFilters.target`. */
  picked: TargetChoice | null | undefined;
  /** The target of the team's place, if any. */
  ofTeam?: TargetChoice;
  hero: TargetHeroDef | null;
  /** What the hero's attacks carry, for the states of the fight it asks for. */
  kit?: LaunchBuffs | null;
  /** The unique effects the hero's weapons and accessories could bring: id → a piece's name. */
  gear?: ReadonlyMap<string, string>;
  /** The team's members, null outside one. */
  team: readonly TargetHero[] | null;
  game?: Targets | null;
  /** `SolverFilters.ratingFilters`, for the minimums the target changes the meaning of. */
  ratingFilters?: Readonly<Record<string, { min?: number } | undefined>>;
  dispatch: Dispatch<SolverAction>;
}) {
  const table = targetMode(game);
  const list = bossesOf(game);
  const choice = targetInForce(picked, ofTeam);
  const states = kit ? statesOf(kit) : [];
  const counts = kit ? countsOf(kit) : [];
  // A count the kit asks for already: one input for both.
  const gearRows = gearConditionsOf(game?.gearEffects, gear).filter((r) => !counts.some((c) => c.id === r.key));
  const forOthers = gearForOthers(game?.gearEffects, gear);
  const set = (target: TargetChoice | null | undefined) => dispatch({ type: "setTarget", target });
  const boss = choice ? table?.bosses[choice.boss] : undefined;
  const ex = table && choice ? exOf(table, choice) : null;
  const mins = SOLVER_RATINGS.filter((r) => DAMAGE_RATINGS.has(r.key) && ratingFilters[r.key]?.min != null).map((r) => r.label);
  const uncounted = uncountedModules(game?.chaosModuleOptions, hero?.cls);
  const numbers = game && choice && hero ? resolveTarget(game, choice, hero, team) : null;
  // The best skill's own: an attack may always have the element advantage.
  const final = numbers ? numbers.final * ((kit && hero && launchOf(kit, hero, numbers)?.mult) || 1) : 0;
  return (
    <Panel
      title="Target"
      width="w-[32rem]"
      hintWidth={320}
      hint="The Dimensional Singularity boss this build is for. Dmg, DmgS, Mcd, McdS and DmgH are then counted against it: its DEF and damage reduction, the EX Buff, the element, and the +15 passives that work there (in Dimensional Singularity, its Ultimate one, against the boss's element). The results come sorted by damage, and a minimum on Dmg in Ratings reads those numbers. Stats, CP, Score and EHP don't change. The numbers follow the game's formula and haven't all been checked in battle yet: compare builds with them rather than expect the exact hit."
      action={choice ? (
        <button type="button" onClick={() => set(ofTeam && picked !== undefined ? undefined : ofTeam ? null : undefined)} className="text-[10px] text-white/55 hover:text-white/80 hover:underline">
          {ofTeam && picked !== undefined ? "back to the team's boss" : "no target"}
        </button>
      ) : ofTeam ? (
        <button type="button" onClick={() => set(undefined)} className="text-[10px] text-white/55 hover:text-white/80 hover:underline">back to the team&apos;s boss</button>
      ) : undefined}
    >
      {!table || !list ? (
        <div className="text-[10.5px] italic text-white/65">The bosses arrive with the game data.</div>
      ) : (
        <div className="space-y-2.5">
          {ofTeam && picked === undefined && <div className="text-[10.5px] text-violet-200/85">The boss the team is placed at.</div>}
          <div className="grid grid-cols-3 gap-1" role="group" aria-label="Boss">
            {list.bosses.map((b) => (
              <Choice key={b.id} on={choice?.boss === b.id} onClick={() => set(againstBoss(choice, b.id, [...states.flatMap((s) => s.ids), ...counts.map((c) => c.id), ...gearRows.map((r) => r.key)]))}>
                {b.image && <img src={`/img/${b.image}.webp`} alt="" className="h-6 w-6 shrink-0 rounded object-cover" loading="lazy" />}
                <span className="min-w-0 leading-tight">{bossLabel(b, list.mode)}</span>
              </Choice>
            ))}
          </div>
          {choice && boss && (
            <>
              <Section title="EX Buff">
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
              </Section>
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
              {hero && <Conditions choice={choice} hero={hero} states={states} counts={counts} bossBuffs={numbers?.buffs ?? 0} team={team} game={game!} set={set} />}
              {gearRows.length > 0 && <GearConditions rows={gearRows} choice={choice} set={set} />}
              {!game?.gearEffects ? (
                <div className="text-[10.5px] leading-snug text-amber-200/90" data-target-gear-effects="">
                  The unique effects of weapons and accessories aren&apos;t counted: they come with the game data.
                </div>
              ) : forOthers.length > 0 && (
                <div className="text-[10.5px] leading-snug text-amber-200/90" data-target-gear-effects="">
                  {`What ${forOthers.join(", ")} give${forOthers.length > 1 ? "" : "s"} the other members only isn't counted.`}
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
const BUFFS_TITLE = "Count the game's buffs and debuffs, not the icons: some have no icon, some icons aren't one.";
const COUNT_TITLE: Readonly<Record<FightCount["per"], string>> = {
  missing_ally: "A place left empty in the team counts as an ally lost.",
  own_stack: "The stacks this hero has when the attack starts.",
  hero_buffs: BUFFS_TITLE, hero_debuffs: BUFFS_TITLE,
  team_buffs: `${BUFFS_TITLE} The buffs with turns left on every member, fallen ones included. The +15 bonuses of the build's weapon and accessory that work against this boss are put on when the attack starts: counted for you. With the element advantage, an Awakening Quirk that raises Effectiveness puts one more on: add it if the hero has it.`,
  target_buffs: `${BUFFS_TITLE} Those the boss always has are counted for you: type only the others.`,
  target_debuffs: `${BUFFS_TITLE} The debuffs the attack itself puts on before it hits are counted for you, unless the boss is immune.`,
};

/** What changes this hero's damage in the fight: a box or a count for what the
 *  player has to say, a mark for what the team decides. */
function Conditions({ choice, hero, states, counts, bossBuffs, team, game, set }: {
  choice: TargetChoice; hero: TargetHeroDef; states: ReturnType<typeof statesOf>; counts: ReturnType<typeof countsOf>;
  /** The buffs the boss always has, counted for the player. */
  bossBuffs: number;
  team: readonly TargetHero[] | null; game: Targets; set: (t: TargetChoice) => void;
}) {
  const table = targetMode(game)!;
  const rows = passivesFor(table, choice, hero, team);
  if (rows.length === 0 && states.length === 0 && counts.length === 0 && !hero.infusion) return null;
  return (
    <Section title="In this fight">
      <div className="space-y-1">
        {rows.map(({ passives, declared, times, members }) => {
          const p = passives[0];
          const value = passives.map((q) => `${signed(q.value / 10)} ${EFFECT[q.effect]}`).join(", ");
          const max = maxTimes(p);
          const need = p.team ? `exactly ${p.team.count} ${kindLabel(p.team)}${p.team.count > 1 ? "s" : ""} in the team` : null;
          const what = [p.state?.en, need, p.per && (p.per === "hero_buffs" ? "per buff on the hero" : "per debuff on the hero"), p.stacks && "per stack"].filter(Boolean).join(", ") || "always";
          const why = members != null && p.team ? ` — this team has ${members || "none"}` : "";
          const text = <><span className="text-white">{value}</span> <span className="text-white/65">{what}{why}</span></>;
          if (!declared) {
            return (
              <div key={p.id} className={cx("flex items-center gap-2 text-[11px]", times === 0 && "opacity-50")}>
                <span className="w-12 text-center text-[10px] text-white/60">{times > 0 ? "on" : "off"}</span>
                <span>{text}</span>
              </div>
            );
          }
          const put = (n: number) => set(withCondition(table, choice, p.id, n));
          return (
            <label key={p.id} className={cx("flex items-center gap-2 text-[11px]", why ? "opacity-50" : "cursor-pointer")}>
              <span className="flex w-12 justify-center">
                {max === 1
                  ? <input type="checkbox" checked={(choice.on?.[p.id] ?? 0) > 0} onChange={(e) => put(e.target.checked ? 1 : 0)} className="accent-cyan-400" />
                  : <input
                      type="number" min={0} max={max} value={why ? 0 : choice.on?.[p.id] ?? 0} disabled={!!why}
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
            <span><span className="text-white">{[s.dmg && `${signed(s.dmg / 10)} DMG`, s.pen && `${signed(s.pen / 10)} PEN`].filter(Boolean).join(", ") || "Element advantage"}</span> <span className="text-white/65">{s.text} (hero&apos;s own skills or EE)</span></span>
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

/** The unique effects of the weapons and accessories that wait for the player:
 *  a box, or a count. Counted for whichever piece the build wears. */
function GearConditions({ rows, choice, set }: { rows: readonly GearCondition[]; choice: TargetChoice; set: (t: TargetChoice) => void }) {
  return (
    <Section title="Weapon and accessory effects">
      <div className="space-y-1" data-target-gear="">
        {rows.map((r) => {
          const n = choice.on?.[r.key] ?? 0;
          return (
            <label key={r.key} className="flex cursor-pointer items-center gap-2 text-[11px]" title={r.effects.join(", ")}>
              <span className="flex w-12 justify-center">
                {r.max === 1
                  ? <input type="checkbox" checked={n > 0} onChange={(e) => set(withCount(choice, r.key, e.target.checked ? 1 : 0))} className="accent-cyan-400" />
                  : <input
                      type="number" min={0} max={r.max} value={n}
                      onChange={(e) => set(withCount(choice, r.key, Math.max(0, Math.min(r.max, Math.floor(Number(e.target.value) || 0)))))}
                      className="h-5 w-12 rounded border border-white/14 bg-black/30 px-1 text-right font-mono text-[10.5px] text-white"
                    />}
              </span>
              <span className="min-w-0">
                <span className="text-white">{r.what}</span> <span className="text-white/65">{r.when}</span>
                {r.max > 1 && <span className="text-white/45"> (max {r.max})</span>}
                <span className="text-white/45"> · {r.effects.join(", ")}</span>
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
