/**
 * The lineups saved in the game (plugin 0.7.0+), one file per content in the
 * capture folder. Each is read again when its mtime moves (the capture status
 * the Steam follower polls), on its own: a lineup saved doesn't re-import the
 * account. A file not written yet, or wiped, gives none.
 */
import { useEffect, useMemo, useState } from "react";
import { parseLineups, type GameData, type Lineup } from "@gear-solver/core";
import { LINEUP_CONTENTS, type LineupFile } from "../lib/teams/gameTeams.js";

export function useLineups(mtimes: Partial<Record<LineupFile, number | null>> | undefined, game: GameData | null): Lineup[] {
  const [raw, setRaw] = useState<Partial<Record<LineupFile, { mtime: number; json: unknown }>>>({});
  const key = LINEUP_CONTENTS.map((c) => mtimes?.[c.file] ?? "-").join("|");
  useEffect(() => {
    let alive = true;
    const want = key.split("|");
    LINEUP_CONTENTS.forEach((c, i) => {
      const mtime = want[i] === "-" ? null : Number(want[i]);
      if (mtime == null) return;
      void fetch(`/captured/${c.file}.json`).then((r) => (r.ok ? r.json() : null)).then((json: unknown) => {
        if (alive) setRaw((cur) => (cur[c.file]?.mtime === mtime ? cur : { ...cur, [c.file]: { mtime, json } }));
      }).catch(() => { /* half written or unreachable: the next change reads it again */ });
    });
    return () => { alive = false; };
  }, [key]);
  return useMemo(() => {
    const want = key.split("|");
    return LINEUP_CONTENTS.flatMap((c, i) => (want[i] === "-" ? [] : parseLineups(c.id, raw[c.file]?.json, game ?? undefined)));
  }, [raw, key, game]);
}
