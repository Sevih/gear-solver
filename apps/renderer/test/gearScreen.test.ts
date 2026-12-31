// Gear tab (U13): Home dissolved into Gear › Overview, beside Pieces and
// Scrap. Rendered server-side with `gs.gear.view` stubbed: without a capture
// the first-capture steps (Heroes too), with one the sub-tab bar and the
// view — Overview without the cards that moved to the header and Settings,
// Pieces with its All / Gear / Special Gear sub-tabs, Scrap on the "Scrap
// candidates" filters while its session key is empty, one rule per Scrap
// default set.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GearPiece, GearSlot, Inventory } from "@gear-solver/core";
import { GearScreen } from "../src/screens/gear/GearScreen.js";
import { SCRAP_5, SCRAP_6, SCRAP_MODULE_COPIES, SCRAP_NON_LEGENDARY, SCRAP_REACTOR_BETTER, SCRAP_REACTOR_USELESS, SCRAP_TALISMAN_5, SCRAP_TALISMAN_COPIES } from "../src/lib/storage/inventoryFilterPresets.js";
import { defaultRules, ruleLabel } from "../src/lib/inventory/scrapRules.js";
import { emptyFilters } from "../src/screens/inventory/filters.js";
import { BuildsScreen } from "../src/screens/BuildsScreen.js";

const noop = () => {};

/** A getItem-only Web Storage over `store` (the render runs no effect, so
 *  nothing is written). */
function stubStorage(store: Record<string, string>) {
  const stub = { getItem: (k: string) => (k in store ? store[k] : null), setItem: noop };
  vi.stubGlobal("localStorage", stub);
  vi.stubGlobal("sessionStorage", stub);
}
afterEach(() => vi.unstubAllGlobals());

const piece = (uid: string, slot: GearSlot, ticks: number[]): GearPiece => ({
  uid, itemId: 1, slot, setId: null, armorSetId: null, rarity: "unique", star: 6, name: "", classLimit: null,
  breakthrough: 0, reforgeCount: 0, enhanceLevel: 10, singularityLevel: 0, ascended: false, locked: false,
  equippedBy: null, main: [],
  subs: ticks.map((t) => ({ stat: "atkPct", value: 4 * t, percent: true, ticks: t, reforgeTicks: 0 })),
});
const inventory = { gear: [piece("1", "helmet", [4, 4, 3, 3]), piece("2", "ooparts", [])], characters: [] } as unknown as Inventory;

function render(inv: Inventory | null, view?: string, local: Record<string, string> = {}) {
  stubStorage({ ...(view ? { "gs.gear.view": JSON.stringify(view) } : {}), ...local });
  return renderToStaticMarkup(createElement(GearScreen, {
    inventory: inv, game: null, lineups: [], capStatus: null, steam: null, onOpenSetup: noop,
  }));
}

/** The labels of the Gear sub-tab bar, in order. */
function viewBar(html: string): string[] {
  const bar = html.slice(0, html.indexOf("</div>", html.indexOf("border-b")));
  return [...bar.matchAll(/<button[^>]*>([A-Za-z]+)/g)].map((m) => m[1]!);
}

