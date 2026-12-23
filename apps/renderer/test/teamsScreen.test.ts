/**
 * Teams tab (G139, screens/teams/TeamsScreen.tsx) rendered server-side.
 * Mode › boss › teams (16/12): the hub (game modes from `team-bosses.json`,
 * custom modes, Unsorted, "+ Custom mode"), a mode's bosses with "Live now",
 * a boss's teams with "+ New team", Compact (one line per team) and
 * "Move to…". Then a team of 4 in order with one member whose build is stale
 * (a piece retained by the member before them) — its "stale" mark and reason,
 * the team full (no "+ Add hero" picker), and "+ Worklist" counting only the
 * fresh builds and saying whom it leaves out; a member stale by its Talisman
 * main stat (G143); and the "+ Add hero" picker listing the team's heroes
 * greyed out — those teams have no mode, so they sit under Unsorted.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Character, GameData, GearPiece, Inventory, TeamBossesTable } from "@gear-solver/core";
import { TeamsScreen, type TeamsView } from "../src/screens/teams/TeamsScreen.js";
import { filterDefaults } from "../src/lib/solver/builderFilters.js";
import { addMember, createTeam, retainBuild, type Team, type TeamBuild, setMemberTeamCritRate } from "../src/lib/teams/teams.js";
import { HeroPicker } from "../src/design/HeroPicker.js";

const piece = (slot: GearPiece["slot"], uid: string): GearPiece => ({
  uid, itemId: 1, slot, setId: null, armorSetId: null, rarity: "unique", star: 6, name: uid, classLimit: null,
  breakthrough: 0, reforgeCount: 0, enhanceLevel: 10, singularityLevel: 0, ascended: false, locked: false,
  equippedBy: undefined, main: [], subs: [],
} as unknown as GearPiece);
const hero = (uid: string, name: string) => ({ uid, charId: 1, fusionCharId: 0, name }) as unknown as Character;
const inventory = {
  gear: [piece("weapon", "w1"), piece("weapon", "w2"), piece("helmet", "h1"), piece("weapon", "w4")],
  characters: [hero("ak", "Akarie"), hero("ma", "Maxie"), hero("ro", "Roxie"), hero("vl", "Vlada"), hero("xx", "Other")],
  presets: [],
} as unknown as Inventory;
/** A build (engine order: weapon, helmet, …). */
const build = (weapon: string, helmet = ""): TeamBuild => ({ pieceUids: [weapon, helmet, "", "", "", "", "", ""], mode: "cp", cp: 123456, at: 1 });

/** `team-bosses.json` in small: two game modes, one with a live boss. */
const NOW = Date.parse("2026-12-16T10:00:00Z");
const BOSSES: TeamBossesTable = {
  modes: [
    { id: "world-boss", name: "World Boss", icon: "ui/guides/CM_Adventure_WorldBoss", bosses: [
      { id: "4086031", name: "Drakhan", image: "ui/guides/T_Banner_World_Boss_05", windows: [{ start: "2026-12-09T00:00:00Z", end: "2026-12-23T00:00:00Z" }] },
      { id: "4086001", name: "Dragon of Death Ragnakeus", image: "ui/guides/T_Banner_World_Boss_01", windows: [{ start: "2026-10-01T00:00:00Z", end: "2026-10-15T00:00:00Z" }] },
    ] },
    { id: "dimensional-singularity", name: "Dimensional Singularity", icon: "ui/guides/CM_Gate_Icon_Monad", bosses: [
      { id: "60000013", name: "Skuld", element: "light", image: "ui/singularity/MT_Singularity_13", windows: [] },
      { id: "60000014", name: "Skuld", element: "dark", image: "ui/singularity/MT_Singularity_14", windows: [] },
    ] },
  ],
};
const GAME = { characters: {}, equipment: {}, sets: {}, teamBosses: BOSSES } as unknown as GameData;

/** Web Storage stubs: the tab's view, and the stored custom modes (the
 *  render runs no effect, so nothing is written). */
