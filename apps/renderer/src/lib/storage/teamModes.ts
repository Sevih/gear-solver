/**
 * Custom modes persistence — the modes the user adds to the Teams tab
 * (`lib/teams/teamModes.ts`), in localStorage under one list
 * (`gs.teams.modes`), read and written by the tab's `usePersistedState`
 * (reloaded after a backup import). Read tolerantly: a malformed mode is skipped, a
 * malformed boss of a mode dropped.
 */
import { validModeName, type CustomBoss, type CustomMode } from "../teams/teamModes.js";

export const TEAM_MODES_KEY = "gs.teams.modes";

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function readMode(e: unknown): CustomMode | null {
  if (!isRecord(e)) return null;
  if (typeof e.id !== "string" || typeof e.name !== "string" || validModeName(e.name) !== e.name) return null;
  if (typeof e.createdAt !== "number") return null;
  const bosses: CustomBoss[] = [];
  for (const b of Array.isArray(e.bosses) ? e.bosses : []) {
    if (!isRecord(b) || typeof b.id !== "string" || typeof b.name !== "string" || validModeName(b.name) !== b.name) continue;
    if (bosses.some((x) => x.id === b.id)) continue;
    bosses.push({ id: b.id, name: b.name });
  }
  return { id: e.id, name: e.name, bosses, createdAt: e.createdAt };
}

/** Whether `parseTeamModes` would keep this stored mode — `applyBackup` merges
 *  and counts only those. */
export function isReadableTeamMode(entry: unknown): boolean {
  return readMode(entry) !== null;
}

/** The stored list as it loads (the Teams tab's `usePersistedState` codec). */
export function parseTeamModes(raw: string): CustomMode[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const ids = new Set<string>();
    return parsed.flatMap((e) => {
      const m = readMode(e);
      if (!m || ids.has(m.id)) return [];
      ids.add(m.id);
      return [m];
    });
  } catch {
    return [];
  }
}