describe("GearScreen", () => {
  it("shows the first-capture steps without an inventory, whatever the view", () => {
    for (const view of [undefined, "overview", "pieces", "scrap"]) {
      const html = render(null, view);
      expect(html).toContain("No account captured yet");
      expect(html).toContain("Heroes and Gear fill in on their own");
      expect(html).not.toContain("No capture yet");
    }
  });

  it("opens on Overview: the bar, the quality distribution, none of the cards that moved", () => {
    for (const html of [render(inventory), render(inventory, "overview")]) {
      expect(viewBar(html)).toEqual(["Overview", "Pieces", "Scrap"]);
      expect(html).toContain("Gear quality distribution");
      expect(html).toContain("Roster");
      expect(html).toContain("Gear breakdown");
      expect(html).toMatch(/2<\/span> pieces/);
      for (const gone of ["Account snapshot", "Library", "System health", "Sync game data", "Open Optimizer"]) expect(html).not.toContain(gone);
    }
  });

  it("Pieces: the All / Gear / Special Gear sub-tabs", () => {
    const html = render(inventory, "pieces");
    expect(viewBar(html)).toEqual(["Overview", "Pieces", "Scrap"]);
    for (const label of [">All<", ">Gear<", ">Special Gear<"]) expect(html).toContain(label);
    expect(html).not.toContain("Gear quality distribution");
    expect(html).not.toContain(SCRAP_5.name);
  });

  it("Scrap: the link naming the built-ins, and why no card when the tables lack scrap prices", () => {
    const html = render(inventory, "scrap");
    expect(html).toContain(`>${SCRAP_5.name} + ${SCRAP_6.name} + ${SCRAP_NON_LEGENDARY.name} + ${SCRAP_TALISMAN_5.name} + ${SCRAP_TALISMAN_COPIES.name} + ${SCRAP_REACTOR_USELESS.name} + ${SCRAP_REACTOR_BETTER.name} + ${SCRAP_MODULE_COPIES.name}</button>`);
    expect(html).toContain("The loaded game data has no scrap prices");
    for (const label of [">All<", ">Gear<", ">Special Gear<"]) expect(html).toContain(label);
  });
});

describe("Scrap: the lineups never read (R-512)", () => {
  const files = { lineups_singularity: 1, lineups_pursuit: 1, lineups_world_boss: null, lineups_guild_raid: null, lineups_world_boss_ranking: null, lineups_world_boss_ranked: null };
  const html = (view: string, present: boolean, lineups: typeof files | undefined = files, local: Record<string, string> = {}) => {
    stubStorage({ "gs.gear.view": JSON.stringify(view), ...local });
    return renderToStaticMarkup(createElement(GearScreen, {
      inventory: { ...inventory, presets: [] }, game: null, lineups: [], capStatus: { lineups } as never, steam: { plugin: { present } } as never, onOpenSetup: noop,
    }));
  };
  const line = "Lineups not read yet: World Boss, Guild Raid.";

  it("names their modes on Scrap, with the plugin only", () => {
    expect(html("scrap", true)).toContain(line);
    expect(html("scrap", true)).toContain("only have one while they are running");
    expect(html("scrap", true, { ...files, lineups_pursuit: null, lineups_world_boss: 1, lineups_guild_raid: 1 } as never)).not.toContain("while they are running");
    expect(html("scrap", false)).not.toContain("Lineups not read yet");
    expect(html("pieces", true)).not.toContain("Lineups not read yet");
    expect(html("scrap", true, { ...files, lineups_world_boss: 1, lineups_guild_raid: 1 } as never)).not.toContain("Lineups not read yet");
  });

  it("says nothing before the capture status is known", () => {
    stubStorage({ "gs.gear.view": JSON.stringify("scrap") });
    expect(renderToStaticMarkup(createElement(GearScreen, {
      inventory: { ...inventory, presets: [] }, game: null, lineups: null, capStatus: null, steam: { plugin: { present: true } } as never, onOpenSetup: noop,
    }))).not.toContain("Lineups not read yet");
  });
});

