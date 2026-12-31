/**
 * "Optimize preset →" — the Builder filters a preset's outfit asks for on its
 * reference hero: the SAME weapon / accessory / talisman effects (required),
 * and up to five priority substats merged from what the outfit already rolls
 * and outerpedia's reco for the hero.
 *
 * Mains come from the reco (weapon + accessory, as "Load reco" sets them),
 * plus those the preset's own pieces have, Talisman included (sevih, 30/12: the
 * reco's alone could rule out the piece worn and leave no outfit). Sets are the player's choice (`setChoices`): the outfit's own sets
 * (2pc / 4pc it forms) checked by default, the reco build's set plans offered
 * unchecked; the checked plans are OR-ed into `patch.setPlans`. None checked =
 * sets open (`mergePreset` turns it into one empty plan).
 *
 * Pure: the screen fetches the reco and feeds the outfit.
 */
import type { GameData, GearPiece, Preset } from "@gear-solver/core";
import { mainStatKeysOf } from "../solver/builderFilters.js";
import { setTiersOf } from "../solver/setPlans.js";
import type { SetPlan } from "../solver/types.js";
import { STAT_TO_PRIORITY } from "../statRegistry.js";
import { translateRecoBuild, type RecoFilterPatch, type ResolveEffectKeys, type StructuredCharacterReco } from "../reco/translateReco.js";
import { isEmptyChaosPrefs } from "../chaos/chaosPrefs.js";
import type { RuleNote } from "../optimizerHeadline.js";

/** What "Optimize preset →" hands the Builder with the reference hero. */
export interface BuilderPatch {
  /** Filters laid over the hero's own (`mergePreset`); null = the ones kept
   *  for this preset (`presetFilters.ts`), as they are. */
  patch: RecoFilterPatch | null;
  /** The rule the preset is optimized under and its detail, for the line
   *  above the results and its (?) (`optimizerHeadline.ts`). */
  note: RuleNote;
  /** The preset optimized: the solver's target, until the user switches heroes. */
  preset: Pick<Preset, "num" | "presetType">;
}

/** Priority keys kept at most. */
export const OPTIMIZE_MAX_PRIORITY = 5;

export interface PresetOptimizeInput {
  /** The outfit pieces present in the inventory (`presetOutfit`). */
  pieces: readonly GearPiece[];
  /** The reference hero's reco; null when there is none (404, error, offline). */
  reco: StructuredCharacterReco | null;
  /** It couldn't be loaded: the note says so. */
  recoFailed?: boolean;
  game: GameData;
  /** A talisman's family keys (`talismanFamilyKeys(game.equipment)`). */
  talismanFamily: ResolveEffectKeys;
}

/** A set plan offered by "Optimize preset →": the outfit's (`preset`), a
 *  plan of the reco build (`reco`), or both when they are the same plan. */
export interface PresetSetChoice {
  plan: SetPlan;
  sources: ("preset" | "reco")[];
  /** Required in the Builder — the outfit's plan by default. */
  checked: boolean;
}

export interface PresetOptimize {
  /** `setPlans` = the checked `setChoices`, OR-ed. */
  patch: RecoFilterPatch;
  /** Set plans to choose from, the outfit's first; empty when the outfit
   *  forms no set and the reco has none. */
  setChoices: PresetSetChoice[];
  /** The reco build used (the first one), null without a reco. */
  build: string | null;
  /** What was left out or where things come from — shown after the status line. */
  notes: string[];
}

const EFFECT_SLOTS = [
  { slot: "weapon", label: "Weapon" },
  { slot: "accessory", label: "Accessory" },
  { slot: "ooparts", label: "Talisman" },
] as const;

/** The sets an outfit forms, at the tiers the set has (`setTiersOf`): 4
 *  pieces → its 4pc, else its 2pc (Swiftness, 2pc only); 2 or 3 pieces → its
 *  2pc, else nothing (Revenge, 4pc only). A set missing from `sets` counts as
 *  having both tiers. Most pieces first; null when the outfit forms none. */
export function outfitSetPlan(pieces: readonly GearPiece[], sets?: GameData["sets"]): SetPlan | null {
  const counts = new Map<string, number>();
  for (const p of pieces) if (p.armorSetId) counts.set(p.armorSetId, (counts.get(p.armorSetId) ?? 0) + 1);
  const plan: SetPlan = [];
  for (const [setId, n] of counts) {
    const def = sets?.[setId];
    const { has2pc, has4pc } = def ? setTiersOf(def) : { has2pc: true, has4pc: true };
    const count = n >= 4 && has4pc ? 4 : n >= 2 && has2pc ? 2 : 0;
    if (count > 0) plan.push({ setId, count });
  }
  plan.sort((a, b) => b.count - a.count || a.setId.localeCompare(b.setId));
  return plan.length > 0 ? plan : null;
}

