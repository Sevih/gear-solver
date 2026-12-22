/**
 * Equip / Unequip client — moves gear by rewriting the captured snapshot.
 *
 * The transform itself lives in `@gear-solver/core` (`equipItem`, pure +
 * tested); here we just run it against the loaded game data (needed to
 * resolve a piece's slot) and persist the result by POSTing the FULL rewritten
 * `user_item.json` back to the local server, which writes it to disk
 * (`<capture folder>/user_item.json`). The caller re-imports the inventory
 * afterwards (e.g. `refreshInventory` in App.tsx) to pick the edit up.
 *
 * Wired to the Builder via "Apply to snapshot" (applies a solved build's pieces to
 * the selected hero in one atomic snapshot rewrite — see `equipPieces`), to a gear
 * slot of Heroes › Stats and gear (`SlotPicker`: one piece equipped or taken off) and to
 * the Worklist's Apply locally / Apply all (`equipPieces`, `equipAssignments`).
 */
import { equipItem, unequipItem, type GameData, type RawUserItem } from "@gear-solver/core";
import type { SteamStatus } from "./steam.js";

/** Read the current captured snapshot (served live by the dev middleware /
 *  prod server) and its ETag. Null when no capture is present or the shape is
 *  unexpected. */
async function fetchRawUserItem(): Promise<{ raw: RawUserItem; etag: string | null } | null> {
  try {
    const r = await fetch("/captured/user_item.json");
    if (!r.ok) return null;
    const j = (await r.json()) as RawUserItem | null;
    return j && Array.isArray(j.ItemList) ? { raw: j, etag: r.headers.get("etag") } : null;
  } catch {
    return null;
  }
}

/** How an equip ended: written, no readable snapshot to edit, refused because
 *  the game is open (409 — the plugin owns the snapshot then, and in-game moves
 *  reach it by themselves), or any other write failure. */
export type EquipOutcome = "ok" | "no-snapshot" | "game-open" | "failed";

/** Inline error per failed outcome, shared by the Builder's equip popup and the
 *  Worklist's apply actions. The 409 one mirrors the server's refusal
 *  (api-handler.ts): in-game moves already reach the app on their own. */
export const EQUIP_FAILURE: Record<Exclude<EquipOutcome, "ok">, string> = {
  "game-open": "The game is open: the app now follows in-game moves by itself — close it to apply a local-only edit.",
  "no-snapshot": "Couldn't read the captured snapshot. Capture again (reach the lobby) or re-import it, then retry.",
  failed: "Couldn't write the snapshot. Retry in a moment.",
};

/** Why the Builder's "Apply to snapshot" is greyed out before any click, or
 *  null when it may run: the plugin captures a running game — the same signal
 *  the server refuses the write on (409, `steamPluginCapturing`), as polled by App's
 *  Steam status. The 409 after a click stays as the safety net (the poll can
 *  lag behind a game just launched). */
export function applyBlockedReason(steam: Pick<SteamStatus, "live" | "captureBroken"> | null): string | null {
  return steam?.live && !steam.captureBroken ? "The game is open: close it to apply a build to the snapshot (in-game moves already reach the app on their own)." : null;
}

/** Edits tried again when the snapshot moved between the read and the write. */
const EDIT_TRIES = 3;

/** Read the snapshot, edit it, write it — again when it changed meanwhile (412:
 *  the server just folded the last in-game moves into it). */
async function editUserItem(edit: (raw: RawUserItem) => RawUserItem): Promise<EquipOutcome> {
  for (let i = 0; i < EDIT_TRIES; i++) {
    const read = await fetchRawUserItem();
    if (!read) return "no-snapshot";
    const outcome = await writeUserItem(edit(read.raw), read.etag);
    if (outcome !== "stale") return outcome;
  }
  return "failed";
}

/** Persist a rewritten snapshot, marked as edited here until the next capture
 *  (the Worklist keeps its lines meanwhile). "stale" = `etag` is no longer the
 *  snapshot's. */
async function writeUserItem(raw: RawUserItem, etag: string | null): Promise<EquipOutcome | "stale"> {
  try {
    const r = await fetch("/api/captured/user-item", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(etag ? { "If-Match": etag } : {}) },
      body: JSON.stringify({ ...raw, EditedInApp: true } satisfies RawUserItem),
    });
    return r.ok ? "ok" : r.status === 409 ? "game-open" : r.status === 412 ? "stale" : "failed";
  } catch {
    return "failed";
  }
}

/** The CharUID of "nobody": a move onto it takes the piece off. */
const UNEQUIPPED_CHAR = "0";

/** Equip several pieces onto `charUid` in ONE snapshot rewrite (and take
 *  `takeOffUids` off, for the slots a build leaves empty) — fetch once,
 *  fold `equipItem` over each uid, write once (atomic; no per-piece round-trip).
 *  Used by the Builder's "Apply to snapshot" to apply a whole solved build. Pieces
 *  currently on another hero are moved (stolen); same-slot duplicates within the
 *  list resolve in order. Empty/unknown uids are skipped (no-op clones).
 *  Returns "ok" once persisted (the caller should re-import the inventory),
 *  else why not. */
export async function equipPieces(game: GameData, itemUids: string[], charUid: string, takeOffUids: readonly string[] = []): Promise<EquipOutcome> {
  return editUserItem((raw) => {
    let next = raw;
    // Slots the build leaves empty (`takeOffsOf`): what the hero wears there
    // goes back to the bag — first, so a take-off never undoes an equip.
    for (const uid of takeOffUids) if (uid) next = unequipItem(next, uid);
    for (const uid of itemUids) if (uid) next = equipItem(next, game, uid, charUid);
    return next;
  });
}

/** Apply a heterogeneous batch of `{ uid → heroUid }` moves in ONE snapshot
 *  rewrite (fetch once, fold `equipItem` over each, write once). Unlike
 *  `equipPieces` (all onto one hero), each move can target a different hero —
 *  the Worklist's "Apply all" across queued builds. A take-off (`heroUid` "0",
 *  a slot a build leaves empty) runs FIRST, and only while the piece is still
 *  on the hero it comes off (`from`): run after an equip, it could take a
 *  piece back from the hero who just got it (A leaves P's slot empty, B takes
 *  P — R-133). The equips that follow are order-independent for a consistent
 *  batch (`equipItem`'s steal semantics) — no single copy claimed by two
 *  heroes AND no hero given two pieces for one slot (otherwise the last move
 *  wins; `planWorklist` drops the older of two same-hero, same-slot changes so
 *  its batch is consistent) — so the caller is free to pass a
 *  dependency-ordered list for tidiness without depending on it for
 *  correctness.
 *  Returns "ok" once persisted (the caller should re-import the inventory),
 *  else why not — same outcomes as `equipPieces`. */
export async function equipAssignments(
  game: GameData,
  moves: ReadonlyArray<{ uid: string; heroUid: string; from?: string }>,
): Promise<EquipOutcome> {
  return editUserItem((raw) => {
    let next = raw;
    for (const m of moves) {
      if (!m.uid || m.heroUid !== UNEQUIPPED_CHAR) continue;
      const holder = next.ItemList.find((it) => it.ItemUID === m.uid)?.CharUID;
      if (m.from === undefined || holder === m.from) next = unequipItem(next, m.uid);
    }
    for (const m of moves) if (m.uid && m.heroUid !== UNEQUIPPED_CHAR) next = equipItem(next, game, m.uid, m.heroUid);
    return next;
  });
}
