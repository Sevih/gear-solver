// What a solve that ends while another tab is shown says.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { solveEndText } from "../src/screens/builder/useSolverSession.js";

describe("solveEndText", () => {
  it("counts the builds, says none, or why it failed", () => {
    expect(solveEndText({ builds: 120 })).toBe("Solve finished — 120 builds, in the Optimizer");
    expect(solveEndText({ builds: 1 })).toBe("Solve finished — 1 build, in the Optimizer");
    expect(solveEndText({ builds: 0 })).toBe("Solve finished — no build found");
    expect(solveEndText({ error: "worker 2: out of memory" })).toBe("Solve failed — worker 2: out of memory");
  });

  it("App says it on another tab only, and says how a Reload ended", () => {
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain('onSolveEnd={(text) => { if (tab !== "Optimizer") notify(text); }}');
    expect(app).toContain('refreshInventory("Reloaded inventory").then(notify)');
  });
});
