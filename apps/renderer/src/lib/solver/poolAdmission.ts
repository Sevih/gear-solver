/**
 * What may enter a slot's pool: the owner scope, the exclusions, the presets'
 * rule, the "Maxed only" floor, the quality, the class, and the main, effect,
 * +15 passive and set picks of the filters. Read once per solve, before any
 * projection: the pieces are judged as they are.
 */
import type { GameRules, GearPiece } from "@gear-solver/core";
import { ownerGate, type OwnerScope } from "../chaos/chaosPick.js";
import { gradeAtLeast, passiveGroupOf, passiveOfGearPiece } from "../singularityPassives.js";
import { presetBlockedUids } from "../presets/presetHolds.js";
import type { SolveRequest } from "./types.js";
import { gearPieceQualityTier, QUALITY_TIERS, type QualityTier } from "../quality.js";
import { mainStatKeysOf } from "./builderFilters.js";
import { spreadFamilyPicks, talismanFamilies } from "./talismanFamily.js";
import { maxedFloorOf, meetsMaxedFloor } from "./reforgeProjection.js";

/** Map engine GearSlot → design SlotId used by the BuilderScreen's
 *  mainPicks / effect chip maps. Only `ooparts` differs (UI calls it
 *  Talisman); the rest are 1:1. */
function engineToDesign(slot: string): string {
  return slot === "ooparts" ? "talisman" : slot;
}

/** What the admission reads of a solve: its estimate says as much. */
export type AdmissionRequest = Pick<SolveRequest, "game" | "inventory" | "filters" | "heroUid" | "heroPriority" | "excludedPieceUids" | "worklistClaims" | "presetHolds" | "targetPresetNum" | "reservedTalismanMains">;

/** The pieces of `gear` that open a slot's pool. `locked`: the player settled
 *  the slot, no prune touches it. « Keep current » holds the piece worn there
 *  (the solver then only fills the empty slots, gems aside), but not a Talisman
 *  whose main stat a teammate placed before took: the build would come out
 *  stale; a slot left empty (`options.emptySlots`) has none. */
export function openPoolOf(req: Pick<AdmissionRequest, "filters" | "heroUid" | "reservedTalismanMains">, allow: PoolAdmission["allow"], gear: readonly GearPiece[], slot: string): { pool: GearPiece[]; locked: boolean } {
  const { emptySlots, keepCurrent } = req.filters.options;
  if ((emptySlots as readonly string[] | undefined)?.includes(slot)) return { pool: [], locked: true };
  const worn = keepCurrent ? gear.find((g) => g.slot === slot && g.equippedBy === req.heroUid && !(slot === "ooparts" && mainStatKeysOf(g).some((s) => req.reservedTalismanMains?.includes(s)))) : undefined;
  return worn ? { pool: [worn], locked: true } : { pool: gear.filter((g) => allow(g, slot)), locked: false };
}

export interface PoolAdmission {
  /** The piece may stand in this slot. Counts the drops below as it goes. */
  allow: (g: GearPiece, slot: string) => boolean;
  /** Whose gear may be taken — the Chaos candidates and the gem pool follow it too. */
  ownerScope: Required<OwnerScope> & { excludedHeroes: Set<string> };
  excludedPieces: ReadonlySet<string>;
  /** The advised talismans: they narrow the pool only when it holds one. */
  preferredTalismanEffects: ReadonlySet<string>;
  /** Pieces rejected for an excluded main / for their +15 passive, per engine slot. */
  mainExcludedDrops: Readonly<Record<string, number>>;
  passiveExcludedDrops: Readonly<Record<string, number>>;
  /** Pieces that only miss the main stats picked. */
  otherMainDrops: Readonly<Record<string, number>>;
}

