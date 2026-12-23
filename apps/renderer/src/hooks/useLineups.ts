/**
 * The lineups saved in the game (plugin 0.7.0+), one file per content in the
 * capture folder. Each is read again when its mtime moves (the capture status
 * the Steam follower polls), on its own: a lineup saved doesn't re-import the
 * account. A file not written yet, or wiped, gives none. The World Boss file
 * also holds the team set for the fight (`deck`).
 */
import { useEffect, useMemo, useState } from "react";
import { parseLineups, parseWorldBossDeck, type GameData, type Lineup, type WorldBossDeck } from "@gear-solver/core";
import { LINEUP_CONTENTS, type LineupFile } from "../lib/teams/gameTeams.js";

export function useLineups(mtimes: Partial<Record<LineupFile, number | null>> | undefined, game: GameData | null): { lineups: Lineup[]; deck: WorldBossDeck | null } {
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
    const jsonOf = (i: number) => (want[i] === "-" ? null : raw[LINEUP_CONTENTS[i]!.file]?.json);
    return {
      lineups: LINEUP_CONTENTS.flatMap((c, i) => parseLineups(c.id, jsonOf(i), game ?? undefined)),
      deck: parseWorldBossDeck(jsonOf(LINEUP_CONTENTS.findIndex((c) => c.id === "worldBoss"))),
    };
  }, [raw, key, game]);
}
