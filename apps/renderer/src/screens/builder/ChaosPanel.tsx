/**
 * Builder Chaos panel — the reactor lines and module effects the solve asks
 * for (client 1.4.23). "Load reco" fills them from the outerpedia reco; they
 * are edited here by hand too, with or without a reco: each reactor line in
 * a tier (1 = best) or none, the module effects of the hero's class in an
 * ordered OR-list (click order). (clear) drops them all.
 */
import type { Dispatch } from "react";
import type { GameData } from "@gear-solver/core";
import { GameText } from "../../design/GameText.js";
import { StatIcon } from "../../design/EquipmentIcon.js";
import { STAT } from "../../design/tokens.js";
import { cx } from "../../design/cx.js";
import { CLASSES } from "../../lib/gear/overviewStats.js";
import {
  ELEM_SUFFIX, REACTOR_TOKENS, moduleEffectsOfClass, reactorTierOf, type ChaosPrefs,
} from "../../lib/chaos/chaosPrefs.js";
import type { SolverAction } from "../../lib/solver/builderFilters.js";
import { Panel } from "./Panel.js";

/** `atkPct` → "ATK%", `dmgUp@elem` → "DMG+ vs element". */
export function reactorTokenLabel(token: string): string {
  const elem = token.endsWith(ELEM_SUFFIX);
  const stat = elem ? token.slice(0, -ELEM_SUFFIX.length) : token;
  const label = STAT[stat]?.label ?? stat;
  return elem ? `${label} vs element` : label;
}

/** Tier buttons shown per reactor line: 3, or as many as the reco's tiers. */
function tierCount(chaos: ChaosPrefs | undefined): number {
  return Math.max(3, chaos?.reactor.length ?? 0);
}

export function ChaosPanel({
  chaos, game, heroClass, dispatch,
}: {
  chaos: ChaosPrefs | undefined;
  game: GameData | null;
  /** The hero's class (`CCT_*`): the module effects offered. Null → every
   *  class's, grouped. */
  heroClass: string | null;
  dispatch: Dispatch<SolverAction>;
}) {
  const tiers = tierCount(chaos);
  const offered = moduleEffectsOfClass(game, heroClass);
  const picked = chaos?.module ?? [];
  // A picked effect the list doesn't offer (another class's, from a reco or
  // a hero switch) stays shown so it can be taken out.
  const extra = picked.filter((e) => !offered.some((o) => o.effect === e));
  const groups = heroClass
    ? [{ id: heroClass, label: null as string | null, effects: offered }]
    : CLASSES.map((c) => ({ id: c.id, label: c.label as string | null, effects: offered.filter((o) => o.classLimit === c.id) }))
      .filter((g) => g.effects.length > 0);

  return (
    <Panel
      title="Chaos reactor & module"
      hint="Set by Load reco, or by hand here. Reactor: put each line you want in a tier (1 = best, as the substat priority's tiers); the solver picks the owned reactor whose lines best fill the tiers. Module: click the effects you want, in order; the solver takes the module of the hero's class carrying the first effect owned, at its best level. Nothing set: the reactor that scores best for the solve, the module of best level."
      hintWidth={320}
      action={
        chaos ? (
          <button
            type="button"
            onClick={() => dispatch({ type: "clearChaos" })}
            className="text-[10px] uppercase tracking-wider text-cyan-300 hover:text-cyan-200"
            title="Drop every Chaos pick."
          >
            (clear)
          </button>
        ) : null
      }
      width="w-80"
    >
      <div className="flex flex-col gap-2 text-[11px]">
        <div>
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-white/60">Reactor lines</div>
          <div className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-0.5">
            {REACTOR_TOKENS.map((token) => {
              const tier = reactorTierOf(chaos, token);
              return (
                <ReactorLineRow
                  key={token}
                  token={token}
                  tier={tier}
                  tiers={tiers}
                  onPick={(t) => dispatch({ type: "setChaosReactorTier", token, tier: t === tier ? null : t })}
                />
              );
            })}
          </div>
        </div>
        <div>
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-white/60">Module effect</div>
          {offered.length === 0 && extra.length === 0 ? (
            <p className="text-white/60">No module effect in the game data.</p>
          ) : (
            <div className="flex flex-col gap-1">
              {groups.map((g) => (
                <div key={g.id} className="flex flex-col gap-0.5">
                  {g.label && <div className="text-[9.5px] uppercase tracking-wider text-white/45">{g.label}</div>}
                  {g.effects.map((o) => (
                    <ModuleEffectRow
                      key={o.effect}
                      text={o.desc ?? o.effect}
                      order={picked.indexOf(o.effect)}
                      onToggle={() => dispatch({ type: "toggleChaosModule", effect: o.effect })}
                    />
                  ))}
                </div>
              ))}
              {extra.map((e) => (
                <ModuleEffectRow
                  key={e}
                  text={moduleEffectsOfClass(game, null).find((o) => o.effect === e)?.desc ?? e}
                  order={picked.indexOf(e)}
                  note="not this hero's class"
                  onToggle={() => dispatch({ type: "toggleChaosModule", effect: e })}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </Panel>
  );
}

function ReactorLineRow({ token, tier, tiers, onPick }: {
  token: string;
  tier: number | null;
  tiers: number;
  onPick: (tier: number) => void;
}) {
  const stat = token.endsWith(ELEM_SUFFIX) ? token.slice(0, -ELEM_SUFFIX.length) : token;
  return (
    <>
      <span className={cx("inline-flex min-w-0 items-center gap-1", tier == null ? "text-white/60" : "text-white")}>
        <StatIcon stat={stat} size={12} />
        <span className="truncate">{reactorTokenLabel(token)}</span>
      </span>
      <span className="flex gap-0.5">
        {Array.from({ length: tiers }, (_, i) => (
          <button
            key={i}
            type="button"
            onClick={() => onPick(i)}
            aria-pressed={tier === i}
            title={tier === i ? "Click again to take this line out" : `Tier ${i + 1}`}
            className={cx(
              "h-5 w-5 rounded-sm border font-mono text-[10px] tabular-nums transition-colors",
              tier === i
                ? "border-cyan-400/60 bg-cyan-500/25 text-cyan-100"
                : "border-white/8 bg-white/3 text-white/55 hover:text-white",
            )}
          >
            {i + 1}
          </button>
        ))}
      </span>
    </>
  );
}

function ModuleEffectRow({ text, order, note, onToggle }: {
  text: string;
  /** Position in the OR-list, -1 when not picked. */
  order: number;
  note?: string;
  onToggle: () => void;
}) {
  const on = order >= 0;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={on}
      title={on ? "Click to take this effect out" : "Click to add this effect after the ones picked"}
      className={cx(
        "flex items-start gap-1.5 rounded-sm border px-1.5 py-1 text-left transition-colors",
        on ? "border-cyan-400/50 bg-cyan-500/12 text-white" : "border-white/6 bg-white/2 text-white/65 hover:text-white",
      )}
    >
      <span className={cx("w-4 shrink-0 font-mono tabular-nums", on ? "text-cyan-200" : "text-white/30")}>{on ? `${order + 1}.` : "·"}</span>
      <span className="min-w-0">
        <GameText text={text} />
        {note && <span className="ml-1 text-[10px] italic text-amber-200/80">({note})</span>}
      </span>
    </button>
  );
}
