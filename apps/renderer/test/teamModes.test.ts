/**
 * Teams by game mode (`lib/teams/teamModes.ts`, 16/12): the modes (game ones
 * from `team-bosses.json`, then the custom ones), "Live now", where a team
 * resolves (Unsorted when it doesn't), "Move to…" targets, the custom mode
 * and boss edits; the stored place and custom modes read tolerantly.
 */
import { describe, expect, it } from "vitest";
import type { TeamBossesTable } from "@gear-solver/core";
import {
  addCustomBoss, addCustomMode, artShape, bossCardShape, bossLabel, liveWindow, modesOf, moveTargets, removeCustomBoss, removeCustomMode,
  resolvePlace, samePlace, type CustomMode,
} from "../src/lib/teams/teamModes.js";
import { createTeam, freeTeamName, moveTeam } from "../src/lib/teams/teams.js";
import { isReadableTeamMode, parseTeamModes } from "../src/lib/storage/teamModes.js";
import { isReadableTeam } from "../src/lib/storage/teams.js";

const TABLE: TeamBossesTable = {
  modes: [
    { id: "world-boss", name: "World Boss", icon: "ui/guides/CM_Adventure_WorldBoss", bosses: [
      { id: "4086031", name: "Drakhan", image: "ui/guides/T_Banner_World_Boss_05", windows: [{ start: "2026-12-09T00:00:00Z", end: "2026-12-23T00:00:00Z" }] },
    ] },
    { id: "dimensional-singularity", name: "Dimensional Singularity", icon: "ui/guides/CM_Gate_Icon_Monad", bosses: [
      { id: "60000013", name: "Skuld", element: "light", image: "a", windows: [] },
      { id: "60000014", name: "Skuld", element: "dark", image: "b", windows: [] },
      { id: "60000008", name: "Shichifuja's Shadow", element: "dark", image: "c", windows: [] },
    ] },
  ],
};
const ARENA: CustomMode = { id: "arena", name: "Arena", bosses: [], createdAt: 2 };
const TOWER: CustomMode = { id: "tower", name: "Tower", bosses: [{ id: "f50", name: "Floor 50" }], createdAt: 1 };

describe("modesOf / liveWindow / bossLabel", () => {
  const modes = modesOf(TABLE, [ARENA, TOWER]);

  it("the game modes in the table's order, then the custom ones oldest first", () => {
    expect(modes.map((m) => [m.id, m.custom])).toEqual([["world-boss", false], ["dimensional-singularity", false], ["tower", true], ["arena", true]]);
    expect(modes[0]!.icon).toBe("ui/guides/CM_Adventure_WorldBoss");
    expect(modes[2]!.icon).toBeNull();
    expect(modesOf(undefined, []).length).toBe(0);
  });

  it("Live now: start ≤ now < end", () => {
    const drakhan = modes[0]!.bosses[0]!;
    expect(liveWindow(drakhan, Date.parse("2026-12-16T00:00:00Z"))).not.toBeNull();
    expect(liveWindow(drakhan, Date.parse("2026-12-09T00:00:00Z"))).not.toBeNull();
    expect(liveWindow(drakhan, Date.parse("2026-12-23T00:00:00Z"))).toBeNull();
    expect(liveWindow(modes[1]!.bosses[0]!, Date.now())).toBeNull();
  });

  it("a boss sharing its name with another of the mode gets its element", () => {
    const ds = modes[1]!;
    expect(ds.bosses.map((b) => bossLabel(b, ds))).toEqual(["Skuld (light)", "Skuld (dark)", "Shichifuja's Shadow"]);
  });
});

describe("artShape / bossCardShape (the site's hubs, 21/12)", () => {
  it("banners, Chaos Rift portraits, everything else an icon", () => {
    expect(artShape("ui/guides/T_Banner_World_Boss_05")).toBe("banner");
    expect(artShape("ui/guides/T_GuildRaid_003")).toBe("banner");
    expect(artShape("ui/chaos-rift/boss/T_Chaos_Lift_4024001")).toBe("portrait");
    expect(artShape("ui/singularity/MT_Singularity_4014005")).toBe("icon");
    expect(artShape("ui/guides/CM_Adventure_WorldBoss")).toBe("icon");
    expect(artShape(null)).toBe("icon");
  });
  it("a mode's cards: the shape its bosses share, else icons", () => {
    const b = (image: string | null) => ({ id: "x", name: "x", element: null, image, windows: [] });
    expect(bossCardShape({ bosses: [b("ui/guides/T_GuildRaid_001"), b("ui/guides/T_GuildRaid_002")] })).toBe("banner");
    expect(bossCardShape({ bosses: [b("ui/chaos-rift/boss/T_Chaos_Lift_1"), b("ui/guides/T_GuildRaid_002")] })).toBe("icon");
    // A boss without art (a new one, its image not yet out) keeps the mode's shape (R-287).
    expect(bossCardShape({ bosses: [b("ui/guides/T_Banner_World_Boss_01"), b(null), b("ui/guides/T_Banner_World_Boss_02")] })).toBe("banner");
    expect(bossCardShape({ bosses: [b("ui/chaos-rift/boss/T_Chaos_Lift_1"), b(null)] })).toBe("portrait");
    expect(bossCardShape({ bosses: [b(null), b(null)] })).toBe("icon");
    expect(bossCardShape({ bosses: [] })).toBe("icon");
  });
});

