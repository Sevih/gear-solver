/**
 * In-game equipment presets, read side — what the Presets tab lists: each
 * preset's pieces resolved against the inventory, the heroes currently wearing
 * it, and the pieces it shares with another preset.
 *
 * A preset is the outfit of ONE reference hero, worn as-is by the heroes
 * associated with it; the EE is never part of it (each hero keeps their own,
 * tuned by its gems). The wire list (`Preset.itemUids`, 8 entries) carries an
 * EE slot anyway — it is skipped here, like in `presetSignature`.
 *
 * Local presets (kept in GS, `localPresetRows`) get the same rows.
 *
 * Pure: no React, no storage — the screen feeds it the inventory.
 */
import { presetId } from "./presetId.js";
import { CHAOS_WIRE_SLOTS, comparePresets, isChaosSlot, type GearPiece, type GearSlot, type Inventory, type Preset } from "@gear-solver/core";

/** Wire order of `ItemUIDList` (see `RawPreset` in core's raw.ts). Used for
 *  the slot of a uid the inventory no longer holds. */
const PRESET_WIRE_SLOTS: readonly GearSlot[] = [
  "weapon", "accessory", "helmet", "armor", "gloves", "boots", "exclusive", "ooparts",
];

/** The 7 preset slots, in the order the card shows them. */
export const PRESET_SLOTS: readonly GearSlot[] = [
  "weapon", "accessory", "helmet", "armor", "gloves", "boots", "ooparts",
];

/** An empty preset slot comes as uid 0 on the wire. */
export const isEmptyUid = (uid: string): boolean => uid === "" || uid === "0";

/** Sorted, comma-joined UID key for a set of gear pieces, EE pieces, Chaos
 *  pieces and empty slots excluded. Same routine on both sides (preset vs
 *  hero) keeps the comparison order-independent and EE-agnostic: same preset,
 *  different EE is still the same preset (the in-game editor swaps the EE
 *  independently). A preset is read on its 8 regular slots (`PRESET_GEAR_SLOTS`),
 *  so the Chaos reactor / module a hero wears never counts either. */
export function presetSignature(uids: Iterable<string>, slotByUid: ReadonlyMap<string, GearPiece["slot"]>): string {
  const out: string[] = [];
  for (const u of uids) {
    if (isEmptyUid(u) || slotByUid.get(u) === "exclusive" || isChaosSlot(slotByUid.get(u))) continue;
    out.push(u);
  }
  return out.sort().join(",");
}

/** The presets of each outfit, by signature, in the game's order: two presets
 *  can hold the same pieces, and a preset can have no name. */
export function presetsByOutfit(presets: readonly Preset[], slotByUid: ReadonlyMap<string, GearPiece["slot"]>): Map<string, PresetRef[]> {
  const out = new Map<string, PresetRef[]>();
  for (const p of presets) {
    const key = presetSignature(p.itemUids, slotByUid);
    if (key) out.set(key, [...(out.get(key) ?? []), { id: presetId(p), num: p.num, name: p.name }]);
  }
  return out;
}

/** A preset that holds a given piece. */
export interface PresetRef {
  /** `presetId`. */
  id: number;
  num: number;
  name: string;
}

export interface PresetPiece {
  /** Engine slot — from the piece, else from the wire position; null when
   *  neither is known (a uid outside the inventory in a non-8-entry list). */
  slot: GearSlot | null;
  uid: string;
  /** The inventory piece; null when the inventory no longer holds it. */
  piece: GearPiece | null;
  missing: boolean;
  /** Other presets holding the same piece (empty when it's this one's alone). */
  sharedWith: PresetRef[];
}

export interface PresetRow {
  preset: Preset;
  /** Non-EE, non-empty slots, in `PRESET_SLOTS` order. */
  pieces: PresetPiece[];
  /** The Chaos reactor and module the preset holds (`Preset.chaosUids`,
   *  non-empty), reactor first — apart from `pieces`, which the preset's
   *  wearers, classes and writes read on its 8 regular slots. */
  chaosPieces: PresetPiece[];
  /** Pieces present in the inventory — what a hero would wear. */
  presentPieces: GearPiece[];
  /** Heroes whose equipped gear, EE aside, is exactly this preset. */
  wearerUids: string[];
  /** Pieces no longer in the inventory, the Chaos reactor and module included. */
  missingCount: number;
  sharedCount: number;
  /** No piece at all — listed collapsed. */
  empty: boolean;
  /** Set on a local preset's row (`localPresetRows`): its id. */
  localId?: string;
}

