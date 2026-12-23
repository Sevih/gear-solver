// The teams sent into the Chaos Rift kept under their boss (plugin 0.9.0).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GearPiece, Inventory, RiftFight } from "@gear-solver/core";
import { filterDefaults } from "../src/lib/solver/builderFilters.js";
import { fileFights, freshFights, playedOf, type FileIo } from "../src/lib/teams/riftPlayed.js";
import { fileRiftFights, RIFT_SEEN_KEY } from "../src/hooks/useRiftPlayed.js";
import { parseTeams, serializeTeams } from "../src/lib/storage/teams.js";
import { addMember, createTeam, removeMember, retainBuild, type Team } from "../src/lib/teams/teams.js";
import { TeamLine } from "../src/screens/teams/TeamCard.js";

const filters = () => filterDefaults("classic", false);
const piece = (uid: string, slot: GearPiece["slot"], equippedBy: string) => ({ uid, slot, equippedBy, main: [], subs: [] }) as unknown as GearPiece;
const io = (...gear: GearPiece[]): FileIo => ({
  roster: new Set(["a", "b", "c", "d"]), filters,
  worn: new Map(["a", "b", "c", "d"].map((u) => [u, gear.filter((g) => g.equippedBy === u)])),
});
const IO = io(piece("w1", "weapon", "a"), piece("r1", "reactor" as GearPiece["slot"], "a"));
const at = (n: number) => `2026-12-23T11:0${n}:00.1234567Z`;
const fight = (n: number, o: Partial<RiftFight> = {}): RiftFight => ({ at: at(n), boss: "76000102", num: 0, name: "Flex", heroes: ["a", "b"], won: false, ...o });
const own = (heroes: string[], boss = "76000102"): Team => heroes.reduce((t, u) => addMember(t, u, filters())!, createTeam("Mine", "mine", 1, { mode: "chaos-rift", boss })!);

describe("fileFights", () => {
  it("a team played goes under its boss with the gear worn, « Played », then « Won »", () => {
    const [t] = fileFights([], [fight(1)], IO);
    expect(t).toMatchObject({ name: "Flex", place: { mode: "chaos-rift", boss: "76000102" }, played: { at: Date.parse(at(1)), heroes: ["a", "b"] } });
    expect(t!.members.map((m) => m.build?.pieceUids[0] ?? null)).toEqual(["w1", null]);
    expect(playedOf(t!)?.won).toBeUndefined();
    const won = fileFights([t!], [fight(1, { won: true })], IO);
    expect(won).toHaveLength(1);
    expect(playedOf(won[0]!)?.won).toBe(true);
  });

  it("once per boss and set of heroes, whatever their order", () => {
    const ts = fileFights([], [fight(1), fight(2, { heroes: ["b", "a"] }), fight(3, { boss: "76000107" }), fight(4, { heroes: ["a", "c"] })], IO);
    expect(ts.map((t) => [t.name, t.place!.boss, t.members.map((m) => m.heroUid).join("")])).toEqual([["Flex 3", "76000102", "ac"], ["Flex 2", "76000107", "ab"], ["Flex", "76000102", "ab"]]);
  });

  it("the player's own team stays as it is, a team kept then changed is theirs", () => {
    const mine = [own(["b", "a"])];
    expect(fileFights(mine, [fight(1, { won: true })], IO)).toBe(mine);
    const kept = fileFights([], [fight(1)], IO)[0]!;
    const changed = addMember(removeMember(kept, "b"), "c", filters())!;
    expect(playedOf(changed)).toBeNull();
    const ts = fileFights([changed], [fight(2)], IO);
    expect(ts).toHaveLength(2);
    expect(ts[1]).toBe(changed);
    expect(playedOf({ ...kept, place: { mode: "chaos-rift", boss: "76000107" } })).toBeNull();
  });

  it("a team kept then changed stays, even when the same fight is read again from scratch", () => {
    const [t] = fileFights([], [fight(1, { won: true })], IO);
    const theirs = [addMember(removeMember(t!, "b"), "c", filters())!];
    expect(fileFights(theirs, [fight(1), fight(1, { won: true })], IO)).toBe(theirs);
  });
  it("played again: the gear follows, a win keeps the gear that won, a build solved here stays", () => {
    const later = io(piece("w2", "weapon", "a"), piece("w3", "weapon", "b"));
    const first = fileFights([], [fight(1)], io(piece("w1", "weapon", "a"), piece("w9", "weapon", "b")));
    const weapons = (ts: readonly Team[]) => ts[0]!.members.map((m) => m.build?.pieceUids[0]);
    expect(weapons(fileFights(first, [fight(2)], later))).toEqual(["w2", "w3"]);
    const won = fileFights(first, [fight(1, { won: true })], io(piece("w1", "weapon", "a"), piece("w9", "weapon", "b")));
    const lost = fileFights(won, [fight(2)], later);
    expect(weapons(lost)).toEqual(["w1", "w9"]);
    expect(playedOf(lost[0]!)).toMatchObject({ at: Date.parse(at(2)), won: true });
    const solved = [retainBuild(first[0]!, "a", { pieceUids: ["s", "", "", "", "", "", "", ""], mode: "cp", cp: 1, at: 1 })];
    expect(weapons(fileFights(solved, [fight(2, { won: true })], later))).toEqual(["s", "w9"]);
  });

  it("heroes gone are left out, a team with none of them isn't kept", () => {
    expect(fileFights([], [fight(1, { heroes: ["a", "gone"] })], IO)[0]!.members).toHaveLength(1);
    const none: Team[] = [];
    expect(fileFights(none, [fight(1, { heroes: ["gone"] }), fight(2, { heroes: [] })], IO)).toBe(none);
  });

  it("the mark outlasts the storage, a malformed one doesn't", () => {
    const ts = fileFights([], [fight(1, { won: true })], IO);
    expect(parseTeams(serializeTeams(ts))[0]!.played).toEqual(ts[0]!.played);
    expect(parseTeams(serializeTeams([{ ...ts[0]!, played: { at: "x" } as never }]))[0]).not.toHaveProperty("played");
  });

  it("the team's line says it", () => {
    const line = (t: Team) => renderToStaticMarkup(createElement(TeamLine, {
      team: t, game: null, inventory: { gear: [], characters: [], presets: [] } as unknown as Inventory, heroes: new Map(), pieceByUid: new Map(), building: null, buildBlocked: null, onUnfold: () => {},
    }));
    expect(line(fileFights([], [fight(1)], IO)[0]!)).toContain(">Played<");
    expect(line(fileFights([], [fight(1, { won: true })], IO)[0]!)).toContain(">Won<");
    expect(line(own(["a"]))).not.toContain("Chaos Rift");
  });
});

