/**
 * Reco → solver-filter translator. Turns one outerpedia recommendation build
 * (the structured shape served by `GET /api/reco/:id`) into a patch the
 * Builder reducer can overlay onto its current filter state ("Load reco").
 *
 * The API already emits engine-canonical identifiers (itemId = GearPiece.itemId,
 * setId = armorSetId, stat keys = engine keys), so there is NO name/heuristic
 * matching here — only structural mapping. Any unresolved id (itemId/setId null)
 * or unknown stat key is skipped and reported in `warnings`, never silently
 * dropped (per the contract note).
 *
 * Effect picks key on the EFFECT IDENTITY (`EquipmentDef.setId` = UniqueOptionID),
 * not the reco's `effectIcon` — distinct effects share icons. The caller passes a
 * `resolveEffectKey(itemId)` that maps the recommended item to its setId via the
 * loaded game data; an item that can't be resolved is skipped + warned. A
 * talisman widens to its whole family (`resolveTalismanFamily`): the reco names
 * the top tier, the 4★/5★ of the same family carry their own `setId`.
 *
 * Pure / dependency-light so it unit-tests in isolation.
 */
import type { GameData } from "@gear-solver/core";
import { STAT_TO_PRIORITY } from "../solver/ratings.js";
import type { SetPlan } from "../solver/types.js";
import { isReactorToken, reactorToken, type ChaosPrefs } from "../chaos/chaosPrefs.js";

/** One recommended weapon / amulet / talisman. `mainStat` is an OR-list of
 *  acceptable engine main-stat keys for that piece (e.g. `["pen","critDmg"]`);
 *  always empty on a talisman. */
export interface RecoGearStat {
  name: string;
  itemId: number | null;
  effectIcon: string | null;
  mainStat: string[];
}

/** One set condition inside a combo: `count` pieces of `setId`. */
export interface RecoSetStat {
  name: string;
  setId: string | null;
  count: number;
}

/** One Chaos reactor line of a reco: an engine stat key, `element` for the
 *  line against a target element (true on dmgUp / dmgReduce only). */
export interface RecoReactorLine {
  stat: string;
  element: boolean;
}

/** One Chaos module effect of a reco (`UO_MODULE_*`), with the site's text. */
export interface RecoModuleEffect {
  effect: string;
  desc: string | null;
}

/** A single named build of a reco (e.g. "Speed", "Burst"). `Set` is an OR-list
 *  of combos, each combo an AND of conds. `SubstatPrio` is an ordered list of
 *  tiers (each tier a list of tied engine stat keys). */
export interface StructuredRecoBuild {
  Weapon?: RecoGearStat[];
  Amulet?: RecoGearStat[];
  /** OR-list of advised talismans (`itemId` = the family's top tier, widened
   *  to the whole family). Read as "preferred", not "required" — see
   *  `talismanEffectPicks`. */
  Talisman?: RecoGearStat[];
  Set?: RecoSetStat[][];
  SubstatPrio?: string[][];
  /** Chaos reactor lines, ordered tiers (best first) like `SubstatPrio`. */
  Reactor?: RecoReactorLine[][];
  /** Chaos module effects, an ordered OR-list. */
  Module?: RecoModuleEffect[];
}

export interface StructuredCharacterReco {
  id: string;
  builds: Record<string, StructuredRecoBuild>;
}

/** The subset of SolverFilters a reco can pre-fill. Overlaid onto current
 *  state by the reducer's `mergePreset` (options / exclusions / stat bands are
 *  left untouched). */
export interface RecoFilterPatch {
  /** design-slot → OR-list of acceptable main stat engine keys. */
  mainPicks: Record<string, Record<string, boolean>>;
  /** Main stats the preset's own pieces have, by slot: accepted beside the
   *  picks of that slot, whoever set them (`presetOptimizePatch`). */
  wornMains?: Record<string, readonly string[]>;
  weaponEffectPicks: Record<string, "required">;
  accessoryEffectPicks: Record<string, "required">;
  /** Advised talismans: narrow the pool to them only if the hero can use one
   *  ("preferred" — all a reco ever sets). A preset's own talisman is
   *  "required" (`lib/presets/optimize.ts`). */
  talismanEffectPicks: Record<string, "required" | "preferred">;
  setPlans: SetPlan[];
  priority: Record<string, number>;
  /** The reco's Chaos reactor / module (`lib/chaos/chaosPrefs.ts`); absent
   *  when it names neither. */
  chaos?: ChaosPrefs;
}

