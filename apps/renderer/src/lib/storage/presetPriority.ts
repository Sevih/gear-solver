/**
 * Preset priority ranking — account-global, persisted, on the model
 * of the hero ranks (`heroPriority`, same `rankPriority` operations).
 *
 * - Rank: a UNIQUE integer per preset (key = `preset.num` as a string), rank 1
 *   = highest priority, unranked = lowest. A preset never offered a rank gets
 *   one in the in-game order (`presetGameOrder`); clearing it sticks.
 * - No lock any more (sevih, 16/12 17:23): `gs.presets.locked` is no longer
 *   read; an old backup that carries it still imports (the key stays known).
 *
 * - Used only while `PRESET_RANK_FOLLOWS_KEY` is off: on (the default), the rank
 *   IS the in-game order, read at each import (`effectivePresetRank`), and the
 *   stored ranks wait untouched.
 *
 * Edited from the Presets tab; read by the solver through `presetHolds`
 * (`lib/presets/presetHolds.ts`). Owned by `App` so an edit is live for the
 * (kept-mounted) Builder.
 */
import { loadSeen, persistSeen, type PriorityRank } from "./rankPriority.js";

export const PRESET_RANK_KEY = "gs.presets.rank";
/** `boolean`, absent = true: the Re-optimize order is the preset order. */
export const PRESET_RANK_FOLLOWS_KEY = "gs.presets.rankFollowsOrder";
/** Every preset num (as a string) already offered a default rank. */
export const PRESET_SEEN_KEY = "gs.presets.seen";
/** Locked preset nums (`number[]`) — no longer read (the preset lock is
 *  gone, 16/12); kept known so an old backup imports as before. */
export const PRESET_LOCKED_KEY = "gs.presets.locked";
/** Preset num (string) → how « Re-optimize presets » picks its outfit
 *  (`PresetRules`, `lib/presets/reoptimize.ts`). */
export const PRESET_RULES_KEY = "gs.presets.rules";

/** preset num (string) → unique integer rank. Absent = unranked (lowest). */
export type PresetRank = PriorityRank;

export function loadSeenPresets(): Set<string> {
  return loadSeen(PRESET_SEEN_KEY);
}

export function persistSeenPresets(keys: Iterable<string>): void {
  persistSeen(PRESET_SEEN_KEY, keys);
}