/** Order-free identity of a plan (`[A4]` = `[A4]`, `[A2,B2]` = `[B2,A2]`). */
function planKey(plan: SetPlan): string {
  return plan.map((c) => `${c.setId}:${c.count}`).sort().join("+");
}

/** The outfit's plan (checked) then the reco's (unchecked), one entry per
 *  distinct plan. */
function setChoicesOf(outfit: SetPlan | null, recoPlans: readonly SetPlan[]): PresetSetChoice[] {
  const out: PresetSetChoice[] = [];
  const byKey = new Map<string, PresetSetChoice>();
  const add = (plan: SetPlan, source: "preset" | "reco") => {
    if (plan.length === 0) return;
    const known = byKey.get(planKey(plan));
    if (known) {
      if (!known.sources.includes(source)) known.sources.push(source);
      return;
    }
    const choice: PresetSetChoice = { plan: plan.map((c) => ({ ...c })), sources: [source], checked: source === "preset" };
    byKey.set(planKey(plan), choice);
    out.push(choice);
  };
  if (outfit) add(outfit, "preset");
  for (const plan of recoPlans) add(plan, "reco");
  return out;
}

/** `r` with `checked[i]` applied to its set choices (missing = unchanged) and
 *  the patch's `setPlans` following. */
export function withSetChoices(r: PresetOptimize, checked: readonly boolean[]): PresetOptimize {
  const setChoices = r.setChoices.map((c, i) => ({ ...c, checked: checked[i] ?? c.checked }));
  return { ...r, setChoices, patch: { ...r.patch, setPlans: setChoices.filter((c) => c.checked).map((c) => c.plan) } };
}

/** A set choice left open on a hero line, with the hero and outfit (`row`)
 *  it was made for. */
export interface PendingSetChoice<Row> {
  r: PresetOptimize;
  uid: string;
  row: Row;
}

/** The pending choice when it still matches the line's hero and outfit (same
 *  `row` object), else null: a new reference or a new snapshot closes it, so
 *  one hero's reco never goes to another (R-126). */
export function pendingSetChoice<Row>(pending: PendingSetChoice<Row> | null, uid: string, row: Row): PresetOptimize | null {
  return pending && pending.uid === uid && pending.row === row ? pending.r : null;
}

/** "Attack 4pc + Speed 2pc" — names from `game.sets`, `Set <id>` without. */
export function setPlanLabel(plan: SetPlan, sets: GameData["sets"] | undefined): string {
  return plan.map((c) => `${sets?.[c.setId]?.name ?? `Set ${c.setId}`} ${c.count}pc`).join(" + ");
}

/** Outfit weight of a priority key carried by `count` pieces. */
function outfitWeight(count: number): number {
  if (count >= 4) return 3;
  if (count === 3) return 2;
  if (count === 2) return 1;
  return 0;
}

