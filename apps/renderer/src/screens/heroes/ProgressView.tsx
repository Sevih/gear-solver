/**
 * Heroes › Progress — the followed heroes as a portrait grid, as in game: the
 * preset heroes first in rank order, then the others; the hero picked shows
 * each axis against its maximum and what it still costs, next to the shopping
 * list of them all. Under each hero, in words, what is left to raise: what
 * the stock can max now (the heroes before served first), what is almost
 * there, what is short.
 */
import { useMemo } from "react";
import type { AccountStock, GameData, Inventory } from "@gear-solver/core";
import { CyanButton } from "../../design/Shell.js";
import { CharacterPortrait } from "../../design/EquipmentIcon.js";
import { cx } from "../../design/cx.js";
import { axisMarks, farmRows, payableAxes, payHeroes, StockPool, type HeroCost, type PaidLine } from "../../lib/heroes/heroCosts.js";
import { heroMatches } from "../../lib/heroes/heroName.js";
import { heroProgressRows, presetHeroPlaces, progressOrder, type HeroProgressRow } from "../../lib/heroes/heroProgress.js";
import { isAxisExcluded, setAxisExcluded, setAxisTarget, setGiftExcluded, type HeroGoals } from "../../lib/storage/heroGoals.js";
import { TREE_LABEL, type GiftNodeState } from "../../lib/heroes/personalGift.js";
import type { PresetHeroesMap } from "../../lib/storage/presetHeroes.js";
import type { PresetRank } from "../../lib/storage/presetPriority.js";
import { isTracked, type TrackedHeroes } from "../../lib/storage/trackedHeroes.js";
import { FarmPanel, GoodsIcon, goodsOf } from "./FarmPanel.js";
import { AxisLegend, AxisMarks } from "./AxisMarks.js";
import { num } from "../../lib/format.js";
import { jsonOneOf, useSessionState } from "../../hooks/usePersistedState.js";
import { useScrollMemory } from "../../hooks/useScrollMemory.js";

type Shown = "all" | "left" | "maxed";
const SHOWN: { id: Shown; label: string }[] = [
  { id: "left", label: "To raise" },
  { id: "maxed", label: "Maxed" },
  { id: "all", label: "All" },
];

const SHOWN_CODEC = jsonOneOf<Shown>(SHOWN.map((s) => s.id));

export interface ProgressViewProps {
  inventory: Inventory;
  game: GameData | null;
  /** The presets' ranks and reference heroes: who comes first. */
  presetRank: PresetRank;
  presetHeroes: PresetHeroesMap;
  stock: AccountStock | null;
  tracked: TrackedHeroes;
  /** What each hero's maximum leaves out (`heroGoals.ts`), set in the hero's detail. */
  goals: HeroGoals;
  onGoalsChange: (update: (goals: HeroGoals) => HeroGoals) => void;
  onOptimize: (heroUid: string) => void;
  onOpenHeroSettings: () => void;
}

