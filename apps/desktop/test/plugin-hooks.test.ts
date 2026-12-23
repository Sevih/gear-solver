// The plugin's Harmony hooks take the client's parameters by position. By name,
// a class spelling its own differently (`_Req` for `_req`) can't be hooked, and
// it only shows in game. Read in the source, as plugin-privacy.test.ts.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const src = readFileSync(new URL("../../../tools/capture-steam/src/Plugin.cs", import.meta.url), "utf-8");

const hooks = [...new Set([
  ...[...src.matchAll(/new HarmonyMethod\(typeof\(\w+\), nameof\((\w+)\)\)/g)].map((m) => m[1]!),
  ...[...src.matchAll(/\bHookOnApply\(harmony,[^;]*?nameof\((\w+)\)/g)].map((m) => m[1]!),
])];

it("every hook is found in the source", () => {
  // One nameof per HookOnApply call, and every HarmonyMethod read (the one in
  // HookOnApply itself takes the name it is given).
  expect(src.match(/\bHookOnApply\(harmony,/g)!.length).toBe([...src.matchAll(/\bHookOnApply\(harmony,[^;]*?nameof\(/g)].length);
  expect(src.match(/new HarmonyMethod\(/g)!.length).toBe([...src.matchAll(/new HarmonyMethod\(typeof\(\w+\), nameof\(/g)].length + 1);
  expect(hooks).toContain("AfterRiftWaveStartApply");
  expect(hooks).toContain("AfterLog2InternalWeb");
});

it.each(hooks)("%s binds nothing by the client's parameter names", (name) => {
  const params = new RegExp(`static \\w+ ${name}\\(([^)]*)\\)`).exec(src)?.[1];
  expect(params, `${name} not found`).toBeDefined();
  const named = params!.split(",").map((p) => p.trim().split(/\s+/).pop()!).filter((p) => p && !/^__(\d+|instance|result|state)$/.test(p));
  expect(named).toEqual([]);
});
