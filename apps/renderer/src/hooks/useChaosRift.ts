/**
 * The player's Chaos Rift as the plugin last saw it (`chaos_rift.ndjson`, 0.7.0+),
 * read again when its mtime moves (the capture status the Steam follower
 * polls), and the teams sent into its waves. Null and none until the plugin wrote one, or once it is wiped.
 */
import { useEffect, useState } from "react";
import { parseChaosRift, parseRiftFights, type RiftFight, type RiftState, type RiftWins } from "@gear-solver/core";

interface ChaosRiftRead { state: RiftState | null; fights: readonly RiftFight[]; wins: RiftWins | null }
const NONE: ChaosRiftRead = { state: null, fights: [], wins: null };

export function useChaosRift(mtime: number | null | undefined): ChaosRiftRead {
  const [read, setRead] = useState<ChaosRiftRead>(NONE);
  useEffect(() => {
    if (mtime == null) return;
    let alive = true;
    void fetch("/captured/chaos_rift.ndjson").then((r) => (r.ok ? r.text() : null)).then((text) => {
      if (alive && text != null) {
        const { fights, run } = parseRiftFights(text);
        setRead({ state: parseChaosRift(text), fights, wins: run });
      }
    }).catch(() => { /* unreachable: the next change reads it again */ });
    return () => { alive = false; };
  }, [mtime]);
  return mtime == null ? NONE : read;
}