export function ProgressView({ inventory, game, presetRank, presetHeroes, stock, tracked, goals, onGoalsChange, onOptimize, onOpenHeroSettings }: ProgressViewProps) {
  // Kept while the app runs: « Optimize → » leaves this screen, coming back
  // finds the same list, at the same place.
  const [query, setQuery] = useSessionState("gs.heroes.progress.query", "");
  const [shown, setShown] = useSessionState<Shown>("gs.heroes.progress.shown", "all", SHOWN_CODEC);
  const [picked, setPicked] = useSessionState<string | null>("gs.heroes.progress.picked", null);
  const scroll = useScrollMemory("heroes progress");

  const followed = useMemo(
    () => (game ? heroProgressRows(inventory, game, presetHeroPlaces(inventory, game, presetRank, presetHeroes), goals) : [])
      .filter((r) => isTracked(tracked, { charId: r.char.charId, star: r.baseStar })),
    [inventory, game, presetRank, presetHeroes, tracked, goals],
  );
  // Paid over every hero followed, whatever the filters show.
  const farm = useMemo(() => {
    const growth = game?.heroGrowth;
    if (!game || !growth || !stock) return null;
    const order = progressOrder(followed);
    const pool = () => new StockPool(stock, game.chests);
    const whole = pool();
    const costs = payHeroes([...order.preset, ...order.others], game, growth, pool());
    return {
      costs, drawn: whole.drawn, chestGold: whole.chestGold,
      preset: order.preset.length > 0 ? farmRows(order.preset, costs, game, growth, whole) : null,
      all: farmRows(followed, costs, game, growth, whole),
    };
  }, [followed, game, stock]);
  const { preset, others } = useMemo(
    () => progressOrder(followed.filter((r) =>
      (shown === "all" || (shown === "left") === (r.left.length > 0)) && heroMatches(r.char, game, query))),
    [followed, shown, query, game],
  );
  const toRaise = followed.filter((r) => r.left.length > 0).length;
  // The hero picked while the list shows it, else the first one still to raise.
  const list = [...preset, ...others];
  const selected = list.find((r) => r.char.uid === picked) ?? list.find((r) => r.left.length > 0) ?? list[0] ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 px-6 pb-6 pt-4">
      <div className="flex shrink-0 flex-wrap items-center gap-3 text-[13px]">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search hero…"
          aria-label="Search hero"
          className="h-8 w-44 rounded-md border border-white/7 bg-black/30 px-2 text-zinc-200 outline-none placeholder:text-zinc-400 focus:border-cyan-400/40"
        />
        <div className="inline-flex overflow-hidden rounded-md border border-white/12">
          {SHOWN.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={shown === s.id}
              onClick={() => setShown(s.id)}
              className={cx("h-8 px-3 font-semibold", shown === s.id ? "bg-cyan-400/14 text-cyan-300" : "text-zinc-400 hover:text-zinc-200")}
            >{s.label}</button>
          ))}
        </div>
        {/* Nothing to count without heroes or game data: the list says which. */}
        {game && inventory.characters.length > 0 && (
          <>
            <span className="text-zinc-300">{toRaise} to raise, {followed.length - toRaise} maxed</span>
            {farm && <AxisLegend />}
            <button type="button" onClick={onOpenHeroSettings} className="ml-auto text-zinc-300 underline underline-offset-2 hover:text-white">
              {followed.length} of {inventory.characters.length} heroes followed
            </button>
          </>
        )}
      </div>

      <div className="flex min-h-0 flex-1 gap-4">
        <div {...scroll} className="min-h-0 min-w-0 flex-1 overflow-y-auto pr-2">
          {list.length === 0 && (
            <p className="py-16 text-center text-[12.5px] text-white/65">
              {inventory.characters.length === 0 ? "No hero in the last capture."
                : !game ? "The game data is missing. Sync it in Settings › Data & updates."
                : followed.length === 0 ? "No hero followed. Choose them in Settings › Presets & heroes."
                : "No hero matches the current filters."}
            </p>
          )}
          <HeroGrid game={game} title="Preset heroes" rows={preset} costs={farm?.costs} selectedUid={selected?.char.uid ?? null} onPick={setPicked} />
          <HeroGrid game={game} title="Other heroes" rows={others} costs={farm?.costs} selectedUid={selected?.char.uid ?? null} onPick={setPicked} />
        </div>
        {game && followed.length > 0 && (
          <div className="flex w-96 shrink-0 flex-col gap-4 overflow-y-auto xl:w-auto xl:flex-row xl:overflow-visible">
            {selected && (
              <HeroDetail
                game={game} row={selected} cost={farm?.costs.get(selected.char.uid) ?? null} onOptimize={onOptimize}
                axisOff={(axis) => isAxisExcluded(goals, selected.char.charId, axis)}
                onExclude={(axis, off) => onGoalsChange((g) => setAxisExcluded(g, selected.char.charId, axis, off))}
                onExcludeGift={(key, off) => onGoalsChange((g) => setGiftExcluded(g, selected.char.charId, key, off))}
                onTarget={(axis, value) => onGoalsChange((g) => setAxisTarget(g, selected.char.charId, axis, value))}
              />
            )}
            <div className="xl:w-100 xl:overflow-y-auto">
              {farm
                ? <FarmPanel game={game} preset={farm.preset} all={farm.all} drawn={farm.drawn} chestGold={farm.chestGold} />
                : <p className="rounded-xl border border-white/8 bg-white/3 p-4 text-[12.5px] text-zinc-300">The costs arrive with a game data update (Settings › Data & updates).</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function HeroGrid({ game, title, rows, costs, selectedUid, onPick }: {
  game: GameData | null;
  title: string;
  rows: HeroProgressRow[];
  costs: ReadonlyMap<string, HeroCost> | undefined;
  selectedUid: string | null;
  onPick: (uid: string) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="mb-4">
      <h2 className="mb-2 text-[12.5px] font-semibold text-white">{title} <span className="font-normal text-zinc-400">{rows.length}</span></h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2">
        {rows.map((r) => {
          const maxed = r.left.length === 0;
          const cost = costs?.get(r.char.uid);
          const status = cost?.status;
          const marks = game ? axisMarks(r, cost) : [];
          return (
            <button
              key={r.char.uid}
              type="button"
              aria-pressed={r.char.uid === selectedUid}
              onClick={() => onPick(r.char.uid)}
              className={cx(
                "flex min-w-0 flex-col items-center gap-1 rounded-lg border px-0.5 py-1.5 text-center",
                r.char.uid === selectedUid ? "border-cyan-400/70 bg-cyan-500/10" : "border-transparent bg-white/4 hover:bg-white/8",
              )}
            >
              <CharacterPortrait
                charId={r.displayCharId} name={r.name} cls={r.cls} element={r.element}
                level={r.level} transStar={r.char.stars} basicStar={r.baseStar} size={64}
                className={cx(maxed && "opacity-60")}
              />
              <span className="w-full px-1 text-[12.5px] leading-tight text-white">{r.rank != null && <span className="text-zinc-400">{r.rank} </span>}{r.name}</span>
              {(maxed || status === "ready") && <span title={maxed ? "Nothing left to raise" : "Your stock is enough for everything left"} className="text-[12px] font-semibold text-emerald-300">{maxed ? "Maxed" : "Ready"}</span>}
              <AxisMarks marks={marks} />
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** At its maximum, nothing to set: listed last, on one line. */
const isDone = (a: HeroProgressRow["axes"][number]) => a.done >= 1 && !a.excluded && a.max == null;

function HeroDetail({ game, row, cost, onOptimize, axisOff, onExclude, onExcludeGift, onTarget }: {
  game: GameData;
  row: HeroProgressRow;
  cost: HeroCost | null;
  onOptimize: (heroUid: string) => void;
  /** Whether the player left the whole axis out (a Personal Gift with all its
   *  nodes left out is excluded too, but not this way). */
  axisOff: (axis: string) => boolean;
  /** Leaves an axis out of the maximum, or back in. */
  onExclude: (axis: string, off: boolean) => void;
  /** The same for a Personal Gift tree (its key) or node (its id). */
  onExcludeGift: (key: string, off: boolean) => void;
  /** Aims an axis below its maximum, or back at it (`null`). */
  onTarget: (axis: string, value: number | null) => void;
}) {
  const payable = new Set(payableAxes(row, cost).map((a) => a.id));
  return (
    <section className="w-full shrink-0 rounded-xl xl:max-h-full xl:w-96 xl:self-start xl:overflow-y-auto border border-white/8 bg-white/3 p-4">
      <div className="mb-3 flex items-center gap-3">
        <CharacterPortrait
          charId={row.displayCharId} name={row.name} cls={row.cls} element={row.element}
          level={row.level} transStar={row.char.stars} basicStar={row.baseStar} size={72}
        />
        <h2 className="min-w-0 flex-1 text-[15px] font-bold text-white">{row.name}</h2>
        <CyanButton size="sm" onClick={() => onOptimize(row.char.uid)}>Optimize →</CyanButton>
      </div>
      {row.left.length === 0 && <p className="mb-3 text-[12.5px] text-emerald-300">Nothing left to raise.</p>}
      {cost?.status === "unknown" && (
        <p className="mb-3 text-[12.5px] text-zinc-300">The app can't tell if your stock is enough for everything here.</p>
      )}
      <ul className="flex flex-col gap-2.5">
        {[...row.axes].sort((a, b) => Number(isDone(a)) - Number(isDone(b))).map((a) => (
          <li key={a.id} className={cx(a.excluded && "opacity-60")}>
            <div className="flex justify-between text-[12.5px]">
              <span className="text-white">{a.label}{payable.has(a.id) && <span className="text-[12px] text-emerald-300"> enough in stock</span>}</span>
              {a.done < 1
                ? <span className="text-zinc-300">{a.now} → <span className="font-semibold text-amber-300">{a.goal}</span>{a.max && <span className="text-zinc-400"> / {a.max}</span>}</span>
                : <span className="text-emerald-300">{a.now}{a.max && <span className="text-zinc-400"> / {a.max}</span>}</span>}
            </div>
            {!isDone(a) && <div className="mt-1 h-1 rounded-full bg-white/10">
              <div className={cx("h-1 rounded-full", a.done < 1 ? "bg-cyan-400" : "bg-emerald-400/70")} style={{ width: `${a.done * 100}%` }} />
            </div>}
            {cost && a.done < 1 && !a.excluded && !cost.axes[a.id] && <p className="mt-1.5 text-[12px] text-zinc-400">Cost not in the game data.</p>}
            {!a.excluded && <CostLines game={game} lines={cost?.axes[a.id]} />}
            {a.choices && (a.done < 1 || a.excluded || a.max) && (
              <div className="mt-1.5 flex items-center justify-between gap-2 text-[12px] text-zinc-300">
                <span>{a.excluded ? "Not counted: struck through, no cost." : a.max ? "Target below the maximum." : ""}</span>
                <label className="flex items-center gap-1.5">
                  Aim for
                  <select
                    aria-label={`${a.label}: aim for`}
                    value={axisOff(a.id) ? "off" : a.max ? String(a.aim) : "max"}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === "off") onExclude(a.id, true);
                      else onTarget(a.id, v === "max" ? null : Number(v));
                    }}
                    className="rounded border border-white/15 bg-zinc-900 px-1 py-px text-white"
                  >
                    <option value="max">Max</option>
                    {a.choices.map((c) => <option key={c.value} value={String(c.value)}>{c.label}</option>)}
                    <option value="off">Not counted</option>
                  </select>
                </label>
              </div>
            )}
            {!a.choices && (a.done < 1 || a.excluded) && (
              <div className="mt-1.5 flex items-center justify-between gap-2 text-[12px] text-zinc-300">
                <span>{a.excluded ? "Not counted: struck through, no cost." : ""}</span>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" checked={!axisOff(a.id)} onChange={(e) => onExclude(a.id, !e.target.checked)} className="accent-cyan-400" />
                  Aim for max
                </label>
              </div>
            )}
            {a.gift && !axisOff(a.id) && <GiftTrees nodes={a.gift} onExclude={onExcludeGift} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The three Personal Gift trees: each one, and each of its nodes, in or out
 *  of the maximum (sevih, 18/12, board D). */
function GiftTrees({ nodes, onExclude }: { nodes: readonly GiftNodeState[]; onExclude: (key: string, off: boolean) => void }) {
  const trees = [...new Set(nodes.map((n) => n.tree))];
  return (
    <div className="mt-2 flex flex-col gap-1.5">
      {trees.map((tree) => {
        const own = nodes.filter((n) => n.tree === tree);
        const treeOff = own.every((n) => n.excluded);
        // Back in: the tree and the nodes left out one by one.
        const setTree = (on: boolean) => {
          onExclude(tree, !on);
          if (on) for (const n of own) if (n.excluded) onExclude(n.id, false);
        };
        const left = own.filter((n) => !n.excluded).reduce((s, n) => s + n.goal - n.now, 0);
        return (
          <div key={tree} className={cx("rounded-lg border border-white/8 px-2 py-1.5", treeOff && "opacity-60")}>
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-white">{TREE_LABEL[tree] ?? tree} <span className="text-zinc-400">{treeOff ? "not counted" : left > 0 ? `${left} level${left === 1 ? "" : "s"} to go` : "maxed"}</span></span>
              <label className="flex cursor-pointer items-center gap-1.5 text-zinc-300">
                <input type="checkbox" aria-label={`${TREE_LABEL[tree] ?? tree} tree`} checked={!treeOff} onChange={(e) => setTree(e.target.checked)} className="accent-cyan-400" />
                Tree
              </label>
            </div>
            {!treeOff && (
              <div className="mt-1 flex flex-wrap gap-1">
                {own.map((n) => (
                  <button
                    key={n.id} type="button" aria-pressed={!n.excluded}
                    title={n.excluded ? `${n.name}: not counted, click to aim for it again` : `${n.name}: click to leave it out`}
                    onClick={() => onExclude(n.id, !n.excluded)}
                    className={cx(
                      "rounded border px-1.5 py-px text-[12px]",
                      n.excluded ? "border-white/10 text-zinc-400 line-through" : n.now >= n.goal ? "border-emerald-400/40 text-emerald-300" : "border-cyan-400/40 text-white",
                    )}
                  >
                    {n.name.replace(/^Sub: /, "")} <span className="font-mono">{n.now}{n.excluded || n.now >= n.goal ? "" : `→${n.goal}`}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function CostLines({ game, lines }: { game: GameData; lines: PaidLine[] | undefined }) {
  if (!lines?.length) return null;
  return (
    <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
      {lines.map((l) => {
        const { label, icon } = goodsOf(game, l.kind, l.id);
        return (
          <li key={`${l.kind}${l.id ?? ""}`} className="flex items-center gap-1.5 text-[12px]">
            <GoodsIcon icon={icon} className="h-5 w-5" />
            <span><span className="text-white">{num(l.need)}</span> <span className="text-zinc-400">{label}</span>
              {l.short == null ? <span className="text-zinc-300"> ? in stock</span> : null}
              {l.short ? <span className="text-rose-300"> {l.short === l.need ? "none left" : `${num(l.short)} short`}</span> : null}</span>
          </li>
        );
      })}
    </ul>
  );
}
