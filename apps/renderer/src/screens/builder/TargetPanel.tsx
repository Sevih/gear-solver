/**
 * "Target" popover — the boss the solve builds for (sevih, 20/12): a
 * Dimensional Singularity boss and the EX Buff it is fought with, or a World Boss
 * or Guild Raid one, its fight, its rank or stage and the Geas (22/12). The damage
 * ratings then score against it, its +15 passives count, and the results come
 * sorted by them. The model is all in `lib/solver/target.ts`; what is true in
 * the fight besides the boss is the "Context" popover's (`ContextPanel.tsx`).
 */
import type { Dispatch, ReactNode } from "react";
import { useState } from "react";
import type { BossTarget, GameData } from "@gear-solver/core";
import { cx } from "../../design/cx.js";
import type { SolverAction } from "../../lib/solver/builderFilters.js";
import {
  GUILD_RAID_MODE, SINGULARITY_MODE, TARGET_MODES, againstBoss, exBuffHits, fightOf, fightsOf, tierOf, exOf, resolveTarget, targetInForce, targetMode, uncountedModules, knownTarget, unreadOf,
  type TargetChoice, type TargetModeId, type TargetHero, type TargetHeroDef,
} from "../../lib/solver/target.js";
import { countsOf, launchOf, statesOf, type LaunchBuffs } from "../../lib/launchBonus.js";
import { bossLabel, modesOf, type ModeView } from "../../lib/teams/teamModes.js";
import type { DamageTarget } from "../../lib/solver/target.js";
import { Panel } from "./Panel.js";
import { SOLVER_RATINGS } from "./statColumns.js";

const CLASS_LABEL: Record<string, string> = {
  CCT_ATTACKER: "Striker", CCT_DEFENDER: "Defender", CCT_RANGER: "Ranger", CCT_MAGE: "Mage", CCT_PRIEST: "Healer",
};
export const kindLabel = (k: { element?: string; class?: string }): string => {
  const el = k.element?.replace("CET_", "").toLowerCase();
  return el ? el[0]!.toUpperCase() + el.slice(1) : CLASS_LABEL[k.class ?? ""] ?? "";
};
export const signed = (pct: number): string => `${pct < 0 ? "−" : "+"}${Math.round(Math.abs(pct) * 10) / 10}%`;

/** « Extreme League, phase 2 », « Main boss: Gornolf ». `all`: the boss's fights, a
 *  league of one phase doesn't say it. */
const fightLabel = (b: BossTarget, all: readonly { boss: BossTarget }[]): string =>
  b.role ? `${b.role === "main" ? "Main boss" : "Sub-boss"}: ${b.name ?? ""}` : [b.league, b.phase && all.filter((f) => f.boss.league === b.league).length > 1 && `phase ${b.phase}`].filter(Boolean).join(", ") || b.name || "";
const elementOf = (b: BossTarget): string => kindLabel({ element: b.element });

/** The ratings counted against the target. */
const DAMAGE_RATINGS = new Set(["dmg", "dmgs", "mcd", "mcds", "dmgh"]);

export type Targets = Pick<GameData, "bossTargets" | "teamBosses" | "chaosModuleOptions" | "gearEffects">;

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

export function TargetPanel({ picked, ofTeam: placed, hero, kit, team, game, ratingFilters = {}, dispatch }: {
  /** `SolverFilters.target`. */
  picked: TargetChoice | null | undefined;
  /** The target of the team's place, if any. */
  ofTeam?: TargetChoice;
  hero: TargetHeroDef | null;
  /** What the hero's attacks carry. */
  kit?: LaunchBuffs | null;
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
                          <span className="flex w-12 shrink-0 justify-center">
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
              <TargetNumbers numbers={numbers} hero={hero} kit={kit} />
            </>
          )}
        </div>
      )}
    </Panel>
  );
}

/** What the target comes down to for the hero: the last line of both panels. */
export function TargetNumbers({ numbers, hero, kit }: { numbers: DamageTarget | null; hero: TargetHeroDef | null; kit?: LaunchBuffs | null }) {
  if (!numbers) return null;
  // The best skill's own: an attack may always have the element advantage.
  const final = numbers.final * ((kit && hero && launchOf(kit, hero, numbers)?.mult) || 1);
  return (
    <div className="font-mono text-[10.5px] tabular-nums text-white/65" data-target-numbers="">
      {`DEF ${Math.round(numbers.def)} · damage rate ${signed(numbers.rate * 100)} · final ×${Math.round(final * 100) / 100}`}
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-[10px] uppercase tracking-wider text-white/50">{title}</div>
      {children}
    </div>
  );
}

export function Choice({ on, onClick, title, children }: { on: boolean; onClick: () => void; title?: string; children: ReactNode }) {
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
