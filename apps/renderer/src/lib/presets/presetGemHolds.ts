/**
 * Which gems the in-game presets hold (sevih, 30/12). One copy, one promise:
 * a preset takes gems anywhere but those a better-ranked one holds.
 *
 * A preset holds the gems of its Talisman and of its reference hero's EE: those
 * the app keeps for it (`gs.presets.gems`), a socket it leaves at 0 counting
 * what sits there, else the socketed ones; and the gems of its associated
 * heroes' EEs, as socketed. Everything else is inventory: the bag, the free
 * pieces, the heroes in no preset. A piece several presets hold follows the
 * best-ranked one.
 *
 * Gems are counted, not tracked: a gem a plan takes off a held piece is free
 * again, wherever it still sits.
 *
 * Pure, and plain JSON: the list rides in the solve request (`PresetHolds.gems`).
 */
import type { GearPiece, Inventory } from "@gear-solver/core";
import { ownEes } from "../heroes/ownEe.js";
import { isLowerPriority, rankOrder } from "../storage/rankPriority.js";
import type { PresetRank } from "../storage/presetPriority.js";
import { presetFiltersKey } from "../storage/presetFilters.js";
import type { PieceGems, PresetGemsMap } from "../storage/presetGems.js";
import type { PresetHeroesMap } from "../storage/presetHeroes.js";
import { presetId } from "./presetId.js";

/** The gems a preset holds on one piece (0 = empty socket). */
export interface HeldGems {
  /** The preset's id (`presetId`). */
  preset: number;
  uid: string;
  gems: number[];
  /** Kept by the app under this key and slot (`gs.presets.gems`); `heroUid`: the associated hero's. */
  plan?: { key: string; slot: "talisman" | "ee"; heroUid?: string };
  /** An associated hero's EE. */
  associated?: true;
}

export interface PresetGemInput {
  inventory: Pick<Inventory, "gear" | "presets" | "looseGems"> & Partial<Pick<Inventory, "characters">>;
  rank: PresetRank;
  presetHeroes: PresetHeroesMap;
  /** Preset id → its reference hero (`presetReferences`). */
  references: ReadonlyMap<number, string>;
  kept: PresetGemsMap;
}

const count = (ids: Iterable<number>): Map<number, number> => {
  const out = new Map<number, number>();
  for (const id of ids) if (id) out.set(id, (out.get(id) ?? 0) + 1);
  return out;
};

/** One copy of `id` out of `left`; false when none is left. */
function take(left: Map<number, number>, id: number): boolean {
  const n = left.get(id) ?? 0;
  if (!id || n <= 0) return false;
  left.set(id, n - 1);
  return true;
}

/** `ids` without one copy per id of `others`. */
function minus(ids: readonly number[], others: readonly number[]): number[] {
  const out = count(others);
  return ids.filter((id) => id !== 0 && !take(out, id));
}

/** `gems` with what sits in the sockets it leaves at 0. */
export const withSocketed = (gems: readonly number[], piece: Pick<GearPiece, "gemSlots"> | undefined): number[] =>
  gems.map((id, i) => id || (piece?.gemSlots?.[i] ?? 0));

/** What every in-game preset holds, best-ranked first. Not merged: a piece two
 *  presets hold is in it twice (`heldGemsAgainst`). */
export function presetGemHolds({ inventory, rank, presetHeroes, references, kept }: PresetGemInput): HeldGems[] {
  const byUid = new Map(inventory.gear.filter((g) => g.slot === "ooparts" || g.slot === "exclusive").map((g) => [g.uid, g] as const));
  const eeOf = ownEes(inventory);
  const order = [...inventory.presets].sort((a, b) => rankOrder(rank, String(presetId(a))) - rankOrder(rank, String(presetId(b))));
  return order.flatMap((p) => {
    const preset = presetId(p);
    const hero = references.get(preset);
    const key = hero && presetFiltersKey(p, hero);
    const entry = key ? kept[key] : undefined;
    const on = (slot: "talisman" | "ee", planned: PieceGems | undefined, current: GearPiece | undefined): HeldGems[] => {
      const socketed = current?.gemSlots ?? [];
      const piece = planned && byUid.get(planned.uid);
      if (!piece || !key) return current ? [{ preset, uid: current.uid, gems: [...socketed] }] : [];
      const gems = withSocketed(planned.gems, piece);
      // Applied, not saved in the game yet: its new piece, and what is left on the old one.
      const rest = current && current.uid !== piece.uid ? minus(socketed, gems) : [];
      return [{ preset, uid: piece.uid, gems, plan: { key, slot } }, ...(rest.length > 0 ? [{ preset, uid: current!.uid, gems: rest }] : [])];
    };
    const talisman = p.itemUids.map((u) => byUid.get(u)).find((g) => g?.slot === "ooparts");
    // Its associated heroes' EE, in their order: with the gems kept for it.
    const associated = [...new Set(presetHeroes[String(preset)]?.associatedUids ?? [])].filter((u) => u !== hero).flatMap((heroUid): HeldGems[] => {
      const g = eeOf.get(heroUid);
      if (!g) return [];
      const planned = entry?.associated?.[heroUid];
      return [key && planned?.uid === g.uid
        ? { preset, uid: g.uid, gems: withSocketed(planned.gems, g), associated: true, plan: { key, slot: "ee", heroUid } }
        : { preset, uid: g.uid, gems: [...(g.gemSlots ?? [])], associated: true }];
    });
    return [
      ...on("talisman", entry?.talisman, talisman),
      ...on("ee", entry?.ee, hero ? eeOf.get(hero) : undefined),
      ...associated,
    ];
  });
}

