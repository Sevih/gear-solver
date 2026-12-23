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
import { parseGameTeams } from "./parse.js";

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
  /** Entries used (the game counts one once the first wave is won, not when
   *  the Rift starts) and bought, on the game day of `at`. */
  played: number;
  bought: number;
  gauge: number;
  /** When the last answer came (ISO UTC). */
  at: string;
}

/** A team sent into a wave (plugin 0.9.0+). */
export interface RiftFight {
  /** When the wave started (ISO UTC): what tells two fights apart. */
  at: string;
  boss: string;
  /** The team as the game has it: `Num`, its name decoded, its heroes' uids. */
  num: number;
  name: string;
  heroes: string[];
  /** The wave was won. False for a fight lost, left or still going. */
  won: boolean;
}

/** The waves won in the run in progress. */
export interface RiftWins {
  /** Waves won before the file starts: only the capture's hero counts
   *  (`Character.riftUses`) say who played them. */
  before: number;
  /** The heroes of each wave won since. */
  won: string[][];
  /** Waves won since with a team the file doesn't have. */
  unknown: number;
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

const RUN_START = "/chaosRift/start";
const RUN_END = "/chaosRift/complete";
const WAVE_START = "/chaosRift/wave/start";
const WAVE_FINISH = "/chaosRift/wave/finish";

function linesOf(text: string): Json[] {
  return text.split("\n").flatMap((line) => {
    if (!line.trim()) return [];
    try { const e: unknown = JSON.parse(line); return isRecord(e) ? [e] : []; } catch { return []; }
  });
}

/** The teams sent into the waves of the file, in order (a start without a
 *  boss or a hero is left out), and the waves won in the run in progress. */
export function parseRiftFights(text: string): { fights: RiftFight[]; run: RiftWins | null } {
  const fights: RiftFight[] = [];
  let last: { kind: number; wave: number } | null = null;
  let run: RiftWins | null = null;
  let open: RiftFight | null = null;
  for (const e of linesOf(text)) {
    if (e.path === WAVE_START) {
      open = fightOf(e);
      if (open) fights.push(open);
      continue;
    }
    const info = isRecord(e.res) && isRecord(e.res.ChaosRiftInfo) ? e.res.ChaosRiftInfo : null;
    if (!info) { open = null; continue; }
    const now = { kind: num(info.ChaosType), wave: num(info.Wave) };
    // The game sets its heroes' counts back to 0 at the end of the run.
    if (now.wave <= 0 || e.path === RUN_END) run = null;
    else if (!run || e.path === RUN_START || now.kind !== last?.kind) run = { before: e.path === RUN_START ? 0 : now.wave - 1, won: [], unknown: 0 };
    else if (last && now.wave > last.wave) {
      // The wave moves on only when it is won.
      const seen = e.path === WAVE_FINISH ? open : null;
      if (seen) { seen.won = true; run.won.push(seen.heroes); }
      run.unknown += now.wave - last.wave - (seen ? 1 : 0);
    }
    last = now;
    open = null;
  }
  return { fights, run };
}

function fightOf(e: Json): RiftFight | null {
  const req = isRecord(e.req) ? e.req : {};
  const deck = parseGameTeams([req.Deck])[0];
  const boss = num(req.DungeonID);
  const heroes = [...new Set(deck?.heroes.filter((u) => u != null))];
  if (!deck || boss <= 0 || heroes.length === 0 || typeof e.at !== "string") return null;
  return { at: e.at, boss: String(boss), num: deck.num, name: deck.name, heroes, won: false };
}

/** The state after every answer of the file; null when none can be read. A
 *  line cut short (read while written) is skipped. */
export function parseChaosRift(text: string): RiftState | null {
  let state: RiftState | null = null;
  for (const e of linesOf(text)) {
    if (!isRecord(e.res)) continue;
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