function stubStorage(view: Partial<TeamsView>, modes: unknown[] = []) {
  const store: Record<string, string> = {
    "gs.teams.view": JSON.stringify({ mode: null, boss: null, unsorted: false, compact: false, ...view }),
    "gs.teams.modes": JSON.stringify(modes),
  };
  const stub = { getItem: (k: string) => store[k] ?? null, setItem: () => {} };
  vi.stubGlobal("localStorage", stub);
  vi.stubGlobal("sessionStorage", stub);
}
afterEach(() => vi.unstubAllGlobals());

function render(teams: Team[], game: GameData | null = null) {
  return renderToStaticMarkup(createElement(TeamsScreen, {
    inventory, game, teams, onTeamsChange: () => {}, heroPriority: {},
    defaultReforgeMode: "classic", defaultRerollPotential: false, onOptimizeMember: () => {}, onAddToWorklist: () => {}, now: NOW,
  }));
}

/** A team at World Boss › Drakhan with Akarie on `b`, its card unfolded or not. */
function renderBuilt(b: TeamBuild, compact: boolean) {
  stubStorage({ mode: "world-boss", boss: "4086031", compact });
  const t = retainBuild(addMember(createTeam("WB 1", "a", 0, { mode: "world-boss", boss: "4086031" })!, "ak", filterDefaults("classic", false))!, "ak", b);
  return render([t], GAME);
}

describe("TeamsScreen — a Chaos Rift team its boss refuses", () => {
  const game = {
    ...GAME, characters: { 1: { element: "CET_FIRE" } },
    teamBosses: { modes: [...BOSSES.modes, { id: "chaos-rift", name: "Chaos Rift", icon: null, bosses: [{ id: "K", name: "Ksai", image: null, windows: [] }] }] },
    chaosRift: { bosses: { K: { needs: [{ element: "CET_DARK", count: 2 }] } }, draws: {}, tiers: {}, entries: { daily: 1, buy: 0 }, heroUses: 2, depthsGauge: 10, effects: {} },
  } as unknown as GameData;
  const old = addMember(createTeam("Old one", "a", 0, { mode: "chaos-rift", boss: "K" })!, "ak", filterDefaults("classic", false))!;

  it("is kept and marked, « Save team » and the actions greyed out with the reason", () => {
    stubStorage({ mode: "chaos-rift", boss: "K" });
    const h = render([old], game);
    expect(h).toContain("Can&#x27;t enter this fight");
    expect(h).toContain("2 missing");
    expect(h).toMatch(/disabled="" title="2 more Dark heroes needed"[^>]*>Save team/);
    expect(h).toMatch(/disabled="" title="2 more Dark heroes needed: complete the team and save it first"[^>]*>Optimize/);
  });

  it("« Move to… » greys that boss out for a team without its heroes, and no other", () => {
    stubStorage({ mode: "world-boss", boss: "4086031" });
    const h = render([{ ...old, place: { mode: "world-boss", boss: "4086031" } }], game);
    expect(h).toMatch(/<option[^>]*disabled=""[^>]*>Chaos Rift › Ksai \(2 more Dark heroes needed\)/);
    expect(h).not.toContain("Not saved");
    expect(h).toMatch(/<option value="\d+">World Boss › Dragon of Death/);
  });

  it("a draft left on another screen is recalled there", () => {
    stubStorage({ mode: "world-boss", boss: "4086031" });
    const get = sessionStorage.getItem.bind(sessionStorage);
    vi.stubGlobal("sessionStorage", { setItem: () => {}, getItem: (k: string) => (k === "gs.teams.drafts" ? JSON.stringify([{ ...old, members: [], name: "New Ksai team" }]) : get(k)) });
    expect(render([], game)).toMatch(/Team not saved:.*New Ksai team · Ksai/);
  });
});

describe("TeamsScreen — an imported lineup the game saved in part (R-242)", () => {
  it("the member's card and the compact line say how many slots are missing; a solve's build doesn't", () => {
    const b = build("w1", "h1");
    expect(renderBuilt({ ...b, fromLineup: true }, false)).toContain("6 slots missing");
    expect(renderBuilt({ ...b, fromLineup: true }, true)).toContain("1/1 built · 1 with slots missing");
    expect(renderBuilt(b, false)).not.toContain("slots missing");
  });
});

const ARENA = { id: "arena", name: "Arena", bosses: [], createdAt: 1 };

