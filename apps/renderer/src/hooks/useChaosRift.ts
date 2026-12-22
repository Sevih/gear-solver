/**
 * The player's Chaos Rift as the plugin last saw it (`chaos_rift.ndjson`, 0.7.0+),
 * read again when its mtime moves (the capture status the Steam follower
 * polls). Null until the plugin wrote one, or once it is wiped.
 */
import { useEffect, useState } from "react";
import { parseChaosRift, type RiftState } from "@gear-solver/core";

export function useChaosRift(mtime: number | null | undefined): RiftState | null {
  const [read, setRead] = useState<RiftState | null>(null);
  useEffect(() => {
    if (mtime == null) return;
    let alive = true;
    void fetch("/captured/chaos_rift.ndjson").then((r) => (r.ok ? r.text() : null)).then((text) => {
      if (alive && text != null) setRead(parseChaosRift(text));
    }).catch(() => { /* unreachable: the next change reads it again */ });
    return () => { alive = false; };
  }, [mtime]);
  return mtime == null ? null : read;
}
