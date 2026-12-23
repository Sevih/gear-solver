/**
 * Files the teams sent into the Chaos Rift under their boss
 * (`lib/teams/riftPlayed.ts`), whatever the tab open. With the setting off the
 * fights are passed over, and not filed once it is back on.
 */
import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import type { GearPiece, Inventory, RiftFight } from "@gear-solver/core";
import type { SolverFilters } from "../lib/solver/builderFilters.js";
import { fileFights, freshFights, type RiftSeen } from "../lib/teams/riftPlayed.js";
import type { Team } from "../lib/teams/teams.js";

export const RIFT_SEEN_KEY = "gs.teams.riftSeen";

function readSeen(): RiftSeen | null {
  try {
    const v = JSON.parse(localStorage.getItem(RIFT_SEEN_KEY) ?? "null") as Partial<RiftSeen> | null;
    return typeof v?.at === "string" ? { at: v.at, won: v.won === true } : null;
  } catch {
    return null;
  }
}

export interface RiftPlayedIo {
  fights: readonly RiftFight[];
  inventory: Inventory | null;
  enabled: boolean;
  setTeams: Dispatch<SetStateAction<Team[]>>;
  filters: () => SolverFilters;
  notify: (message: string) => void;
}

export function fileRiftFights({ fights, inventory, enabled, setTeams, filters, notify }: RiftPlayedIo): void {
  const last = fights.at(-1);
  if (!last || !inventory || inventory.characters.length === 0) return;
  const seen = readSeen();
  const fresh = freshFights(fights, seen);
  if (fresh.length === 0) return;
  try { localStorage.setItem(RIFT_SEEN_KEY, JSON.stringify({ at: last.at, won: last.won })); } catch { return; }
  if (!enabled) return;
  const worn = new Map<string, GearPiece[]>();
  for (const g of inventory.gear) if (g.equippedBy) worn.set(g.equippedBy, [...(worn.get(g.equippedBy) ?? []), g]);
  const roster = new Set(inventory.characters.map((c) => c.uid));
  let added: Team[] = [];
  setTeams((ts) => {
    const next = fileFights(ts, fresh, { roster, worn, filters, filed: seen?.at });
    added = next.filter((t) => !ts.some((x) => x.id === t.id));
    return next as Team[];
  });
  if (added.length > 0) notify(`Chaos Rift team kept: ${added.map((t) => t.name).join(", ")}`);
}

export function useRiftPlayed(io: RiftPlayedIo): void {
  const latest = useRef(io);
  useEffect(() => { latest.current = io; });
  useEffect(() => { fileRiftFights(latest.current); }, [io.fights, io.inventory, io.enabled]);
}
