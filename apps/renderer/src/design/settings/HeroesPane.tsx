/**
 * Settings › Presets & heroes, second part — the heroes followed in Heroes › Progress: a switch per
 * base rarity for all of them at once, then hero by hero.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { effectiveCharacter, type GameData, type Inventory } from "@gear-solver/core";
import { displayNameOf, heroMatches } from "../../lib/heroes/heroName.js";
import {
  ALL_TRACKED, BASE_STARS, isTracked, setHeroTracked, setStarTracked, type TrackedHeroes,
} from "../../lib/storage/trackedHeroes.js";
import { cx } from "../cx.js";
import { CharacterPortrait } from "../EquipmentIcon.js";
import { SectionStrip, Switch } from "./SettingsControls.js";

export interface HeroesSettings {
  inventory: Inventory | null;
  game: GameData | null;
  tracked: TrackedHeroes;
  setTracked: (next: TrackedHeroes) => void;
}

export function HeroesPane({ heroes: { inventory, game, tracked, setTracked }, scrollTo = false }: {
  heroes: HeroesSettings;
  /** Opened from the Heroes tab: bring this part of the pane into view. */
  scrollTo?: boolean;
}) {
  const top = useRef<HTMLDivElement | null>(null);
  useEffect(() => { if (scrollTo) top.current?.scrollIntoView({ block: "start" }); }, [scrollTo]);
  const [query, setQuery] = useState("");
  const roster = useMemo(() => (inventory?.characters ?? []).map((char) => {
    const { charId: displayCharId, def } = effectiveCharacter(char, game?.characters);
    return {
      char, charId: char.charId, star: game?.characters[String(char.charId)]?.star ?? null,
      displayCharId, name: displayNameOf(char, def), def,
    };
  }).sort((a, b) => (b.star ?? 0) - (a.star ?? 0) || a.name.localeCompare(b.name)), [inventory, game]);
  const followed = roster.filter((h) => isTracked(tracked, h)).length;

  return (
    <div ref={top} className="flex flex-col gap-3.5">
      <SectionStrip title="Heroes followed in Progress" note={inventory ? `${followed} of ${roster.length}` : null} />
      <p className="text-[12.5px] leading-snug text-zinc-400">
        The preset heroes come first and get your stock first. A switch sets every hero of that rarity, then click a hero to set it apart.
      </p>
      {BASE_STARS.map((star) => {
        const ofStar = roster.filter((h) => h.star === star);
        return (
          <div key={star} className="flex items-center justify-between gap-4.5">
            <span className="text-[13px] font-medium text-white">
              {star}★ heroes <span className="text-[12.5px] font-normal text-zinc-400">{ofStar.filter((h) => isTracked(tracked, h)).length} of {ofStar.length}</span>
            </span>
            <Switch checked={!tracked.hiddenStars.includes(star)} onToggle={() => setTracked(setStarTracked(tracked, star, tracked.hiddenStars.includes(star), roster))} />
          </div>
        );
      })}
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search hero…"
        aria-label="Search hero"
        className="h-8 rounded-md border border-white/10 bg-zinc-900 px-2.5 text-[12.5px] text-zinc-200 outline-none placeholder:text-zinc-400 focus:border-cyan-400/40"
      />
      {!inventory && <p className="text-[12.5px] text-zinc-400">No heroes captured yet.</p>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-2">
        {roster.filter((h) => heroMatches(h.char, game, query)).map((h) => {
          const on = isTracked(tracked, h);
          return (
            <button
              key={h.char.uid}
              type="button"
              aria-pressed={on}
              title={on ? `${h.name}: followed` : `${h.name}: not followed`}
              onClick={() => setTracked(setHeroTracked(tracked, h, !on))}
              className={cx(
                "flex min-w-0 flex-col items-center gap-1 rounded-lg border p-1.5",
                on ? "border-cyan-400/45 bg-cyan-500/8" : "border-white/7 bg-transparent",
              )}
            >
              <CharacterPortrait
                charId={h.displayCharId} name={h.name} cls={h.def?.cls ?? null} element={h.def?.element ?? null}
                size={48} className={cx(!on && "opacity-35 grayscale")}
              />
              <span className={cx("w-full text-center leading-tight text-[12px]", on ? "text-white" : "text-zinc-400")}>{h.name}</span>
            </button>
          );
        })}
      </div>
      <div className="flex justify-end">
        <button type="button" onClick={() => setTracked(ALL_TRACKED)} className="text-[12px] text-zinc-400 underline underline-offset-2 hover:text-zinc-300">
          Follow every hero
        </button>
      </div>
    </div>
  );
}
