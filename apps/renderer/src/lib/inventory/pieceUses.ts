/**
 * What the player keeps a piece for: the presets and the lineups saved in the
 * game, the local presets, the saved builds, the teams (those not saved yet included), the Worklist. Gear › Scrap's built-in
 * rules never offer such a piece ("Not in a preset").
 *
 * Read to err on the side of keeping: a stored entry is searched whole for the
 * uids of owned pieces, so one of an older or broken shape still protects its
 * own; a source that can't be read at all makes every use unknown.
 */
import type { Inventory, Lineup } from "@gear-solver/core";
import type { UiPiece } from "../../design/adapter.js";
import { LOCAL_PRESETS_KEY } from "../storage/localPresets.js";
import { SAVED_BUILDS_KEY } from "../storage/savedBuilds.js";
import { TEAM_DRAFTS_KEY, TEAMS_KEY } from "../storage/teams.js";
import { WORKLIST_KEY } from "../storage/worklist.js";
import { LINEUP_CONTENTS } from "../teams/gameTeams.js";

/** Piece uid → what uses it, for the reader ("Preset #3 Boss"). */
export type PieceUses = ReadonlyMap<string, readonly string[]>;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Every string and number inside `v`, as text. */
function textsOf(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string" || typeof v === "number") out.push(String(v));
  else if (Array.isArray(v)) for (const x of v) textsOf(x, out);
  else if (isRecord(v)) for (const x of Object.values(v)) textsOf(x, out);
  return out;
}

/** A Worklist entry's lines name the piece to equip and the one it replaces,
 *  which nothing reserves; an entry without lines is searched whole. */
function worklistTexts(entry: unknown): string[] {
  if (!isRecord(entry) || !Array.isArray(entry.changes)) return textsOf(entry);
  return entry.changes.flatMap((c: unknown) => (isRecord(c) && "toUid" in c ? textsOf(c.toUid) : textsOf(c)));
}

const KEYS = [LOCAL_PRESETS_KEY, SAVED_BUILDS_KEY, TEAMS_KEY, WORKLIST_KEY];
const SEP = "\u0000";

/** What the app stores, as one text: cheap enough to read at each render, so
 *  that a team or a Worklist changed meanwhile counts at once. Null when the
 *  storage refuses. */
export function storedUses(): string | null {
  try {
    const drafts = typeof sessionStorage === "undefined" ? "" : sessionStorage.getItem(TEAM_DRAFTS_KEY) ?? "";
    return [...KEYS.map((k) => localStorage.getItem(k) ?? ""), drafts].join(SEP);
  } catch {
    return null;
  }
}

/** The uses of the inventory's pieces, or null when a source can't be read
 *  (`lineups` null: not all read). A piece can be in dozens of lineups: they are
 *  named by content only. */
export function pieceUses(inventory: Inventory, stored: string | null, lineups: readonly Lineup[] | null): PieceUses | null {
  if (stored === null || lineups === null || inventory.presetsUnread || !Array.isArray(inventory.presets)) return null;
  const owned = new Set(inventory.gear.map((g) => g.uid));
  const uses = new Map<string, string[]>();
  const add = (texts: readonly string[], label: string) => {
    for (const uid of new Set(texts)) {
      if (!owned.has(uid)) continue;
      const labels = uses.get(uid);
      if (!labels) uses.set(uid, [label]);
      else if (!labels.includes(label)) labels.push(label);
    }
  };
  const named = (kind: string, e: unknown, key = "name") => {
    const name = isRecord(e) ? e[key] : null;
    return typeof name === "string" && name.trim() ? `${kind} ${name.trim()}` : kind;
  };
  for (const p of inventory.presets) add([...p.itemUids, ...(p.chaosUids ?? [])], named(`Preset #${p.num}`, p));
  for (const l of lineups) {
    const content = LINEUP_CONTENTS.find((c) => c.id === l.content)?.name;
    add(l.teams.flatMap((t) => t.heroes.flatMap((h) => h?.gear.map((g) => g.uid) ?? [])), content ? `${content} lineup` : "Lineup");
  }
  try {
    const [locals, builds, teams, worklist, drafts = []] = stored.split(SEP).map((raw): unknown[] => {
      const v: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(v) ? v : isRecord(v) ? Object.values(v).flat() : [v];
    });
    for (const e of locals!) add(textsOf(e), named("Local preset", e));
    for (const e of builds!) add(textsOf(e), named("Saved build", e));
    for (const e of teams!) add(textsOf(e), named("Team", e));
    for (const e of drafts) add(textsOf(e), named("Unsaved team", e));
    for (const e of worklist!) add(worklistTexts(e), named("Worklist", e, "heroName"));
  } catch {
    return null;
  }
  return uses;
}

/** `pieces` with `neverUse` on those of `excluded`; the others as they are. */
export function withNeverUsed(pieces: UiPiece[], excluded: ReadonlySet<string> | undefined): UiPiece[] {
  return excluded?.size ? pieces.map((p) => (excluded.has(p.id) ? { ...p, neverUse: true } : p)) : pieces;
}

const NO_USE: readonly string[] = [];

/** `pieces` with `uses` on each; left absent, which no "Not in a preset" filter
 *  lets through, when the uses are unknown. */
export function withUses(pieces: UiPiece[], uses: PieceUses | null): UiPiece[] {
  return uses ? pieces.map((p) => ({ ...p, uses: uses.get(p.id) ?? NO_USE })) : pieces;
}
