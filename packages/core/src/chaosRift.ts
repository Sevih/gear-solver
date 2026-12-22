/**
 * The state of the player's Chaos Rift, read only, from what the game's server
 * answers (`chaos_rift.ndjson`, plugin 0.7.0+): the draw of the Rift and of
 * the Depths (its number gives the five fights, `ChaosRiftTable.draws`), the
 * effects drawn so far on their bosses, the entries used and the Depths gauge.
 *
 * The file starts at the last `/chaosRift/info` (login, daily reset) and holds
 * the answers since: buying an entry, starting, each wave, the end of a Rift
 * (which brings the next draw), the Depths reward. Folded in order.
 */
export type RiftKind = "rift" | "depths";

export interface RiftDraw {
  /** ChaosDungeonGroupID (`ChaosRiftTable.draws`). */
  group: number;
  /** Highest tier cleared, 0 when none. */
  highest: number;
  /** Boss id → the effects drawn on it. A boss not drawn yet has no entry. */
  effects: Record<string, string[]>;
}

export interface RiftState {
  draws: Partial<Record<RiftKind, RiftDraw>>;
  /** The run in progress: its tier and the wave to play (one past the last
   *  once every wave is cleared). */
  run: { kind: RiftKind; tier: number; wave: number } | null;
  /** Rifts finished (the game counts an entry once the last wave is won, not
   *  when the Rift starts) and entries bought, on the game day of `at`. */
  played: number;
  bought: number;
  gauge: number;
  /** When the last answer came (ISO UTC). */
  at: string;
}

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): number => Number(v ?? 0) || 0;
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isRecord) : []);
/** ADVENTURE_CHAOS_TYPE; null for one this version doesn't know. */
const kindOf = (v: unknown): RiftKind | null => (num(v) === 0 ? "rift" : num(v) === 1 ? "depths" : null);

function drawOf(d: Json, before: RiftDraw | undefined): RiftDraw {
  const group = num(d.GroupID);
  // A wave's answer may only hold the bosses it drew: those known for the
  // same draw stay.
  const effects = before?.group === group ? { ...before.effects } : {};
  for (const b of list(d.BuffList)) {
    const boss = num(b.dungeonID ?? b.DungeonID);
    if (boss && Array.isArray(b.BuffList)) effects[boss] = b.BuffList.map(String);
  }
  return { group, highest: num(d.HighestLevel), effects };
}

/** The state after every answer of the file; null when none can be read. A
 *  line cut short (read while written) is skipped. */
export function parseChaosRift(text: string): RiftState | null {
  let state: RiftState | null = null;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let e: unknown;
    try { e = JSON.parse(line); } catch { continue; }
    if (!isRecord(e) || !isRecord(e.res)) continue;
    const info = e.res.ChaosRiftInfo;
    // As the client: an answer without the record changes nothing.
    if (!isRecord(info)) continue;
    const draws: RiftState["draws"] = { ...state?.draws };
    for (const d of list(e.res.ChaosRiftDungeonList)) {
      const kind = kindOf(d.ChaosType);
      if (kind && num(d.GroupID)) draws[kind] = drawOf(d, draws[kind]);
    }
    const kind = kindOf(info.ChaosType);
    state = {
      draws,
      run: kind && num(info.Wave) > 0 ? { kind, tier: num(info.Level), wave: num(info.Wave) } : null,
      played: num(info.PlayCount), bought: num(info.DailyEntryBuyCount), gauge: num(info.DepthGaugeValue),
      at: typeof e.at === "string" ? e.at : "",
    };
  }
  return state;
}
