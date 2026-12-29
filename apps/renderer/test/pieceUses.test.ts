// What the player keeps a piece for (lib/inventory/pieceUses.ts), read for
// Scrap's "Not in a preset": every source, and what can't be read.
import { describe, expect, it, vi } from "vitest";
import type { Inventory, Lineup } from "@gear-solver/core";
import type { UiPiece } from "../src/design/adapter.js";
import { pieceUses, storedUses, withUses } from "../src/lib/inventory/pieceUses.js";
import { withCopies } from "../src/lib/inventory/copies.js";
import { emptyFilters, matchesFilters } from "../src/screens/inventory/filters.js";

const inv = (over: object = {}) => ({
  gear: Array.from({ length: 12 }, (_, i) => ({ uid: String(101 + i) })), characters: [],
  presets: [{ num: 3, name: "Boss", itemUids: ["101", "0", "", "999"], chaosUids: ["102", "0"] }], ...over,
}) as unknown as Inventory;
/** The stored lists in the order the module reads them. */
const stored = (locals: unknown = "", builds: unknown = "", teams: unknown = "", worklist: unknown = "") =>
  [locals, builds, teams, worklist].map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join("\u0000");
const read = (s: string | null, over?: object) => { const u = pieceUses(inv(over), s, []); return u && Object.fromEntries(u); };

describe("pieceUses", () => {
  it("in-game presets, Chaos slots included", () => {
    expect(read(stored())).toEqual({ 101: ["Preset #3 Boss"], 102: ["Preset #3 Boss"] });
  });

  it("local presets, saved builds, teams and the Worklist, the replaced piece aside", () => {
    expect(read(stored(
      [{ name: "Loc", itemUids: ["103", "0"] }],
      { 55: [{ name: "B1", build: { pieceUids: ["104"], chaosUids: ["105"] } }] },
      [{ name: "T", members: [{ build: { pieceUids: ["106"], chaosUids: ["107"] } }, { build: null }] }],
      [{ heroName: "Ame", changes: [{ slot: "helmet", toUid: "108", fromUid: "109" }, { kind: "gem", slot: "ooparts", toUid: "110" }, { slot: "boots", toUid: "", fromUid: "111" }] }],
    ), { presets: [] })).toEqual({
      103: ["Local preset Loc"], 104: ["Saved build B1"], 105: ["Saved build B1"], 106: ["Team T"], 107: ["Team T"],
      108: ["Worklist Ame"], 110: ["Worklist Ame"],
    });
  });

  it("a team not saved yet, kept in the session", () => {
    const drafts = [{ name: "Rift", members: [{ build: { pieceUids: ["106"], chaosUids: ["107"] } }] }];
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => (k === "gs.teams.drafts" ? JSON.stringify(drafts) : null) });
    try {
      expect(read(storedUses(), { presets: [] })).toEqual({ 106: ["Unsaved team Rift"], 107: ["Unsaved team Rift"] });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("the lineups saved in the game, once per content", () => {
    const lineup = (content: string, ...uids: string[]) =>
      ({ content, teams: [{ heroes: [null, { uid: "1", charId: 1, gear: uids.map((uid) => ({ uid })) }], chain: null }] }) as unknown as Lineup;
    const u = pieceUses(inv({ presets: [] }), stored(), [lineup("singularity", "101", "102"), lineup("singularity", "101"), lineup("worldBoss", "101", "999")]);
    expect(Object.fromEntries(u!)).toEqual({ 101: ["Dimensional Singularity lineup", "World Boss lineup"], 102: ["Dimensional Singularity lineup"] });
    const p = { id: "102", status: "free" } as UiPiece;
    const f = { ...emptyFilters(), notInPreset: true };
    expect(withUses([p, { ...p, id: "103" }], u).filter((x) => matchesFilters(x, f)).map((x) => x.id)).toEqual(["103"]);
  });

  it("an entry the app would skip still keeps its pieces", () => {
    expect(read(stored([{ broken: { old: [103] } }]), { presets: [] })).toEqual({ 103: ["Local preset"] });
  });

  it("anything unreadable: unknown, and nothing passes the filter", () => {
    const f = { ...emptyFilters(), notInPreset: true };
    const p = { id: "105", status: "free" } as UiPiece;
    for (const u of [pieceUses(inv(), null, []), pieceUses(inv(), stored("{oops"), []), pieceUses(inv({ presetsUnread: true }), stored(), []), pieceUses(inv({ presets: undefined }), stored(), []), pieceUses(inv(), stored(), null)]) {
      expect(u).toBeNull();
      expect(withUses([p], u).filter((x) => matchesFilters(x, f))).toEqual([]);
    }
    const known = withUses([p, { ...p, id: "101" }], pieceUses(inv(), stored(), []));
    expect(known.filter((x) => matchesFilters(x, f)).map((x) => x.id)).toEqual(["105"]);
  });

  it("a piece in a preset counts among the copies kept, first", () => {
    const mod = (id: string, uses: string[]) => ({ id, uses, slot: "module", name: "M", rarity: "epic", enhance: 0, status: "free", locked: false, chaos: { kind: "module", effect: "x", effectGrade: 4, lines: [] } }) as unknown as UiPiece;
    const out = withCopies([mod("1", []), mod("2", []), mod("3", ["Team T"])]);
    expect(out.map((p) => p.copy)).toEqual([2, 3, undefined]);
  });
});