describe("TeamsScreen — mode › boss › teams", () => {
  it("the hub: the game modes with their art and live boss, the custom ones, + Custom mode", () => {
    stubStorage({}, [ARENA]);
    const wb = createTeam("WB 1", "a", 0, { mode: "world-boss", boss: "4086031" })!;
    const html = render([wb], GAME);
    expect(html).toContain('aria-label="Breadcrumb"');
    const order = [">World Boss<", ">Dimensional Singularity<", ">Arena<", "+ Custom mode"].map((t) => html.indexOf(t));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain('src="/img/ui/guides/CM_Adventure_WorldBoss.webp"');
    expect(html).toContain(">1 team<");
    expect(html).toContain("1 of 2 bosses with a team");
    expect(html).toContain("Live now: Drakhan");
    expect(html).not.toContain(">Unsorted<");
    expect(html).not.toContain("+ New team");
  });

  it("without team-bosses.json: says the game modes come with a data update", () => {
    stubStorage({});
    const html = render([], null);
    expect(html).toContain("arrive with a game data update");
    expect(html).toContain("+ Custom mode");
  });

  it("a team without a place, or whose boss is gone, sits under Unsorted", () => {
    stubStorage({});
    const old = createTeam("Old", "a", 0)!;
    const gone = createTeam("Gone", "b", 0, { mode: "world-boss", boss: "nope" })!;
    const hub = render([old, gone], GAME);
    expect(hub).toContain(">Unsorted<");
    expect(hub).toContain(">2 teams<");
    expect(hub).toContain("Teams without a boss");
    stubStorage({ unsorted: true });
    const html = render([old, gone], GAME);
    expect(html).toContain(">Old<");
    expect(html).toContain(">Gone<");
    expect(html).not.toContain("+ New team");
  });

  it("a mode: its bosses, Live now on the current one, twins told apart by element", () => {
    stubStorage({ mode: "world-boss" });
    const html = render([createTeam("WB 1", "a", 0, { mode: "world-boss", boss: "4086031" })!], GAME);
    expect(html).toContain("World Boss");
    expect(html.match(/>Live now</g)).toHaveLength(1);
    expect(html).toContain("1 team · 1 of 2 bosses with a team");
    expect(html).toContain("No team yet");
    stubStorage({ mode: "dimensional-singularity" });
    const ds = render([], GAME);
    expect(ds).toContain("Skuld (light)");
    expect(ds).toContain("Skuld (dark)");
  });

  it("the hub cards, as the site's guide categories: the mode's colour, its icon whole in a tile", () => {
    stubStorage({});
    const html = render([], GAME);
    expect(html).toContain('style="--accent:#fbbf24"');
    expect(html).toContain('style="--accent:#f472b6"');
    expect(html).toMatch(/<span class="relative grid h-12 w-12[^"]*"><img src="\/img\/ui\/guides\/CM_Adventure_WorldBoss.webp"[^>]*class="[^"]*object-contain/);
  });

  it("a mode's boss cards take their art's shape: World Boss banners at 300 × 128", () => {
    stubStorage({ mode: "world-boss" });
    const html = render([], GAME);
    expect(html.match(/aspect-300\/128/g)).toHaveLength(2);
    expect(html).toContain('src="/img/ui/guides/T_Banner_World_Boss_05.webp"');
    stubStorage({ mode: "dimensional-singularity" });
    const ds = render([], GAME);
    expect(ds).not.toContain("aspect-300/128");
    expect(ds).toMatch(/<img src="\/img\/ui\/singularity\/MT_Singularity_13.webp"[^>]*class="[^"]*object-contain/);
    expect(ds).toContain('src="/img/ui/elem/IG_Turn_Element_Light.webp"');
  });

  it("a mode lists its bosses with a team first", () => {
    stubStorage({ mode: "world-boss" });
    const html = render([createTeam("Rag A", "a", 0, { mode: "world-boss", boss: "4086001" })!], GAME);
    expect(html.indexOf("Dragon of Death Ragnakeus")).toBeLessThan(html.indexOf(">Drakhan<"));
  });

  it("a boss: its teams only, + New team, Move to… listing every place", () => {
    stubStorage({ mode: "world-boss", boss: "4086031" }, [ARENA]);
    const here = createTeam("Drakhan A", "a", 0, { mode: "world-boss", boss: "4086031" })!;
    const there = createTeam("Rag A", "b", 0, { mode: "world-boss", boss: "4086001" })!;
    const html = render([here, there], GAME);
    expect(html).toContain(">Drakhan A<");
    expect(html).not.toContain(">Rag A<");
    expect(html).toContain("+ New team");
    expect(html).toContain('placeholder="New Drakhan team"');
    // A second unnamed team under the boss gets a number.
    expect(render([here, createTeam("New Drakhan team", "c", 0, { mode: "world-boss", boss: "4086031" })!], GAME)).toContain('placeholder="New Drakhan team 2"');
    expect(html).toContain("Move to…");
    expect(html).toContain('<optgroup label="World Boss">');
    expect(html).toContain("World Boss › Dragon of Death Ragnakeus");
    expect(html).toContain("Dimensional Singularity › Skuld (dark)");
    expect(html).toContain(">Arena</option>");
    // The team's own place is greyed out.
    expect(html).toMatch(/<option value="\d+" disabled="">World Boss › Drakhan<\/option>/);
  });

  it("Compact: one line per team — its members, built count, Build team and + Worklist", () => {
    stubStorage({ mode: "world-boss", boss: "4086031", compact: true });
    let t = createTeam("Drakhan A", "a", 0, { mode: "world-boss", boss: "4086031" })!;
    for (const uid of ["ak", "ma"]) t = addMember(t, uid, filterDefaults("classic", false))!;
    t = retainBuild(t, "ak", build("w1"));
    const html = renderToStaticMarkup(createElement(TeamsScreen, {
      inventory, game: GAME, teams: [t], onTeamsChange: () => {}, heroPriority: {}, defaultReforgeMode: "classic", defaultRerollPotential: false,
      onOptimizeMember: () => {}, onAddToWorklist: () => {}, onBuildTeam: () => {}, now: NOW,
    }));
    expect(html).toContain('title="Unfold this team"');
    expect(html).toContain("1/2 built");
    expect(html).toContain(">Build team<");
    expect(html).toContain("+ Worklist (1)");
    expect(html).not.toContain(">Optimize →<");
  });

  it("a custom mode without bosses keeps its teams in it, + Add boss offered", () => {
    stubStorage({ mode: "arena" }, [ARENA]);
    const html = render([createTeam("Arena A", "a", 0, { mode: "arena" })!], GAME);
    expect(html).toContain("Teams in Arena");
    expect(html).toContain(">Arena A<");
    expect(html).toContain("+ Add boss");
    expect(html).toContain("Delete mode");
    expect(html).toContain("+ New team");
  });
});