describe("resolvePlace / samePlace / moveTargets", () => {
  const modes = modesOf(TABLE, [ARENA, TOWER]);

  it("a boss of a game mode, a custom mode itself, a custom boss resolve; the rest is Unsorted", () => {
    expect(resolvePlace({ mode: "world-boss", boss: "4086031" }, modes)?.boss?.name).toBe("Drakhan");
    expect(resolvePlace({ mode: "arena" }, modes)).toMatchObject({ mode: { id: "arena" }, boss: null });
    expect(resolvePlace({ mode: "tower", boss: "f50" }, modes)?.boss?.name).toBe("Floor 50");
    expect(resolvePlace(undefined, modes)).toBeNull();
    expect(resolvePlace({ mode: "world-boss" }, modes)).toBeNull(); // a game mode holds teams under bosses only
    expect(resolvePlace({ mode: "world-boss", boss: "gone" }, modes)).toBeNull();
    expect(resolvePlace({ mode: "deleted" }, modes)).toBeNull();
  });

  it("samePlace compares mode and boss", () => {
    expect(samePlace({ mode: "arena" }, { mode: "arena" })).toBe(true);
    expect(samePlace({ mode: "tower" }, { mode: "tower", boss: "f50" })).toBe(false);
    expect(samePlace(undefined, undefined)).toBe(true);
    expect(samePlace(undefined, { mode: "arena" })).toBe(false);
  });

  it("Move to…: every boss, and each custom mode itself, grouped by mode", () => {
    expect(moveTargets(modes).map((t) => t.label)).toEqual([
      "World Boss › Drakhan",
      "Dimensional Singularity › Skuld (light)", "Dimensional Singularity › Skuld (dark)", "Dimensional Singularity › Shichifuja's Shadow",
      "Tower", "Tower › Floor 50",
      "Arena",
    ]);
  });

  it("createTeam places the team, moveTeam moves it", () => {
    const t = createTeam("A", "t", 0, { mode: "arena" })!;
    expect(t.place).toEqual({ mode: "arena" });
    expect(moveTeam(t, { mode: "world-boss", boss: "4086031" }).place).toEqual({ mode: "world-boss", boss: "4086031" });
    expect("place" in createTeam("B", "u", 0)!).toBe(false);
  });
});

describe("freeTeamName (R-139)", () => {
  it("the proposed name, numbered when a team holds it; null past 40 characters", () => {
    const t = (name: string) => createTeam(name, name, 0)!;
    expect(freeTeamName("New Drakhan team", [])).toBe("New Drakhan team");
    expect(freeTeamName("New Drakhan team", [t("New Drakhan team")])).toBe("New Drakhan team 2");
    expect(freeTeamName("New Drakhan team", [t("New Drakhan team"), t("New Drakhan team 2")])).toBe("New Drakhan team 3");
    expect(freeTeamName("x".repeat(39), [t("x".repeat(39))])).toBeNull();
  });
});

describe("custom modes and bosses", () => {
  const taken = modesOf(TABLE, [ARENA]);

  it("a mode: trimmed, 1–40 characters, a name no mode has (case ignored)", () => {
    expect(addCustomMode([ARENA], "  Guild War ", taken, "gw", 5)?.at(-1)).toEqual({ id: "gw", name: "Guild War", bosses: [], createdAt: 5 });
    expect(addCustomMode([ARENA], "arena", taken, "x", 5)).toBeNull();
    expect(addCustomMode([ARENA], "world boss", taken, "x", 5)).toBeNull();
    expect(addCustomMode([ARENA], "   ", taken, "x", 5)).toBeNull();
    expect(addCustomMode([ARENA], "x".repeat(41), taken, "x", 5)).toBeNull();
  });

  it("a boss in a custom mode, once per name; removing a mode or a boss", () => {
    const withBoss = addCustomBoss([ARENA, TOWER], "arena", "Top 100", "b1")!;
    expect(withBoss[0]!.bosses).toEqual([{ id: "b1", name: "Top 100" }]);
    expect(addCustomBoss(withBoss, "arena", "top 100", "b2")).toBeNull();
    expect(addCustomBoss(withBoss, "nope", "X", "b3")).toBeNull();
    expect(removeCustomBoss(withBoss, "arena", "b1")[0]!.bosses).toEqual([]);
    expect(removeCustomMode(withBoss, "arena").map((m) => m.id)).toEqual(["tower"]);
  });
});

describe("storage", () => {
  it("custom modes read tolerantly: a malformed mode skipped, a malformed boss dropped, ids once", () => {
    const raw = JSON.stringify([
      { id: "a", name: "Arena", bosses: [{ id: "b", name: "Top" }, { id: "b", name: "Dup" }, { name: "no id" }], createdAt: 1 },
      { id: "a", name: "Again", bosses: [], createdAt: 2 },
      { id: "c", name: "", bosses: [], createdAt: 3 },
      "junk",
    ]);
    expect(parseTeamModes(raw)).toEqual([{ id: "a", name: "Arena", bosses: [{ id: "b", name: "Top" }], createdAt: 1 }]);
    expect(parseTeamModes("{")).toEqual([]);
    expect(isReadableTeamMode({ id: "x", name: "X", createdAt: 0 })).toBe(true);
    expect(isReadableTeamMode({ id: "x", name: "X" })).toBe(false);
  });

  it("a team's place: kept when well-formed, dropped (Unsorted) when not, the team still loads", () => {
    const team = { id: "t", name: "T", members: [], createdAt: 0 };
    expect(isReadableTeam({ ...team, place: { mode: "arena" } })).toBe(true);
    expect(isReadableTeam({ ...team, place: { mode: 3 } })).toBe(true);
  });
});