export interface RecoTranslation {
  patch: RecoFilterPatch;
  /** Human-readable notes about anything skipped (unresolved id / unknown key)
   *  — surfaced to the user instead of pretending the import was complete. */
  warnings: string[];
}

/** Tier rank → priority weight on the solver's -1..3 scale: best tier 3, then
 *  2, then 1 for everything deeper. Clamped at the low end (a long prio list
 *  doesn't push later tiers below 1). */
function tierWeight(tierIndex: number): number {
  if (tierIndex <= 0) return 3;
  if (tierIndex === 1) return 2;
  return 1;
}

/** Collect the OR-union of main-stat keys across a slot's recommended pieces
 *  (alternatives) into a `{key: true}` map. Empty → omit the slot (any main).
 *  A key outside the stat registry (`STAT_TO_PRIORITY` = every roll key) could
 *  never match a piece's main — kept, it would narrow the slot to nothing or
 *  to the other keys only — so it is skipped and warned. */
function mainPicksForSlot(refs: RecoGearStat[] | undefined, slot: string, warnings: string[]): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const ref of refs ?? []) {
    for (const key of ref.mainStat) {
      if (Object.hasOwn(STAT_TO_PRIORITY, key)) out[key] = true;
      else warnings.push(`${slot}: "${ref.name}" — unknown main stat "${key}" — skipped.`);
    }
  }
  return out;
}

/** Resolve a recommended item to its unique effect key (`setId`) via the loaded
 *  game data. Null when the item id is missing or has no unique-option effect. */
export type ResolveEffectKey = (itemId: number | null) => string | null;

/** Resolve a recommended item to several effect keys — empty when unresolvable. */
export type ResolveEffectKeys = (itemId: number | null) => string[];

/** Every `setId` of the talisman family of a recommended item: the talismans
 *  (`slot` `ooparts`) sharing its `name` in the loaded equipment table — they
 *  don't share an icon (`TI_Icon_UO_Talisman_03` spans four families). Weapons
 *  and accessories keep one `setId` at every star, so only talismans need it. */
export function talismanFamilyKeys(equipment: GameData["equipment"]): ResolveEffectKeys {
  const byName = new Map<string, Set<string>>();
  for (const def of Object.values(equipment)) {
    if (def.slot !== "ooparts" || !def.name || !def.setId) continue;
    let keys = byName.get(def.name);
    if (!keys) byName.set(def.name, keys = new Set());
    keys.add(def.setId);
  }
  return (itemId) => {
    const def = itemId != null ? equipment[String(itemId)] : undefined;
    if (!def?.setId) return [];
    return def.slot === "ooparts" && def.name ? [...(byName.get(def.name) ?? [def.setId])] : [def.setId];
  };
}

/** Effect keys for a slot (OR-list) in the given state, resolved from each
 *  piece's itemId → setId(s). Unresolvable pieces are skipped + warned. */
function effectPicks<S extends "required" | "preferred">(
  refs: RecoGearStat[] | undefined,
  slot: string,
  warnings: string[],
  resolveEffectKeys: ResolveEffectKeys,
  state: S,
): Record<string, S> {
  const out: Record<string, S> = {};
  for (const ref of refs ?? []) {
    const keys = resolveEffectKeys(ref.itemId);
    for (const key of keys) out[key] = state;
    if (keys.length === 0) warnings.push(`${slot}: "${ref.name}" — couldn't resolve its effect — skipped its effect filter.`);
  }
  return out;
}

/**
 * Translate one named build into a filter patch + warnings. Talismans resolve
 * through `resolveTalismanFamily` (the whole family, `talismanFamilyKeys`);
 * without it, through `resolveEffectKey` like weapons and accessories.
 *
 * Sets: each combo maps 1:1 to a plan. A combo with ANY unresolved `setId` is
 * dropped whole (a partial plan would silently weaken the constraint) and
 * warned — never reduced to its resolvable conds.
 */