/** The preset's pieces present in the inventory, its Chaos reactor and module
 *  included: what « Re-optimize presets » weighs and keeps. */
export function presetOutfit(row: Pick<PresetRow, "presentPieces" | "chaosPieces">): GearPiece[] {
  return [...row.presentPieces, ...row.chaosPieces.flatMap((p) => (p.piece ? [p.piece] : []))];
}

/** One row per in-game preset, in the order of the in-game preset editor
 *  (`comparePresets`: favorites, then the player's order, then `num`). */
export function presetRows(inventory: Inventory): PresetRow[] {
  const index = indexInventory(inventory);
  const presets = [...inventory.presets].sort(comparePresets);
  // Non-EE slots of each preset, and which presets hold each uid.
  const slotsOf = presets.map((p) => presetSlots(p, index.byUid));
  const holders = new Map<string, PresetRef[]>();
  presets.forEach((p, i) => {
    for (const { uid } of [...slotsOf[i]!, ...presetChaosSlots(p)]) {
      const list = holders.get(uid);
      const ref = { id: presetId(p), num: p.num, name: p.name };
      if (list) list.push(ref);
      else holders.set(uid, [ref]);
    }
  });
  return presets.map((preset, i) => toRow(preset, slotsOf[i]!, index, (uid) => (holders.get(uid) ?? []).filter((r) => r.id !== presetId(preset))));
}

/** A local preset (`lib/storage/localPresets.ts`) to show on a preset card. */
export interface LocalPresetInput {
  id: string;
  name: string;
  itemUids: readonly string[];
}

/** One row per local preset, in the order given — the same card as an
 *  in-game preset. Each carries a synthetic `Preset`: `num` negative (−1, −2…
 *  by position) so it never meets an in-game preset's number nor a
 *  `gs.presets.*` key, not a favorite, and `localId` set. A local preset holds
 *  nothing in-game, so no piece of it is shared (`sharedWith` empty). */
export function localPresetRows(locals: readonly LocalPresetInput[], inventory: Inventory): PresetRow[] {
  const index = indexInventory(inventory);
  return locals.map((l, i) => {
    const preset: Preset = { num: -(i + 1), name: l.name, itemUids: [...l.itemUids], favorite: false, presetType: 0, sortOrder: 0 };
    return { ...toRow(preset, presetSlots(preset, index.byUid), index, () => []), localId: l.id };
  });
}

interface InventoryIndex {
  byUid: Map<string, GearPiece>;
  slotByUid: Map<string, GearPiece["slot"]>;
  /** Heroes indexed by their EE-excluded signature — one lookup per preset. */
  heroesBySig: Map<string, string[]>;
}

function indexInventory(inventory: Inventory): InventoryIndex {
  const byUid = new Map<string, GearPiece>();
  const slotByUid = new Map<string, GearPiece["slot"]>();
  const equippedByHero = new Map<string, string[]>();
  for (const g of inventory.gear) {
    byUid.set(g.uid, g);
    slotByUid.set(g.uid, g.slot);
    if (!g.equippedBy) continue;
    const list = equippedByHero.get(g.equippedBy);
    if (list) list.push(g.uid);
    else equippedByHero.set(g.equippedBy, [g.uid]);
  }
  const heroesBySig = new Map<string, string[]>();
  for (const c of inventory.characters) {
    const sig = presetSignature(equippedByHero.get(c.uid) ?? [], slotByUid);
    if (!sig) continue;
    const list = heroesBySig.get(sig);
    if (list) list.push(c.uid);
    else heroesBySig.set(sig, [c.uid]);
  }
  return { byUid, slotByUid, heroesBySig };
}

function toRow(
  preset: Preset,
  slots: Array<{ uid: string; slot: GearSlot | null }>,
  index: InventoryIndex,
  sharedWith: (uid: string) => PresetRef[],
): PresetRow {
  const toPiece = ({ uid, slot }: { uid: string; slot: GearSlot | null }): PresetPiece => {
    const piece = index.byUid.get(uid) ?? null;
    return { slot, uid, piece, missing: piece == null, sharedWith: sharedWith(uid) };
  };
  const pieces = slots.map(toPiece);
  const chaosPieces = presetChaosSlots(preset).map(toPiece);
  const sig = presetSignature(preset.itemUids, index.slotByUid);
  return {
    preset,
    pieces,
    chaosPieces,
    presentPieces: pieces.flatMap((p) => (p.piece ? [p.piece] : [])),
    wearerUids: sig ? index.heroesBySig.get(sig) ?? [] : [],
    missingCount: [...pieces, ...chaosPieces].filter((p) => p.missing).length,
    sharedCount: pieces.filter((p) => p.sharedWith.length > 0).length,
    empty: pieces.length === 0,
  };
}

