/**
 * Heroes › Progress — the shopping list: what the preset heroes, or every
 * followed hero, still need against the account's stock.
 */
import { useState } from "react";
import type { GameData } from "@gear-solver/core";
import { itemLabel } from "../../data.js";
import { cx } from "../../design/cx.js";
import type { FarmRow } from "../../lib/heroes/heroCosts.js";
import type { AxisId } from "../../lib/heroes/heroProgress.js";

const GOLD_ICON = "CM_Goods_Gold";

export function GoodsIcon({ icon, className }: { icon: string | null | undefined; className?: string }) {
  return icon
    ? <img src={`/img/items/${icon}.webp`} alt="" loading="lazy" className={cx("shrink-0 object-contain", className)} />
    : <span className={cx("shrink-0", className)} />;
}

/** Label and icon of a cost, on a hero's axis and in the list. */
export function goodsOf(game: GameData, kind: FarmRow["kind"], id: string | null | undefined): { label: string; icon: string | null } {
  const icon = id ? game.items[id]?.icon ?? null : null;
  switch (kind) {
    case "xp": return { label: "Hero XP", icon: icon ?? topIcon(game, game.heroGrowth?.xpFood.map((f) => ({ id: f.id, value: f.xp }))) };
    case "affinity": return { label: "Affinity points", icon: icon ?? topIcon(game, game.heroGrowth?.gifts.filter((g) => g.characterId == null).map((g) => ({ id: g.id, value: g.points }))) };
    case "gold": return { label: "Gold", icon: GOLD_ICON };
    case "pieces": return { label: "Hero pieces", icon: null };
    case "memory": return { label: "Limit Break Memory", icon };
    case "item": return { label: id ? itemLabel(game, id) : "", icon };
  }
}
/** The icon of an axis: what raises it (the food, the presents, the manuals…).
 *  Null for the transcendence: the hero pieces have none. */
export function axisIcon(game: GameData, axis: AxisId): string | null {
  const growth = game.heroGrowth;
  const itemIcon = (id: string | undefined) => goodsOf(game, "item", id).icon;
  switch (axis) {
    case "level": return goodsOf(game, "xp", null).icon;
    case "affinity": return goodsOf(game, "affinity", null).icon;
    case "skills": return itemIcon(Object.values(growth?.skillUpgrade ?? {})[0]?.at(-1)?.items?.at(-1)?.id);
    case "fusion": return itemIcon(growth?.fusion[0]?.levels.at(-1)?.items?.[0]?.id);
    case "ee": case "eeFusion": return itemIcon(growth?.ee.at(-1)?.items?.[0]?.id);
    case "gift": return itemIcon(growth?.personalGift?.nodes[0]?.levels[0]?.items[0]?.id);
    case "transcend": return null;
  }
}
function topIcon(game: GameData, list: { id: string; value: number }[] | undefined): string | null {
  const top = [...(list ?? [])].sort((a, b) => b.value - a.value)[0];
  return top ? game.items[top.id]?.icon ?? null : null;
}

export const num = (n: number) => n.toLocaleString("en-US");

export function FarmPanel({ game, preset, all, drawn, chestGold }: {
  game: GameData;
  /** The list of the preset heroes; null when no followed hero is in a preset. */
  preset: FarmRow[] | null;
  all: FarmRow[];
  /** Chests held whose content is drawn: id → quantity. */
  drawn: ReadonlyMap<string, number>;
  /** The gold counted that is still in chests. */
  chestGold: number;
}) {
  const [scope, setScope] = useState<"preset" | "all">("preset");
  const shown = preset && scope === "preset" ? preset : all;
  return (
    <section aria-label="To farm" className="rounded-xl border border-white/8 bg-white/3 p-4">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-[13px] font-semibold text-white">To farm</h2>
        {preset && (
          <div className="inline-flex overflow-hidden rounded-md border border-white/12 text-[11.5px]">
            {([["preset", "Presets"], ["all", "All followed"]] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={scope === id}
                onClick={() => setScope(id)}
                className={cx("px-3 py-1 font-semibold", scope === id ? "bg-cyan-400/14 text-cyan-300" : "text-zinc-400 hover:text-zinc-200")}
              >{label}</button>
            ))}
          </div>
        )}
      </div>
      {shown.length === 0
        ? <p className="py-4 text-[12px] text-emerald-300">Nothing left to raise.</p>
        : (
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[11px] text-zinc-400">
                <th className="py-1 font-medium">Item</th>
                <th className="py-1 pl-2 text-right font-medium">Need</th>
                <th className="py-1 pl-2 text-right font-medium">Have</th>
                <th className="py-1 pl-2 text-right font-medium">Missing</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const { label, icon } = goodsOf(game, r.kind, r.id);
                return (
                  <tr key={`${r.kind}${r.id}`} className="border-t border-white/6 align-top">
                    <td className="py-1.5 pr-2">
                      <div className="flex items-center gap-2">
                        <GoodsIcon icon={icon} className="h-6 w-6" />
                        <div className="min-w-0 text-white">
                          {label}
                          {r.missing.length > 0 && (
                            <div className="text-[10.5px] text-zinc-400">
                              {r.missing.map((m) => `${elementOf(itemLabel(game, m.id))} ${num(m.short)}`).join(", ")}
                            </div>
                          )}
                          {r.kind === "gold" && chestGold > 0 && <div className="text-[10.5px] text-zinc-400">{num(chestGold)} of it in chests</div>}
                        </div>
                      </div>
                    </td>
                    <td className="py-2 pl-2 text-right font-mono text-white">{num(r.need)}</td>
                    <td className="py-2 pl-2 text-right font-mono text-zinc-300">{r.have == null ? "?" : num(r.have)}</td>
                    <td className={cx("py-2 pl-2 text-right font-mono", r.short ? "text-rose-300" : r.short === 0 ? "text-emerald-300" : "text-zinc-300")}>
                      {r.short == null ? "?" : num(r.short)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      <p className="mt-3 text-[11px] leading-snug text-zinc-400">
        The stock goes to the heroes in the list's order, preset heroes first. Selection chests are counted.
      </p>
      {drawn.size > 0 && (
        <p className="mt-1.5 text-[11px] leading-snug text-zinc-400">
          What these chests always give, like gold, is counted; what they draw at random is not: {[...drawn].sort((a, b) => b[1] - a[1]).map(([id, n]) => `${itemLabel(game, id)} ×${num(n)}`).join(", ")}.
        </p>
      )}
    </section>
  );
}

/** « Fire » from « Limit Break Memory [Fire] ». */
const elementOf = (name: string) => /\[([^\]]+)\]/.exec(name)?.[1] ?? name;
