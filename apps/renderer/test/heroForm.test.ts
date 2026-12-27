// A hero who transforms in a fight (`CharacterDef.form`): which kit the damage
// ratings read, and how the screen says it.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CharacterDef, GameData } from "@gear-solver/core";
import { heroKitOf } from "../src/lib/heroKit.js";
import { scoredContext } from "../src/lib/presets/reoptimize.js";
import type { PresetEvalContext } from "../src/lib/presets/evaluate.js";
import { againstBoss, ratedDef, sanitizeTarget, type TargetChoice, type TargetHeroDef } from "../src/lib/solver/target.js";
import { ContextPanel } from "../src/screens/builder/ContextPanel.js";
import { targetLabel } from "../src/screens/builder/TargetPanel.js";
import { ratingTitle, SOLVER_RATINGS } from "../src/screens/builder/statColumns.js";

const DS = "dimensional-singularity" as const;
const normal: TargetChoice = { mode: DS, boss: "b" }, transformed: TargetChoice = { ...normal, form: true };
const GAME = {
  bossTargets: { modes: { [DS]: { bosses: { b: { element: "CET_WATER", tiers: { SSS: { def: 1000, dmgRed: 0 } } } } } } },
  teamBosses: { modes: [{ id: DS, name: "DS", icon: "", bosses: [{ id: "b", name: "B", image: "", windows: [] }] }] },
} as unknown as GameData;
const luna = {
  name: "Luna", element: "CET_DARK", cls: "CCT_MAGE", dmgStat: "atk", giftInfusion: 200,
  kitPen: [{ id: "p", value: 300 }], kitDmg: [{ id: "d", value: 500 }], eeDmg: [{ id: "e", value: 100, levelThreshold: 1 }],
  bestSkill: { slot: "S3", factor: 3600 }, attackRange: { S3: "SINGLE" },
  form: { id: "x", kitDmg: [{ id: "f", value: 700 }], bestSkill: { slot: "S1", burst: 3, factor: 2625 }, attackRange: { B3: "ALL" } },
} as unknown as CharacterDef;
const c = { stars: 9, fusionLevel: 0 };

describe("the form's kit", () => {
  it("replaces the hero's, a field it lacks is none; the rest stays the hero's", () => {
    const def = ratedDef(luna, transformed);
    expect(def).toMatchObject({ name: "Luna", giftInfusion: 200, bestSkill: { burst: 3 }, attackRange: { B3: "ALL" } });
    expect(def.kitPen).toBeUndefined();
    expect(ratedDef(luna, normal)).toBe(luna);
    const { form: _form, ...plain } = luna;
    expect(ratedDef(plain as CharacterDef, transformed)).toBe(plain);
  });

  it("buffs, best skill and the form's name; the EE stays worn", () => {
    const at = (choice: TargetChoice | null) => heroKitOf(luna, c, { enhanceLevel: 10 }, choice);
    expect(at(transformed).launchBuffs).toMatchObject({ pen: [], dmg: [{ id: "f" }, { id: "e" }] });
    expect(at(null).launchBuffs).toMatchObject({ pen: [{ id: "p" }], dmg: [{ id: "d" }, { id: "e" }] });
    expect(at(transformed).dmgSkill).toMatchObject({ label: "S1 B3", factor: 2.625, form: "transformed" });
    expect(at(null).dmgSkill).toMatchObject({ label: "S3", factor: 3.6, form: "normal" });
  });

  it("a preset is scored in the form its target has", () => {
    const hero = { uid: "h", skillFactor: 1, profile: { element: "CET_DARK" }, form: { skillFactor: 2, profile: { element: "CET_DARK" } } };
    const ctx = { game: GAME, heroes: new Map([["h", hero]]) } as unknown as PresetEvalContext;
    expect(scoredContext(ctx, "h", {}, normal).heroes.get("h")!.skillFactor).toBe(1);
    expect(scoredContext(ctx, "h", {}, transformed).heroes.get("h")!.skillFactor).toBe(2);
  });
});

describe("the choice", () => {
  it("is kept in storage and from one boss to the next", () => {
    expect(sanitizeTarget({ ...transformed })).toEqual(transformed);
    expect(sanitizeTarget({ ...normal, form: "x" })).toEqual(normal);
    expect(againstBoss(transformed, "c", [])).toEqual({ ...transformed, boss: "c" });
  });

  it("is shown for a hero who transforms only, and the rated form is named", () => {
    const html = (hero: unknown, picked = normal) => renderToStaticMarkup(createElement(ContextPanel, { buffs: undefined, picked, hero: hero as TargetHeroDef, team: null, game: GAME, dispatch: () => {} }));
    expect(html(luna)).toContain("Form rated");
    expect(html({ ...luna, form: undefined })).not.toContain("Form rated");
    const infused = { ...luna, infusion: { value: 200, today: true }, transforms: true };
    expect(html(infused)).toContain("own team bonuses twice");
    expect(html(infused, transformed)).toContain("Quirk Infusion given today");
    expect(html(infused, transformed)).not.toContain("own team bonuses twice</span>");
    const polar = { ...luna, form: { ...luna.form!, kitDmg: [{ id: "m", value: 500, per: "missing_ally" }] } } as CharacterDef;
    const count = (picked: TargetChoice) => renderToStaticMarkup(createElement(ContextPanel, { buffs: undefined, picked, hero: polar as TargetHeroDef, kit: heroKitOf(polar, c, null, picked).launchBuffs, team: null, game: GAME, dispatch: () => {} }));
    expect(count(transformed)).toContain("per ally missing");
    expect(count(normal)).not.toContain("per ally missing");
    expect(targetLabel(GAME, transformed)).toContain("transformed");
    expect(targetLabel(GAME, normal)).not.toContain("transformed");
    const title = (key: string) => ratingTitle(SOLVER_RATINGS.find((r) => r.key === key)!, heroKitOf(luna, c, null, transformed).dmgSkill);
    expect(title("dmg")).toContain("Form rated: transformed");
    expect(title("dmgh")).not.toContain("Form rated");
  });
});
