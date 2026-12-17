/**
 * Heroes › Progress — the followed heroes as a portrait grid, as in game: the
 * preset heroes first in rank order, then the others; the hero picked shows
 * each axis against its maximum.
 */
import { useMemo, useState } from "react";
import type { GameData, Inventory } from "@gear-solver/core";
import { CyanButton } from "../../design/Shell.js";
import { CharacterPortrait } from "../../design/EquipmentIcon.js";
import { cx } from "../../design/cx.js";
import { heroMatches } from "../../lib/heroes/heroName.js";
import { heroProgressRows, presetHeroPlaces, progressOrder, type HeroProgressRow } from "../../lib/heroes/heroProgress.js";
import type { PresetHeroesMap } from "../../lib/storage/presetHeroes.js";
import type { PresetRank } from "../../lib/storage/presetPriority.js";
import { isTracked, type TrackedHeroes } from "../../lib/storage/trackedHeroes.js";

type Shown = "all" | "left" | "maxed";
const SHOWN: { id: Shown; label: string }[] = [
  { id: "left", label: "To raise" },
  { id: "maxed", label: "Maxed" },
  { id: "all", label: "All" },
];

export interface ProgressViewProps {
  inventory: Inventory;
  game: GameData | null;
  /** The presets' ranks and reference heroes: who comes first. */
  presetRank: PresetRank;
  presetHeroes: PresetHeroesMap;
  tracked: TrackedHeroes;
  onOptimize: (heroUid: string) => void;
  onOpenHeroSettings: () => void;
}

export function ProgressView({ inventory, game, presetRank, presetHeroes, tracked, onOptimize, onOpenHeroSettings }: ProgressViewProps) {
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState<Shown>("all");
  const [picked, setPicked] = useState<string | null>(null);

  const followed = useMemo(
    () => (game ? heroProgressRows(inventory, game, presetHeroPlaces(inventory, game, presetRank, presetHeroes)) : [])
      .filter((r) => isTracked(tracked, { charId: r.char.charId, star: r.baseStar })),
    [inventory, game, presetRank, presetHeroes, tracked],
  );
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
      <div className="flex shrink-0 flex-wrap items-center gap-3 text-[11.5px]">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search hero…"
          aria-label="Search hero"
          className="h-7 w-40 rounded-md border border-white/7 bg-black/30 px-2 text-zinc-200 outline-none placeholder:text-zinc-400 focus:border-cyan-400/40"
        />
        <div className="inline-flex overflow-hidden rounded-md border border-white/12">
          {SHOWN.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={shown === s.id}
              onClick={() => setShown(s.id)}
              className={cx("px-3 py-1 font-semibold", shown === s.id ? "bg-cyan-400/14 text-cyan-300" : "text-zinc-400 hover:text-zinc-200")}
            >{s.label}</button>
          ))}
        </div>
        {/* Nothing to count without heroes or game data: the list says which. */}
        {game && inventory.characters.length > 0 && (
          <>
            <span className="text-zinc-300">{toRaise} to raise, {followed.length - toRaise} maxed</span>
            <button type="button" onClick={onOpenHeroSettings} className="ml-auto text-zinc-300 underline underline-offset-2 hover:text-white">
              {followed.length} of {inventory.characters.length} heroes followed
            </button>
          </>
        )}
      </div>

      <div className="flex min-h-0 flex-1 gap-4">
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto pr-2">
          {list.length === 0 && (
            <p className="py-16 text-center text-[12px] italic text-white/65">
              {inventory.characters.length === 0 ? "No hero in the last capture."
                : !game ? "The game data is missing. Sync it in Settings › Data & updates."
                : followed.length === 0 ? "No hero followed. Choose them in Settings › Heroes."
                : "No hero matches the current filters."}
            </p>
          )}
          <HeroGrid title="Preset heroes" rows={preset} selectedUid={selected?.char.uid ?? null} onPick={setPicked} />
          <HeroGrid title="Other heroes" rows={others} selectedUid={selected?.char.uid ?? null} onPick={setPicked} />
        </div>
        {selected && <HeroDetail row={selected} onOptimize={onOptimize} />}
      </div>
    </div>
  );
}

function HeroGrid({ title, rows, selectedUid, onPick }: {
  title: string;
  rows: HeroProgressRow[];
  selectedUid: string | null;
  onPick: (uid: string) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="mb-4">
      <h2 className="mb-2 text-[12px] font-semibold text-white">{title} <span className="font-normal text-zinc-400">{rows.length}</span></h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2">
        {rows.map((r) => {
          const maxed = r.left.length === 0;
          return (
            <button
              key={r.char.uid}
              type="button"
              aria-pressed={r.char.uid === selectedUid}
              onClick={() => onPick(r.char.uid)}
              className={cx(
                "flex min-w-0 flex-col items-center gap-1 rounded-lg border p-1.5 text-center",
                r.char.uid === selectedUid ? "border-cyan-400/70 bg-cyan-500/10" : "border-transparent bg-white/4 hover:bg-white/8",
              )}
            >
              <CharacterPortrait
                charId={r.displayCharId} name={r.name} cls={r.cls} element={r.element}
                level={r.level} transStar={r.char.stars} basicStar={r.baseStar} size={64}
                className={cx(maxed && "opacity-60")}
              />
              <span className="line-clamp-2 w-full text-[11px] leading-tight text-white">{r.rank != null && <span className="font-mono text-zinc-400">{r.rank} </span>}{r.name}</span>
              <span className={cx("text-[10.5px] font-semibold", maxed ? "text-emerald-300" : "text-amber-300")}>
                {maxed ? "Max" : `${r.left.length} to raise`}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function HeroDetail({ row, onOptimize }: { row: HeroProgressRow; onOptimize: (heroUid: string) => void }) {
  return (
    <section className="w-96 shrink-0 self-start overflow-y-auto rounded-xl border border-white/8 bg-white/3 p-4">
      <div className="mb-3 flex items-center gap-3">
        <CharacterPortrait
          charId={row.displayCharId} name={row.name} cls={row.cls} element={row.element}
          level={row.level} transStar={row.char.stars} basicStar={row.baseStar} size={72}
        />
        <h2 className="min-w-0 flex-1 text-[15px] font-bold text-white">{row.name}</h2>
        <CyanButton size="sm" onClick={() => onOptimize(row.char.uid)}>Optimize →</CyanButton>
      </div>
      {row.left.length === 0 && <p className="mb-3 text-[12px] text-emerald-300">Nothing left to raise.</p>}
      <ul className="flex flex-col gap-2.5">
        {row.axes.map((a) => (
          <li key={a.id}>
            <div className="flex justify-between text-[12px]">
              <span className="text-white">{a.label}</span>
              {a.done < 1
                ? <span className="font-mono text-zinc-300">{a.now} → <span className="font-semibold text-amber-300">{a.goal}</span></span>
                : <span className="font-mono text-emerald-300">{a.now}</span>}
            </div>
            <div className="mt-1 h-1 rounded-full bg-white/10">
              <div className={cx("h-1 rounded-full", a.done < 1 ? "bg-cyan-400" : "bg-emerald-400/70")} style={{ width: `${a.done * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