describe("Scrap filters", () => {
  it("default to the three built-ins, one rule each", () => {
    expect(defaultRules("gear")).toEqual([SCRAP_5.filters(), SCRAP_6.filters(), SCRAP_NON_LEGENDARY.filters()]);
  });

  // One getItem-only store stands in for both Web Storages here.
  const junk = { id: "u1", name: "Junk sets", filters: JSON.stringify({ stars: [4] }), createdAt: 0 };
  const onGear = { "gs.inv.tab": JSON.stringify("gear") };
  const chosen = { ...onGear, "gs.inv.filterPresets": JSON.stringify([junk]), "gs.gear.scrap.default": JSON.stringify("u1") };

  it("follow the filter set chosen with Use for Scrap, and its link carries the set's name", () => {
    stubStorage(chosen);
    expect(defaultRules("gear").map((r) => r.stars)).toEqual([new Set([4])]);
    const html = render(inventory, "scrap", chosen);
    expect(html).toContain(">Junk sets</button>");
    expect(html).toContain('title="Back to the filters Gear › Scrap opens on"');
    expect(html).not.toContain(SCRAP_5.name);
  });

  it("the built-ins' link title adds their descriptions", () => {
    expect(render(inventory, "scrap", onGear)).toContain(`title="Back to the filters Gear › Scrap opens on — ${SCRAP_5.title} — ${SCRAP_6.title} — ${SCRAP_NON_LEGENDARY.title}"`);
  });

  it("two default sets → two rules, the link names both", () => {
    const two = { ...chosen, "gs.gear.scrap.default": JSON.stringify([SCRAP_6.id, "u1"]) };
    stubStorage(two);
    expect(defaultRules("gear")).toEqual([SCRAP_6.filters(), { ...emptyFilters(), stars: new Set([4]) }]);
    const html = render(inventory, "scrap", two);
    expect(html).toContain(`>${SCRAP_6.name} + Junk sets</button>`);
    expect(html).toContain(`>1 · ${ruleLabel(SCRAP_6.filters())}<span`);
    expect(html).toContain(">2 · 4★<span");
    expect(html).toContain('title="Remove this rule"');
    expect(html).toContain("Pieces matching any rule");
  });

  it("All: both lists, each chip and + button naming its category", () => {
    const html = render(inventory, "scrap");
    expect(html).toContain(`>Gear 1 · ${ruleLabel(SCRAP_5.filters())}<span`);
    expect(html).toContain(`>Special 1 · ${ruleLabel(SCRAP_TALISMAN_5.filters())}<span`);
    expect(html).toContain(`>Special 3 · ${ruleLabel(SCRAP_REACTOR_USELESS.filters())}<span`);
    expect(html).toContain(">+ Gear rule</button>");
    expect(html).toContain(">+ Special rule</button>");
  });

  it("Special Gear: its own rules, none of Gear's, no EE chip", () => {
    const html = render(inventory, "scrap", { "gs.inv.tab": JSON.stringify("special") });
    expect(html).toContain(`>1 · ${ruleLabel(SCRAP_TALISMAN_5.filters())}<span`);
    expect(html).not.toContain("3/3/3/X");
    expect(html).toContain("Talisman</button>");
    expect(html).not.toContain("Exclusive</button>");
    expect(render(inventory, "pieces", { "gs.inv.tab": JSON.stringify("special") })).toContain("Exclusive</button>");
  });

  it("an empty list says so and offers nothing", () => {
    const html = render(inventory, "scrap", { ...onGear, "gs.gear.scrap.filters": "[]" });
    expect(html).toContain("rule: no piece is offered");
    expect(html).toMatch(/>0<\/span> pieces|>0 pieces/);
  });

  it("the default: three rules, in order, and the union note", () => {
    const html = render(inventory, "scrap", onGear);
    expect(html).toContain(`>1 · ${ruleLabel(SCRAP_5.filters())}<span`);
    expect(html).toContain(`>2 · ${ruleLabel(SCRAP_6.filters())}<span`);
    expect(html).toContain(`>3 · ${ruleLabel(SCRAP_NON_LEGENDARY.filters())}<span`);
    expect(html).toContain("Pieces matching any rule");
  });

  it("one rule: its chip, removable, and + Rule, no union note", () => {
    stubStorage(chosen);
    const html = render(inventory, "scrap", chosen);
    expect(html).toContain(">1 · 4★<span");
    expect(html).toContain('title="Add a rule for Gear: the grid shows the pieces matching any rule"');
    expect(html).toContain('title="Remove this rule"');
    expect(html).not.toContain("Pieces matching any rule");
    expect(render(inventory, "pieces")).not.toContain("+ Rule");
  });
});

describe("Heroes without a capture", () => {
  it("shows the first-capture steps", () => {
    stubStorage({});
    const html = renderToStaticMarkup(createElement(BuildsScreen, {
      inventory: null, game: null, userGeasLevels: null, userCodexLevel: null,
      heroPriority: {}, debug: false, onOptimize: noop, onOpenPreset: noop,
      worklistClaims: {}, onAfterEquip: noop, applyBlockedReason: null, steam: null, onOpenSetup: noop,
    }));
    expect(html).toContain("No account captured yet");
    expect(html).toContain("Step by step in Settings › Setup");
  });
});