export function presetOptimizePatch({ pieces, reco, recoFailed, game, talismanFamily }: PresetOptimizeInput): PresetOptimize {
  const notes: string[] = [];

  // Effects: the outfit's own, every one required.
  const picks: Record<"weapon" | "accessory" | "ooparts", Record<string, "required">> = { weapon: {}, accessory: {}, ooparts: {} };
  for (const { slot, label } of EFFECT_SLOTS) {
    const piece = pieces.find((p) => p.slot === slot);
    if (!piece) {
      notes.push(`${label}: not in the preset — no effect filter.`);
      continue;
    }
    const keys = slot === "ooparts"
      ? talismanFamily(piece.itemId)
      : [game.equipment[String(piece.itemId)]?.setId].filter((k): k is string => !!k);
    if (keys.length === 0) notes.push(`${label}: no unique effect — no effect filter.`);
    for (const key of keys) picks[slot][key] = "required";
  }

  // Reco: the first build, for its mains and substat tiers.
  const names = reco ? Object.keys(reco.builds) : [];
  const build = names[0] ?? null;
  const fromReco = build && reco
    ? translateRecoBuild(reco.builds[build]!, (id) => (id != null ? game.equipment[String(id)]?.setId ?? null : null), talismanFamily)
    : null;
  if (!fromReco) notes.push(recoFailed ? "Outerpedia's reco couldn't be loaded: substats from the preset only." : "No outerpedia reco: substats from the preset only.");
  else if (names.length > 1) notes.push(`Reco build "${build}" (first of ${names.length} — "Load reco" picks another).`);

  // Outfit: how many pieces roll each priority key (talisman and EE roll none).
  const counts = new Map<string, number>();
  for (const p of pieces) {
    if (p.slot === "ooparts" || p.slot === "exclusive") continue;
    const keys = new Set(p.subs.map((s) => STAT_TO_PRIORITY[s.stat]).filter((k): k is string => !!k));
    for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
  }

  const recoPrio = fromReco?.patch.priority ?? {};
  const ranked = [...new Set([...Object.keys(recoPrio), ...counts.keys()])]
    .map((key) => ({
      key,
      weight: Math.max(recoPrio[key] ?? 0, outfitWeight(counts.get(key) ?? 0)),
      inReco: recoPrio[key] != null,
      count: counts.get(key) ?? 0,
    }))
    .filter((e) => e.weight > 0)
    .sort((a, b) => b.weight - a.weight || Number(b.inReco) - Number(a.inReco) || b.count - a.count)
    .slice(0, OPTIMIZE_MAX_PRIORITY);
  const priority = Object.fromEntries(ranked.map((e) => [e.key, e.weight]));

  const mainPicks: RecoFilterPatch["mainPicks"] = {};
  for (const slot of ["weapon", "accessory"] as const) {
    const m = fromReco?.patch.mainPicks[slot];
    if (m) mainPicks[slot] = m;
  }

  const wornMains: NonNullable<RecoFilterPatch["wornMains"]> = {};
  for (const { slot } of EFFECT_SLOTS) {
    const piece = pieces.find((p) => p.slot === slot);
    const stats = piece ? mainStatKeysOf(piece) : [];
    if (stats.length > 0) wornMains[slot === "ooparts" ? "talisman" : slot] = stats;
  }

  // Chaos: the reco's lines and effects, then the effect of the outfit's module.
  const recoChaos = fromReco?.patch.chaos;
  const effect = pieces.find((p) => p.slot === "chaosModule")?.chaosEffect?.effect;
  const chaos = { reactor: recoChaos?.reactor ?? [], module: [...new Set([...(recoChaos?.module ?? []), ...(effect ? [effect] : [])])] };

  const setChoices = setChoicesOf(outfitSetPlan(pieces, game.sets), fromReco?.patch.setPlans ?? []);
  return {
    patch: {
      mainPicks,
      ...(Object.keys(wornMains).length > 0 ? { wornMains } : {}),
      weaponEffectPicks: picks.weapon,
      accessoryEffectPicks: picks.accessory,
      talismanEffectPicks: picks.ooparts,
      setPlans: setChoices.filter((c) => c.checked).map((c) => c.plan),
      priority,
      ...(isEmptyChaosPrefs(chaos) ? {} : { chaos }),
    },
    setChoices,
    build,
    notes,
  };
}

/** The rule when the preset opens on its kept filters. */
export const PRESET_KEPT_NOTE: RuleNote = {
  rule: "your last filters",
  details: ["The filters and priority you last used on this preset."],
};

/** The rule after "Optimize preset →": the same effects, the substats and
 *  sets read from the preset (and the reco), one detail each. */
export function presetOptimizeNote(r: PresetOptimize, sets?: GameData["sets"]): RuleNote {
  const n = Object.keys(r.patch.priority).length;
  const source = r.build ? `from the preset + outerpedia's "${r.build}" reco` : "from the preset";
  const plans = r.patch.setPlans;
  return {
    rule: "same rules applied",
    details: [
      "Same weapon / accessory / talisman effects required.",
      ...(Object.keys(r.patch.mainPicks).length > 0 ? ["Main stats: the reco's, or the one the preset's piece has."] : []),
      `${n} priority substat${n === 1 ? "" : "s"}, ${source}.`,
      plans.length > 0 ? `Sets: ${plans.map((p) => setPlanLabel(p, sets)).join(" or ")}.` : "Sets open.",
      ...r.notes,
    ],
  };
}

/** Why « Optimize » on a preset's line is greyed, null when it can run. */
export function optimizeBlocker(input: { heroUid: string | null; heroKnown: boolean; hasGame: boolean }): string | null {
  if (!input.hasGame) return "The game data is missing. Sync it in Settings › Data & updates";
  if (!input.heroUid) return "Pick the preset's hero first";
  return input.heroKnown ? null : "This hero is no longer in your roster";
}