/** Whether the gems of `g` are out for `heroUid`: on a hero of its « Don't take
 *  from… » (worn, or claimed by the Worklist), as `buildGemPool` reads it. */
export const onExcludedHero = (g: GearPiece, heroUid: string, excludedHeroes: ReadonlySet<string>, claims: Readonly<Record<string, string>> = {}): boolean => {
  const owner = claims[g.uid] ?? g.equippedBy;
  return owner != null && owner !== heroUid && excludedHeroes.has(owner);
};

/** What a solve aimed at `target` (null: none, every preset holds) leaves to the
 *  presets ranked above it, one entry per piece. `decided` (« Re-optimize
 *  presets »): the presets decided in the pass hold first, whatever their rank —
 *  the gems of the outfit applied, or null for one left as it is. */
export function heldGemsAgainst(
  holds: readonly HeldGems[], rank: PresetRank, target: number | null, decided: ReadonlyMap<number, readonly HeldGems[] | null> = new Map(),
): HeldGems[] {
  const first = [...decided].flatMap(([num, applied]) => (applied ? [...applied, ...holds.filter((h) => h.preset === num && h.associated)] : holds.filter((h) => h.preset === num)));
  const above = holds.filter((h) => h.preset !== target && !decided.has(h.preset) && (target == null || !isLowerPriority(rank, String(h.preset), String(target))));
  const seen = new Set<string>();
  return [...first, ...above].filter((h) => !seen.has(h.uid) && seen.add(h.uid));
}

/** The gems of `held`, one id per copy, for `buildGemPool` (`reservedIds`).
 *  `offLimits`: the pieces whose gems it leaves out already — they aren't taken
 *  from the pool a second time. */
export function heldGemIds(held: readonly HeldGems[], gear: readonly GearPiece[], offLimits: (g: GearPiece) => boolean = () => false): number[] {
  const uids = new Set(held.map((h) => h.uid));
  const out = new Map(gear.filter((g) => uids.has(g.uid) && offLimits(g)).map((g) => [g.uid, g.gemSlots ?? []] as const));
  return held.flatMap((h) => minus(h.gems, out.get(h.uid) ?? []));
}

/** Every gem owned: the bag and the sockets. */
const owned = (inventory: Pick<Inventory, "gear" | "looseGems">): Map<number, number> => {
  const out = count(inventory.gear.flatMap((g) => (g.slot === "ooparts" || g.slot === "exclusive" ? g.gemSlots ?? [] : [])));
  for (const [id, n] of Object.entries(inventory.looseGems ?? {})) if (n > 0) out.set(Number(id), (out.get(Number(id)) ?? 0) + n);
  return out;
};

/** Sockets `wanted`, each from what is `left`: else the gem sitting there, else 0. */
const settle = (wanted: readonly number[], socketed: readonly number[], left: Map<number, number>): Array<{ id: number; kept: boolean }> =>
  wanted.map((id, i) => {
    if (take(left, id)) return { id, kept: true };
    const there = socketed[i] ?? 0;
    return { id: there !== id && take(left, there) ? there : 0, kept: false };
  });

/** The gems preset `num` really has on `piece` once `held` took theirs: its own
 *  (`holds`), a socket left at 0 when its gem went to a preset above. Null when
 *  nothing differs from the sockets. */
export function gemsLeftTo(
  num: number, pieces: { talisman?: GearPiece | null; ee?: GearPiece | null }, holds: readonly HeldGems[], held: readonly HeldGems[], inventory: Pick<Inventory, "gear" | "looseGems">,
): { talisman?: number[]; ee?: number[] } | null {
  const left = owned(inventory);
  const above = new Set(held.map((h) => h.uid));
  for (const h of held) for (const id of h.gems) take(left, id);
  const on = (piece: GearPiece | null | undefined): number[] | undefined => {
    // A piece a preset above holds too: as that one has it.
    if (!piece) return undefined;
    const by = above.has(piece.uid) ? held : holds.filter((h) => h.preset === num);
    const wanted = by.find((h) => h.uid === piece.uid)?.gems ?? piece.gemSlots ?? [];
    const gems = above.has(piece.uid) ? [...wanted] : settle(wanted, piece.gemSlots ?? [], left).map((g) => g.id);
    return gems.some((id, i) => id !== (piece.gemSlots?.[i] ?? 0)) ? gems : undefined;
  };
  const talisman = on(pieces.talisman);
  const ee = on(pieces.ee);
  return talisman || ee ? { ...(talisman ? { talisman } : {}), ...(ee ? { ee } : {}) } : null;
}