describe("a fight is filed once", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
  });
  afterEach(() => vi.unstubAllGlobals());
  const inventory = { gear: [piece("w1", "weapon", "a")], characters: ["a", "b"].map((uid) => ({ uid })), presets: [] } as unknown as Inventory;
  function app() {
    const s = { teams: [] as Team[], said: [] as string[] };
    const read = (fights: RiftFight[], o: { enabled?: boolean; inventory?: Inventory | null } = {}) => fileRiftFights({
      fights, inventory, enabled: true, filters, notify: (m) => s.said.push(m),
      setTeams: (a) => { s.teams = typeof a === "function" ? a(s.teams) : a; }, ...o,
    });
    return { s, read };
  }

  it("a team deleted doesn't come back with the same file, won since or not", () => {
    const { s, read } = app();
    read([fight(1)]);
    expect([s.teams.length, s.said]).toEqual([1, ["Chaos Rift team kept: Flex"]]);
    s.teams = [];
    read([fight(1)]);
    expect(s.teams).toEqual([]);
    read([fight(1), fight(2, { heroes: ["a"] })]);
    expect(s.teams.map((t) => t.members.length)).toEqual([1]);
  });

  it("the win of the last fight still comes, without a second notice", () => {
    const { s, read } = app();
    read([fight(1)]);
    read([fight(1, { won: true })]);
    expect([playedOf(s.teams[0]!)?.won, s.teams.length, s.said.length]).toEqual([true, 1, 1]);
    expect(freshFights([fight(1, { won: true })], { at: at(1), won: true })).toEqual([]);
  });

  it("a team deleted between its start and its win stays deleted", () => {
    const { s, read } = app();
    read([fight(1)]);
    s.teams = [];
    read([fight(1, { won: true })]);
    expect(s.teams).toEqual([]);
  });

  it("setting off: nothing kept, nor once back on", () => {
    const { s, read } = app();
    read([fight(1)], { enabled: false });
    read([fight(1)]);
    expect(s.teams).toEqual([]);
    read([fight(1), fight(2)]);
    expect(s.teams).toHaveLength(1);
  });

  it("no capture yet: the fights wait", () => {
    const { s, read } = app();
    read([fight(1)], { inventory: null });
    expect(store.has(RIFT_SEEN_KEY)).toBe(false);
    read([fight(1)]);
    expect(s.teams).toHaveLength(1);
  });
});
