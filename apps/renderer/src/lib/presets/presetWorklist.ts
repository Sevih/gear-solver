/**
 * Worklist lines of a preset for one of its heroes — what the Presets tab's
 * "+ Worklist" queues: the preset's pieces the hero doesn't wear yet,
 * its Chaos reactor and module included
 * (`diffBuildVsLoadout`, the Builder's rule), then the gems (`worklistChangesFor`):
 * those kept for the preset (`presetGems.ts`), else the EE's `bestEeGemsFor`
 * proposes, the Talisman untouched. A piece the inventory no longer holds can't be queued: it is left
 * out and counted.
 *
 * Pure: the screen wraps the lines into a `WorklistEntry`.
 */
import type { GameData, GearPiece, Inventory } from "@gear-solver/core";
import { diffBuildVsLoadout } from "../buildDiff.js";
import { worklistChangesFor } from "../worklist/changes.js";
import type { WorklistChange } from "../storage/worklist.js";
import { presetOutfit, type PresetRow } from "./presetRows.js";
import type { GemAllocationPick } from "./evaluate.js";

export interface PresetWorklist {
  changes: WorklistChange[];
  /** Piece lines — the `upg` of the entry. */
  upg: number;
  /** Preset pieces missing from the inventory, left out of `changes`. */
  missing: number;
}

export function presetWorklistFor(
  heroUid: string,
  row: PresetRow,
  gems: GemAllocationPick | null,
  inventory: Inventory,
  game: GameData | null,
): PresetWorklist {
  const pieceByUid = new Map<string, GearPiece>(inventory.gear.map((g) => [g.uid, g]));
  const uids = presetOutfit(row).map((p) => p.uid);
  // The hero's EE joins the diff for its gem lines only — it is worn, so it
  // never makes a piece line.
  const ee = inventory.gear.find((g) => g.slot === "exclusive" && g.equippedBy === heroUid);
  if (ee && gems?.ee) uids.push(ee.uid);
  const changes = worklistChangesFor(
    diffBuildVsLoadout(uids, heroUid, pieceByUid),
    { talisman: [...(gems?.talisman ?? [])], ee: [...(gems?.ee ?? [])] },
    game,
  );
  return { changes, upg: changes.filter((c) => c.kind !== "gem").length, missing: row.missingCount };
}
