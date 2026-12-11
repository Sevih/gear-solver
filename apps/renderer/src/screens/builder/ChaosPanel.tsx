/**
 * Builder Chaos panel — the reco's Chaos reactor lines and module effects
 * (client 1.4.23), read-only; "Load reco" sets them, (clear) drops them.
 */
import type { Dispatch } from "react";
import type { GameData } from "@gear-solver/core";
import { GameText } from "../../design/GameText.js";
import { StatIcon } from "../../design/EquipmentIcon.js";
import { STAT } from "../../design/tokens.js";
import { ELEM_SUFFIX, type ChaosPrefs } from "../../lib/chaos/chaosPrefs.js";
import type { SolverAction } from "../../lib/solver/builderFilters.js";
import { Panel } from "./Panel.js";

/** `atkPct` → "ATK%", `dmgUp@elem` → "DMG+ vs element". */
export function reactorTokenLabel(token: string): string {
  const elem = token.endsWith(ELEM_SUFFIX);
  const stat = elem ? token.slice(0, -ELEM_SUFFIX.length) : token;
  const label = STAT[stat]?.label ?? stat;
  return elem ? `${label} vs element` : label;
}

/** The game's text of a module effect at its best level (level 1). */
function moduleEffectText(effect: string, game: GameData | null): string {
  const rows = Object.values(game?.chaosModuleOptions ?? {}).filter((o) => o.effect === effect);
  const best = rows.sort((a, b) => a.level - b.level)[0];
  return best?.desc ?? effect;
}

export function ChaosPanel({
  chaos, game, dispatch,
}: {
  chaos: ChaosPrefs | undefined;
  game: GameData | null;
  dispatch: Dispatch<SolverAction>;
}) {
  return (
    <Panel
      title="Chaos reactor & module"
      hint="From the outerpedia reco (Load reco). The solver picks the owned reactor whose lines best match the tiers, and the module of the hero's class carrying the first effect owned, at its best level. Without a reco: the reactor that scores best for the solve, the module of best level."
      action={
        chaos ? (
          <button
            type="button"
            onClick={() => dispatch({ type: "clearChaos" })}
            className="text-[10px] uppercase tracking-wider text-cyan-300 hover:text-cyan-200"
            title="Drop the reco's Chaos picks."
          >
            (clear)
          </button>
        ) : null
      }
      width="w-72"
    >
      {!chaos ? (
        <p className="text-[11px] text-white/70">No Chaos pick from a reco.</p>
      ) : (
        <div className="flex flex-col gap-2 text-[11px]">
          <div>
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-white/60">Reactor lines</div>
            {chaos.reactor.length === 0 ? (
              <p className="text-white/60">Any.</p>
            ) : (
              <ol className="flex flex-col gap-0.5">
                {chaos.reactor.map((tier, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-1">
                    <span className="w-4 shrink-0 font-mono text-white/50">{i + 1}.</span>
                    {tier.map((t) => (
                      <span key={t} className="inline-flex items-center gap-1 rounded-sm bg-white/6 px-1.5 py-0.5 text-white">
                        <StatIcon stat={t.endsWith(ELEM_SUFFIX) ? t.slice(0, -ELEM_SUFFIX.length) : t} size={12} />
                        {reactorTokenLabel(t)}
                      </span>
                    ))}
                  </li>
                ))}
              </ol>
            )}
          </div>
          <div>
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-white/60">Module effect</div>
            {chaos.module.length === 0 ? (
              <p className="text-white/60">Any (best level).</p>
            ) : (
              <ol className="flex flex-col gap-0.5">
                {chaos.module.map((e, i) => (
                  <li key={e} className="flex gap-1 text-white">
                    <span className="w-4 shrink-0 font-mono text-white/50">{i + 1}.</span>
                    <GameText text={moduleEffectText(e, game)} />
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}