/** The kept gems with no copy promised twice: every entry in rank order, a
 *  socket whose gem is already promised going to 0 (what sits there stays). For
 *  reading only: written back, it would drop the gems another account's capture
 *  doesn't hold (R-609). Unchanged while the bag is unknown. */
export function settlePresetGems(input: PresetGemInput): PresetGemsMap {
  const { inventory, kept } = input;
  if (!inventory.looseGems) return kept;
  const left = owned(inventory);
  const socketsOf = new Map(inventory.gear.map((g) => [g.uid, g.gemSlots ?? []] as const));
  let out = kept;
  const settleEntry = (key: string, slot: "talisman" | "ee", heroUid?: string) => {
    const wanted = heroUid ? out[key]?.associated?.[heroUid] : out[key]?.[slot];
    if (!wanted) return;
    const gems = settle(wanted.gems, socketsOf.get(wanted.uid) ?? [], left).map((g) => (g.kept ? g.id : 0));
    if (gems.some((id, i) => id !== wanted.gems[i])) {
      out = { ...out, [key]: { ...out[key], ...(heroUid ? { associated: { ...out[key]!.associated, [heroUid]: { ...wanted, gems } } } : { [slot]: { ...wanted, gems } }) } };
    }
  };
  const idOf = (key: string, slot: string, heroUid = "") => `${key}|${slot}|${heroUid}`;
  const seen = new Set<string>();
  const done = new Set<string>();
  const holds = presetGemHolds(input);
  const planned = new Set(holds.flatMap((h) => (h.plan && !h.associated ? [`${h.preset}|${h.plan.slot}`] : [])));
  for (const h of holds) {
    if (h.plan) done.add(idOf(h.plan.key, h.plan.slot, h.plan.heroUid));
    if (seen.has(h.uid)) continue;
    seen.add(h.uid);
    if (h.plan) settleEntry(h.plan.key, h.plan.slot, h.plan.heroUid);
    // The old piece of an applied outfit holds nothing more.
    else if (h.associated || !planned.has(`${h.preset}|${slotOf(inventory, h.uid)}`)) for (const id of h.gems) take(left, id);
  }
  // The entries no preset reads any more (another reference hero since, a hero no longer associated).
  for (const [key, entry] of Object.entries(kept)) {
    for (const slot of ["talisman", "ee"] as const) if (!done.has(idOf(key, slot))) settleEntry(key, slot);
    for (const heroUid of Object.keys(entry.associated ?? {})) if (!done.has(idOf(key, "ee", heroUid))) settleEntry(key, "ee", heroUid);
  }
  return out;
}

const slotOf = (inventory: Pick<Inventory, "gear">, uid: string): "talisman" | "ee" =>
  inventory.gear.find((g) => g.uid === uid)?.slot === "exclusive" ? "ee" : "talisman";

/** Where the gems of preset `target` may be taken from after the bag, in order:
 *  the free pieces, its own, those of the heroes in no preset, then the presets
 *  below it, the last ranked first, and the presets above it. `keeps`: the gems
 *  a preset above holds on that piece, never to be taken; the others may be.
 *  The `excluded` pieces (« Never use ») aren't in it, nor those on the
 *  `excludedHeroes` (the preset's « Don't take from… »). */
export function gemSourcesFor(
  target: number, heroUid: string, inventory: Pick<Inventory, "gear">, holds: readonly HeldGems[], rank: PresetRank, excluded: ReadonlySet<string> = new Set(),
  excludedHeroes: ReadonlySet<string> = new Set(),
): Array<{ uid: string; keeps: number[] }> {
  const above = new Map(heldGemsAgainst(holds, rank, target).map((h) => [h.uid, h.gems] as const));
  const own = new Set(holds.filter((h) => h.preset === target).map((h) => h.uid));
  // Position of the best-ranked preset holding it.
  const heldAt = new Map<string, number>();
  holds.forEach((h, i) => { if (!heldAt.has(h.uid)) heldAt.set(h.uid, i); });
  const key = (g: GearPiece): [number, number] => {
    if (above.has(g.uid)) return [4, 0];
    if (own.has(g.uid) || g.equippedBy === heroUid) return [1, 0];
    const at = heldAt.get(g.uid);
    return at != null ? [3, -at] : g.equippedBy ? [2, 0] : [0, 0];
  };
  return inventory.gear
    .filter((g) => (g.slot === "ooparts" || g.slot === "exclusive") && !excluded.has(g.uid) && !onExcludedHero(g, heroUid, excludedHeroes) && (g.gemSlots ?? []).some((id) => id))
    .map((g) => ({ uid: g.uid, keeps: (above.get(g.uid) ?? []).filter((id) => id), key: key(g) }))
    .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1])
    .map(({ uid, keeps }) => ({ uid, keeps }));
}