describe("TeamsScreen", () => {
  // The teams below have no mode: the tab is opened on Unsorted.
  const unsorted = () => stubStorage({ unsorted: true });

  it("no capture: the capture hint, no team list", () => {
    stubStorage({});
    const html = renderToStaticMarkup(createElement(TeamsScreen, {
      inventory: null, game: null, teams: [], onTeamsChange: () => {}, heroPriority: {},
      defaultReforgeMode: "classic", defaultRerollPotential: false, onOptimizeMember: () => {},
    }));
    expect(html).toContain("No capture yet");
    expect(html).not.toContain("+ New team");
  });

  it("a team of 4, in order, one stale member: its mark and reason, + Worklist on the fresh builds only", () => {
    unsorted();
    let t = createTeam("GR PCU Ep1", "t1", 0)!;
    for (const uid of ["ak", "ma", "ro", "vl"]) t = addMember(t, uid, filterDefaults("classic", false))!;
    t = retainBuild(t, "ak", build("w1", "h1"));
    // Maxie's build shares h1 with Akarie, member 1: stale.
    t = retainBuild(t, "ma", build("w2", "h1"));
    t = retainBuild(t, "ro", build("w4"));
    t = setMemberTeamCritRate(t, "ro", 41);
    const html = render([t]);
    expect(html).toContain("GR PCU Ep1");
    // Each member: its typed crit chance (demand 7), empty when none.
    expect(html.match(/aria-label="Crit chance from the team, in %"/g)).toHaveLength(4);
    // Each member: how Build team picks their build (demand 6), the class default first.
    expect(html.match(/aria-label="How Build team picks this member&#x27;s build"/g)).toHaveLength(4);
    expect(html).toMatch(/<option value="" class="bg-zinc-900" selected="">[A-Za-z ×]+ \(class\)<\/option>/);
    expect(html).toMatch(/value="41"[^>]*aria-label="Crit chance from the team, in %"|aria-label="Crit chance from the team, in %"[^>]*value="41"/);
    expect(html).toContain("4/4");
    const order = ["Akarie", "Maxie", "Roxie", "Vlada"].map((n) => html.indexOf(`>${n}<`));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html.match(/>Stale</g)).toHaveLength(1);
    expect(html).toContain("1 piece taken by Akarie (member 1)");
    expect(html).toContain("No build yet");
    expect(html).toContain("123,456 CP");
    expect(html).toContain("Team full (4 heroes)");
    expect(html).not.toContain('role="combobox"');
    expect(html).toContain("+ Worklist (2)");
    expect(html).toContain("Leaves out 1 stale (Maxie) · 1 without a build (Vlada)");
    expect(html.match(/>Optimize →</g)).toHaveLength(4);
    expect(html.match(/>Remove</g)).toHaveLength(4);
    expect(html).toContain(">Delete team<");
  });

  it("a member stale by its Talisman main stat (G143): the reason, the Talisman ringed, left out of + Worklist", () => {
    unsorted();
    const talisman = (uid: string, stat: string): GearPiece => ({
      ...piece("ooparts", uid), main: [{ stat, value: 12, percent: true, fromBuff: true, source: "option" }],
    } as unknown as GearPiece);
    const inv = { ...inventory, gear: [...inventory.gear, talisman("tA1", "atkPct"), talisman("tA2", "atkPct")] } as unknown as Inventory;
    // Engine order: weapon, helmet, armor, gloves, boots, accessory, Talisman, EE.
    const withTalisman = (weapon: string, t: string): TeamBuild => ({ ...build(weapon), pieceUids: [weapon, "", "", "", "", "", t, ""] });
    let t = createTeam("WB", "t3", 0)!;
    for (const uid of ["ak", "ma"]) t = addMember(t, uid, filterDefaults("classic", false))!;
    t = retainBuild(t, "ak", withTalisman("w1", "tA1"));
    t = retainBuild(t, "ma", withTalisman("w2", "tA2"));
    const html = renderToStaticMarkup(createElement(TeamsScreen, {
      inventory: inv, game: null, teams: [t], onTeamsChange: () => {}, heroPriority: {},
      defaultReforgeMode: "classic", defaultRerollPotential: false, onOptimizeMember: () => {}, onAddToWorklist: () => {},
    }));
    expect(html.match(/>Stale</g)).toHaveLength(1);
    expect(html).toContain("same talisman main stat as Akarie (member 1)");
    expect(html.match(/title="Same main stat as Akarie&#x27;s Talisman/g)).toHaveLength(1);
    expect(html).toContain("+ Worklist (1)");
    expect(html).toContain("Leaves out 1 stale (Maxie)");
  });

  it("a team with room: the + Add hero picker", () => {
    unsorted();
    const t = addMember(createTeam("Solo", "t2", 0)!, "ak", filterDefaults("classic", false))!;
    const html = render([t]);
    expect(html).toContain("1/4");
    expect(html).toContain('role="combobox"');
    expect(html).toContain("+ Worklist<");
  });

  it("+ Add hero lists the team's heroes greyed out, not pickable", () => {
    const html = renderToStaticMarkup(createElement(HeroPicker, {
      mode: "single", heroes: inventory.characters, game: null, value: null, onChange: () => {},
      disabledUids: new Set(["ak"]), disabledTitle: "Already in this team", defaultOpen: true,
    }));
    const rows = html.split("<li").slice(1);
    expect(rows).toHaveLength(5);
    expect(rows[0]).toContain('aria-disabled="true"');
    expect(rows[0]).toContain('title="Already in this team"');
    expect(rows[0]).toMatch(/<button[^>]*disabled=""/);
    expect(rows[1]).not.toContain("aria-disabled");
  });
});