/** A preset's non-EE, non-empty uids with their slot, in `PRESET_SLOTS` order
 *  (unknown slots last). A uid listed twice is kept once. */
function presetSlots(p: Preset, byUid: ReadonlyMap<string, GearPiece>): Array<{ uid: string; slot: GearSlot | null }> {
  const out: Array<{ uid: string; slot: GearSlot | null }> = [];
  const seen = new Set<string>();
  p.itemUids.forEach((uid, i) => {
    if (isEmptyUid(uid) || seen.has(uid)) return;
    const wireSlot = p.itemUids.length === PRESET_WIRE_SLOTS.length ? PRESET_WIRE_SLOTS[i]! : null;
    const slot = byUid.get(uid)?.slot ?? wireSlot;
    if (slot === "exclusive") return;
    seen.add(uid);
    out.push({ uid, slot });
  });
  const rank = (s: GearSlot | null) => (s ? PRESET_SLOTS.indexOf(s) : PRESET_SLOTS.length);
  return out.sort((a, b) => rank(a.slot) - rank(b.slot));
}

/** A preset's Chaos reactor and module (`Preset.chaosUids`, wire order:
 *  reactor, then module), the empty ones left out. */
function presetChaosSlots(p: Preset): Array<{ uid: string; slot: GearSlot }> {
  return CHAOS_WIRE_SLOTS.flatMap((slot, i) => {
    const uid = p.chaosUids?.[i] ?? "0";
    return isEmptyUid(uid) ? [] : [{ uid, slot }];
  });
}

/** The heroes a preset is grouped with (`gs.presetHeroes`). */
export interface PresetHeroRefs {
  referenceUid: string | null;
  associatedUids: readonly string[];
}

/** Classes (raw `CCT_*`) a preset is for. First from its pieces: a weapon or
 *  accessory restricted to a class makes the preset that class's — two pieces
 *  restricted to two classes keep both (an inconsistent preset). Without a
 *  restricted piece, the class of the reference hero, else of the current
 *  wearers, else of the associated heroes. Empty when nothing tells. */
export function presetClasses(row: PresetRow, refs: PresetHeroRefs, classOf: (heroUid: string) => string | null): string[] {
  const fromPieces = distinct(row.presentPieces.map((p) => p.classLimit));
  if (fromPieces.length > 0) return fromPieces;
  for (const uids of [refs.referenceUid ? [refs.referenceUid] : [], row.wearerUids, refs.associatedUids]) {
    const classes = distinct(uids.map(classOf));
    if (classes.length > 0) return classes;
  }
  return [];
}

/** The class a preset is for, read from its class-restricted weapon and
 *  accessory (sevih, 16/12): null when neither is restricted, or they say
 *  two classes. */
export function presetGearClass(row: Pick<PresetRow, "presentPieces">): string | null {
  const classes = distinct(row.presentPieces.filter((p) => p.slot === "weapon" || p.slot === "accessory").map((p) => p.classLimit));
  return classes.length === 1 ? classes[0]! : null;
}

/** The preset's class-restricted weapon and accessory a hero of class `cls`
 *  can't wear (`CCT_*`); none when the hero's class is unknown. */
export function unwearablePieces(row: Pick<PresetRow, "presentPieces">, cls: string | null | undefined): Array<{ slot: "weapon" | "accessory"; classLimit: string }> {
  if (!cls) return [];
  const out: Array<{ slot: "weapon" | "accessory"; classLimit: string }> = [];
  for (const p of row.presentPieces) {
    if ((p.slot === "weapon" || p.slot === "accessory") && p.classLimit && p.classLimit !== cls) out.push({ slot: p.slot, classLimit: p.classLimit });
  }
  return out;
}

function distinct(values: Array<string | null>): string[] {
  return [...new Set(values.filter((v): v is string => !!v))];
}

/** The cards the Presets tab shows, given its class filter, in the order of
 *  `items` (the game's: one order shown). A card stays when one of its
 *  classes is selected; an empty card or one of unknown class is hidden as
 *  soon as a class is. */
export function filterPresets<T extends { row: PresetRow; classes: readonly string[] }>(
  items: readonly T[],
  selected: ReadonlySet<string>,
): T[] {
  return selected.size === 0
    ? [...items]
    : items.filter((it) => !it.row.empty && it.classes.some((c) => selected.has(c)));
}
