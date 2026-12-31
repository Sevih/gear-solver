/**
 * « Change what it requires » on the preset at hand of « Re-optimize presets »
 * (sevih, 29/12): the Optimizer's own panels — the weapon, accessory and
 * Talisman wanted, the sets, the Chaos lines and effects — on the filters the preset was solved with, then
 * the preset is solved again. Nothing is kept here: the window asks whether
 * Apply keeps them.
 */
import { useMemo, useReducer, useState } from "react";
import type { GameData, Inventory } from "@gear-solver/core";
import { cx } from "../../design/cx.js";
import { CyanButton } from "../../design/Shell.js";
import { chaosBestRanks } from "../../lib/chaos/chaosPanel.js";
import { availableChaos } from "../../lib/chaos/chaosPick.js";
import { heroLookups } from "../../lib/presets/reoptimize.js";
import { solverFiltersReducer, type SolverFilters } from "../../lib/solver/builderFilters.js";
import { cloneFilters } from "../../lib/storage/heroFilters.js";
import { armorSetCatalogFromInventory } from "../builder/catalogs.js";
import { ChaosPanel } from "../builder/ChaosPanel.js";
import { SetsPanel } from "../builder/SetsPanel.js";
import { uniqueGearCatalog } from "../builder/uniqueGear.js";
import { UniqueGearPanel } from "../builder/UniqueGearPanel.js";

const TABS = [{ id: "gear", label: "Unique gear" }, { id: "sets", label: "Sets" }, { id: "chaos", label: "Chaos" }] as const;
type TabId = (typeof TABS)[number]["id"];

export function ReoptimizeEdit({ base, heroUid, leftOut, inventory, game, onSolve, onCancel }: {
  /** The filters the preset was solved with (`ReoptimizeOutcome.asked`). */
  base: SolverFilters;
  heroUid: string;
  /** The pieces its solve leaves out. */
  leftOut?: ReadonlySet<string>;
  inventory: Inventory;
  game: GameData | null;
  onSolve: (filters: SolverFilters) => void;
  onCancel: () => void;
}) {
  const [filters, dispatch] = useReducer(solverFiltersReducer, base, cloneFilters);
  const [tab, setTab] = useState<TabId>("gear");
  const heroClass = useMemo(() => heroLookups(inventory, game).classOf(heroUid), [inventory, game, heroUid]);
  const sets = useMemo(() => armorSetCatalogFromInventory(inventory, game), [inventory, game]);
  const chaosOwned = useMemo(() => chaosBestRanks(inventory.gear), [inventory]);
  const chaosAvailable = useMemo(() => chaosBestRanks(availableChaos(inventory.gear, { heroUid, heroClass, excludedHeroes: [], excludedPieceUids: leftOut })), [inventory, heroUid, heroClass, leftOut]);
  const { weaponEffectPicks: weapon, accessoryEffectPicks: accessory, talismanEffectPicks: talisman } = filters;
  const uniqueGear = useMemo(() => uniqueGearCatalog(inventory, game, heroClass, { weapon, accessory, talisman }), [inventory, game, heroClass, weapon, accessory, talisman]);
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-cyan-400/25 bg-black/20 p-2" data-reoptimize-edit="">
      <div role="tablist" className="flex items-center gap-1.5">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={cx(
            "h-7 rounded-md border px-2.5 text-[12.5px]",
            tab === t.id ? "border-cyan-400/50 bg-cyan-500/15 text-cyan-50" : "border-white/10 bg-white/3 text-zinc-300 hover:text-white",
          )}>{t.label}</button>
        ))}
        <button type="button" onClick={onCancel} className="ml-auto px-2 text-[12.5px] text-zinc-300 hover:text-white">Cancel</button>
        <CyanButton size="sm" onClick={() => onSolve(filters)}>Solve again</CyanButton>
      </div>
      <div className="overflow-x-auto">
        {tab === "gear" && <UniqueGearPanel catalog={uniqueGear} filters={filters} heroClass={heroClass} dispatch={dispatch} />}
        {tab === "sets" && <SetsPanel sets={sets} setPlans={filters.setPlans} excludedSets={filters.excludedSets} dispatch={dispatch} />}
        {tab === "chaos" && <ChaosPanel chaos={filters.chaos} game={game} heroClass={heroClass} available={chaosAvailable} owned={chaosOwned} dispatch={dispatch} />}
      </div>
    </div>
  );
}