export function poolAdmission(req: AdmissionRequest, heroClass: string | null, rules: GameRules): PoolAdmission {
  const { game, filters, heroUid } = req;
  // Effect picks → split into required (filter pool) vs excluded (filter
  // pool too — they shouldn't appear at all). `required` is OR-list at the
  // slot level: a weapon must match ONE of the required icons.
  const requiredWeaponEffects = new Set(
    Object.entries(filters.weaponEffectPicks).filter(([, v]) => v === "required").map(([k]) => k),
  );
  const excludedWeaponEffects = new Set(
    Object.entries(filters.weaponEffectPicks).filter(([, v]) => v === "excluded").map(([k]) => k),
  );
  const requiredAccessoryEffects = new Set(
    Object.entries(filters.accessoryEffectPicks).filter(([, v]) => v === "required").map(([k]) => k),
  );
  const excludedAccessoryEffects = new Set(
    Object.entries(filters.accessoryEffectPicks).filter(([, v]) => v === "excluded").map(([k]) => k),
  );
  // Talisman: required/excluded filter in `allow` like the weapon ones;
  // preferred narrows the built pool below, only when it leaves something.
  // A pick on one star counts for its whole family, as the Unique gear panel
  // shows it (R-148: required over excluded when the stars disagree).
  const talismanEffectPicks = Object.entries(spreadFamilyPicks(filters.talismanEffectPicks ?? {}, talismanFamilies(game.equipment)));
  const requiredTalismanEffects = new Set(talismanEffectPicks.filter(([, v]) => v === "required").map(([k]) => k));
  const excludedTalismanEffects = new Set(talismanEffectPicks.filter(([, v]) => v === "excluded").map(([k]) => k));
  const preferredTalismanEffects = new Set(talismanEffectPicks.filter(([, v]) => v === "preferred").map(([k]) => k));
  // +15 passive picks per group (weapon / accessory / the four armor pieces):
  // the families excluded at any grade, and the required ones with their
  // minimum grade (OR inside a group). Only the pieces that already carry the
  // passive count — the ascended projection adds one after this filter.
  const passiveRules = Object.fromEntries(Object.entries(filters.passivePicks ?? {}).map(([group, picks]) => {
    const entries = Object.entries(picks ?? {});
    return [group, {
      excluded: new Set(entries.filter(([, p]) => p.state === "excluded").map(([family]) => family)),
      required: new Map(entries.filter(([, p]) => p.state === "required").map(([family, p]) => [family, p.minGrade])),
    }];
  }));

  // Quality gate — drop pieces whose rolled-substat quality is below the
  // chosen tier. `minQualityRank < 0` (unset / unknown) disables the check.
  // Talisman / EE return a null tier and are never gated.
  const minQualityRank = filters.minQuality
    ? QUALITY_TIERS.indexOf(filters.minQuality as QualityTier)
    : -1;

  const equippedScope = filters.options.equippedScope ?? "all";
  const heroPriority = req.heroPriority ?? {};
  // Account-global "never use" pieces (Inventory right-click → exclude). Built
  // once; checked first in `allow` so an excluded piece never enters any pool.
  const excludedPieces = new Set(req.excludedPieceUids ?? []);
  // Worklist reservations — a piece claimed by another hero's queued build is
  // treated as if EQUIPPED on that hero (its future state), so the scope/rank
  // rules below apply to reservations exactly like to real equipment. A claim
  // overrides the physical `equippedBy` (the claim is where the piece is going).
  const worklistClaims = req.worklistClaims ?? {};
  // In-game presets — when a preset is optimized, the pieces of every preset
  // not strictly lower priority than it. Built once; checked right after the exclusions.
  const presetBlocked = presetBlockedUids(req.presetHolds, req.targetPresetNum);
  // Team context — the Talisman main stats the members placed before took: a
  // Talisman with one of them is out of the pool (a Talisman's main applies to
  // the whole team and doesn't stack). Never written to the member's filters.
  const reservedTalismanMains = new Set(req.reservedTalismanMains ?? []);
  // "Only maxed" = NO extrapolation: the solve only uses pieces ALREADY at
  // their own ceiling in the reforge mode, taken as-is (the projection below
  // is skipped). The floor is each piece's ceiling (`meetsMaxedFloor` on
  // `pieceReforgePlan`), "or better" is fine — a +15R9 piece qualifies for a
  // +10R6 solve and is scored on its real, higher rolls:
  //   - off  → no gate (pieces in their current state, whatever the level);
  //   - a 6★ `unique` → the mode's state: +10R6 → enhance ≥ 10 AND ≥ 6
  //     reforges; +10R9 → ≥ 10 AND ≥ 9; +15R9 → ≥ 15 AND ≥ 9;
  //   - a piece that can't ascend → +10 AND its own budget (its star under
  //     6★, 6 for a 6★), in every mode.
  // Talisman is gated on enhance only (gems replace reforge there), capped at
  // its own +10 ceiling; the hero's own EE never goes through `allow`. Replaces the old flat `enhance < 15`
  // cut, which was mode-blind (it excluded +10 endgame gear from +10 solves).
  const maxedFloor = maxedFloorOf(filters.options.onlyMaxed, filters.options.reforgeMode ?? "disable");
  // Pieces `allow` rejected for an excluded main, per engine slot — reported
  // in `poolSizes` so an emptied slot can name the cause.
  const mainExcludedDrops: Record<string, number> = {};
  // Pieces `allow` rejected for their +15 passive, per engine slot — same use.
  const passiveExcludedDrops: Record<string, number> = {};
  const otherMainDrops: Record<string, number> = {};
  // Owner gate shared by `allow` and the Chaos candidates — see below.
  const ownerScope = { heroUid, equippedScope, heroPriority, excludedHeroes: new Set(filters.excludedHeroes), worklistClaims };
  const ownerAllowed = ownerGate(ownerScope);
  const excludedSets = new Set<string>(filters.excludedSets);
  // Per-slot filter helper. Returns true if the piece is allowed in this slot.
  const allow = (g: GearPiece, slot: string): boolean => {
    if (g.slot !== slot) return false;
    if (excludedPieces.has(g.uid)) return false;
    if (presetBlocked.has(g.uid)) return false;
    // Owned by ANOTHER hero — physically equipped OR reserved by a worklist
    // claim. Own + free gear is always in. The scope gates the rest: "none"
    // excludes all; "lower" keeps only gear on a strictly lower-priority hero
    // (so equal/higher heroes are never stripped); "all" keeps everything
    // (legacy). Excluded heroes are out regardless. The selected hero is exempt
    // from both checks — the picker lists every character so the user CAN tick
    // himself, but doing so must not drop his own equipped gear (invariant:
    // own gear is always in). The gem pool mirrors this via its own opts.
    if (!ownerAllowed(g)) return false;
    if (!meetsMaxedFloor(g, slot, maxedFloor, game.enhance.maxEnhanceLevel, rules)) return false;
    // Quality gate — only on slots that have a quality tier (null → keep).
    if (minQualityRank >= 0) {
      const tier = gearPieceQualityTier(g);
      if (tier && QUALITY_TIERS.indexOf(tier) < minQualityRank) return false;
    }
    if (heroClass && g.classLimit && g.classLimit !== heroClass) return false;
    // Main stat picks (per design slot — only weapon/accessory/talisman in UI).
    // An excluded main rejects the piece before the acceptables are checked;
    // so does, on the Talisman in team context, a main an earlier member's
    // Talisman took (counted with the excluded mains).
    const dslot = engineToDesign(slot);
    const mainPicks = filters.mainPicks[dslot] ?? {};
    const mainExcludes = filters.mainExcludes?.[dslot] ?? {};
    let otherMain = false;
    const hasPicks = Object.keys(mainPicks).length > 0;
    const hasExcludes = Object.keys(mainExcludes).length > 0;
    const hasTeamTaken = slot === "ooparts" && reservedTalismanMains.size > 0;
    if (hasPicks || hasExcludes || hasTeamTaken) {
      const stats = mainStatKeysOf(g);
      if ((hasExcludes && stats.some((s) => mainExcludes[s])) || (hasTeamTaken && stats.some((s) => reservedTalismanMains.has(s)))) {
        mainExcludedDrops[slot] = (mainExcludedDrops[slot] ?? 0) + 1;
        return false;
      }
      otherMain = hasPicks && !stats.some((s) => mainPicks[s]);
    }
    // Effect picks — weapon / accessory / talisman. Keyed on `setId` (the unique
    // UniqueOptionID effect identity), NOT `effectIcon` — distinct effects can
    // share an icon (the Recklessness family), which would make an icon filter
    // match the wrong variants.
    if (slot === "weapon" || slot === "accessory" || slot === "ooparts") {
      const def = game.equipment[String(g.itemId)];
      const effKey = def?.setId ?? null;
      const excludedEffects = slot === "weapon" ? excludedWeaponEffects : slot === "accessory" ? excludedAccessoryEffects : excludedTalismanEffects;
      const requiredEffects = slot === "weapon" ? requiredWeaponEffects : slot === "accessory" ? requiredAccessoryEffects : requiredTalismanEffects;
      if (effKey && excludedEffects.has(effKey)) return false;
      if (requiredEffects.size > 0 && (!effKey || !requiredEffects.has(effKey))) return false;
    }
    // +15 passive picks — an excluded family rejects the piece at any grade;
    // with a required family in the group, the piece must carry one of them at
    // its minimum grade or better (no passive, or an unreadable grade, fails).
    const passiveRule = passiveRules[passiveGroupOf(slot) ?? ""];
    if (passiveRule && (passiveRule.excluded.size > 0 || passiveRule.required.size > 0)) {
      const passive = passiveOfGearPiece(g);
      const min = passive ? passiveRule.required.get(passive.family) : undefined;
      const rejected = (passive != null && passiveRule.excluded.has(passive.family))
        || (passiveRule.required.size > 0 && (min == null || passive?.grade == null || !gradeAtLeast(passive.grade, min)));
      if (rejected) {
        if (!otherMain) passiveExcludedDrops[slot] = (passiveExcludedDrops[slot] ?? 0) + 1;
        return false;
      }
    }
    // Excluded sets — drop the piece outright.
    if (g.armorSetId && excludedSets.has(g.armorSetId)) return false;
    if (otherMain) otherMainDrops[slot] = (otherMainDrops[slot] ?? 0) + 1;
    return !otherMain;
  };
  return { allow, ownerScope, excludedPieces, preferredTalismanEffects, mainExcludedDrops, passiveExcludedDrops, otherMainDrops };
}
