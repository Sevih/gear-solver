/**
 * Heroes tab — two sub-tabs (sevih, 17/12): Progress (where each followed hero
 * stands against the maximum) and Stats and gear (the hero cards). The view is
 * kept for the session (`gs.heroes.view`). While nothing is captured, both
 * show the first-capture steps.
 */
import type { AccountStock } from "@gear-solver/core";
import { cx } from "../../design/cx.js";
import { jsonOneOf, useSessionState } from "../../hooks/usePersistedState.js";
import type { PresetHeroesMap } from "../../lib/storage/presetHeroes.js";
import type { PresetRank } from "../../lib/storage/presetPriority.js";
import type { HeroGoals } from "../../lib/storage/heroGoals.js";
import type { TrackedHeroes } from "../../lib/storage/trackedHeroes.js";
import { BuildsScreen, type BuildsScreenProps } from "../BuildsScreen.js";
import { FirstCapture } from "../FirstCapture.js";
import { ProgressView } from "./ProgressView.js";

export type HeroesView = "progress" | "stats";
const HEROES_VIEWS: { id: HeroesView; label: string }[] = [
  { id: "progress", label: "Progress" },
  { id: "stats",    label: "Stats and gear" },
];
const HEROES_VIEW_CODEC = jsonOneOf<HeroesView>(HEROES_VIEWS.map((v) => v.id));

export interface HeroesScreenProps extends BuildsScreenProps {
  /** The presets' ranks and reference heroes: the Progress order. */
  presetRank: PresetRank;
  presetHeroes: PresetHeroesMap;
  /** Item stacks and gold of the capture, for the costs. */
  stock: AccountStock | null;
  /** The heroes followed in Progress (Settings › Presets & heroes). */
  tracked: TrackedHeroes;
  /** What each hero's maximum leaves out, and its setter. */
  goals: HeroGoals;
  onGoalsChange: (update: (goals: HeroGoals) => HeroGoals) => void;
  /** Opens Settings on Heroes. */
  onOpenHeroSettings: () => void;
}

export function HeroesScreen({ presetRank, presetHeroes, stock, tracked, goals, onGoalsChange, onOpenHeroSettings, ...stats }: HeroesScreenProps) {
  const [view, setView] = useSessionState<HeroesView>("gs.heroes.view", "progress", HEROES_VIEW_CODEC);

  if (!stats.inventory) return <FirstCapture steam={stats.steam} onOpenSetup={stats.onOpenSetup} />;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 px-4 pt-2">
        <div className="flex items-center gap-1 border-b border-white/6">
          {HEROES_VIEWS.map((v) => {
            const active = view === v.id;
            return (
              <button
                key={v.id}
                type="button"
                aria-pressed={active}
                onClick={() => setView(v.id)}
                className={cx(
                  "relative px-3 py-2 text-[12.5px] font-semibold transition-colors",
                  active ? "text-cyan-200" : "text-white hover:text-cyan-100",
                )}
              >
                {v.label}
                {active && <span className="absolute inset-x-0 -bottom-px h-0.5 bg-cyan-400" />}
              </button>
            );
          })}
        </div>
      </div>
      <div className="min-h-0 flex-1">
        {view === "stats"
          ? <BuildsScreen {...stats} />
          : (
            <ProgressView
              inventory={stats.inventory} game={stats.game} presetRank={presetRank} presetHeroes={presetHeroes}
              stock={stock} tracked={tracked} goals={goals} onGoalsChange={onGoalsChange}
              onOptimize={stats.onOptimize} onOpenHeroSettings={onOpenHeroSettings}
            />
          )}
      </div>
    </div>
  );
}
