// Why « Optimize » is greyed on a folded preset line.
import { expect, it } from "vitest";
import { optimizeBlocker } from "../src/lib/presets/optimize.js";

it("runs with a hero of the roster and the game data, else says why", () => {
  const ok = { heroUid: "1", heroKnown: true, hasGame: true };
  expect(optimizeBlocker(ok)).toBeNull();
  expect(optimizeBlocker({ ...ok, heroUid: null, heroKnown: false })).toMatch(/Pick the preset's hero/);
  expect(optimizeBlocker({ ...ok, heroKnown: false })).toMatch(/no longer in your roster/);
  expect(optimizeBlocker({ ...ok, hasGame: false })).toMatch(/game data is missing/);
});