export function translateRecoBuild(
  build: StructuredRecoBuild,
  resolveEffectKey: ResolveEffectKey,
  resolveTalismanFamily?: ResolveEffectKeys,
  /** The module effects the loaded game data knows (`chaos-module-options.json`);
   *  an effect outside it is skipped and warned. Absent → every UO_MODULE_* kept. */
  knownModuleEffects?: ReadonlySet<string>,
): RecoTranslation {
  const warnings: string[] = [];
  const single: ResolveEffectKeys = (itemId) => {
    const key = resolveEffectKey(itemId);
    return key ? [key] : [];
  };

  const mainPicks: Record<string, Record<string, boolean>> = {};
  const weaponMains = mainPicksForSlot(build.Weapon, "Weapon", warnings);
  const accessoryMains = mainPicksForSlot(build.Amulet, "Amulet", warnings);
  if (Object.keys(weaponMains).length > 0) mainPicks.weapon = weaponMains;
  if (Object.keys(accessoryMains).length > 0) mainPicks.accessory = accessoryMains;

  const weaponEffectPicks = effectPicks(build.Weapon, "Weapon", warnings, single, "required");
  const accessoryEffectPicks = effectPicks(build.Amulet, "Amulet", warnings, single, "required");
  const talismanEffectPicks = effectPicks(build.Talisman, "Talisman", warnings, resolveTalismanFamily ?? single, "preferred");

  const setPlans: SetPlan[] = [];
  for (const combo of build.Set ?? []) {
    const conds = combo.map((c) => ({ setId: c.setId, count: c.count }));
    const unresolved = conds.find((c) => c.setId == null);
    if (unresolved) {
      const label = combo.map((c) => c.name).join(" + ");
      warnings.push(`Set combo "${label}" has an unresolved set — skipped the whole alternative.`);
      continue;
    }
    setPlans.push(conds.map((c) => ({ setId: c.setId as string, count: c.count })));
  }

  const priority: Record<string, number> = {};
  (build.SubstatPrio ?? []).forEach((tier, tierIndex) => {
    const weight = tierWeight(tierIndex);
    for (const engineKey of tier) {
      const prioKey = STAT_TO_PRIORITY[engineKey];
      if (!prioKey) {
        warnings.push(`SubstatPrio: unknown stat "${engineKey}" — skipped.`);
        continue;
      }
      // First (best) tier wins — later tiers map a lower weight onto the same
      // bucket (e.g. atk in tier 0 + atkPct in tier 2 both → "atk").
      if (priority[prioKey] == null) priority[prioKey] = weight;
    }
  });

  const chaos = translateChaos(build, warnings, knownModuleEffects);

  return {
    patch: { mainPicks, weaponEffectPicks, accessoryEffectPicks, talismanEffectPicks, setPlans, priority, ...(chaos ? { chaos } : {}) },
    warnings,
  };
}

/** A reco's `Reactor` / `Module` → ChaosPrefs. An unknown line (stat outside
 *  the reactor's, or `element` on a stat without ELEM line) or module effect is
 *  skipped and warned; a tier left empty is dropped. Undefined when nothing is
 *  left. */
function translateChaos(
  build: StructuredRecoBuild,
  warnings: string[],
  knownModuleEffects: ReadonlySet<string> | undefined,
): ChaosPrefs | undefined {
  const reactor: string[][] = [];
  for (const tier of build.Reactor ?? []) {
    const tokens: string[] = [];
    for (const line of tier) {
      const token = reactorToken(String(line?.stat), line?.element === true);
      if (!isReactorToken(token)) {
        warnings.push(`Reactor: unknown line "${String(line?.stat)}${line?.element ? " (element)" : ""}" — skipped.`);
        continue;
      }
      if (!tokens.includes(token)) tokens.push(token);
    }
    if (tokens.length > 0) reactor.push(tokens);
  }
  const module: string[] = [];
  for (const m of build.Module ?? []) {
    const effect = String(m?.effect);
    const known = knownModuleEffects ? knownModuleEffects.has(effect) : effect.startsWith("UO_MODULE_");
    if (!known) {
      warnings.push(`Module: unknown effect "${effect}" — skipped.`);
      continue;
    }
    if (!module.includes(effect)) module.push(effect);
  }
  return reactor.length > 0 || module.length > 0 ? { reactor, module } : undefined;
}
