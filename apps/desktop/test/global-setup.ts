import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * One temp root per run, removed at the end. The tests take their folders with
 * `mkdtempSync(join(tmpdir(), …))`: `tmpdir()` reads these variables, and the
 * test workers (and the processes they spawn) inherit them, so every folder
 * lands in the root. A test has nothing to clean up itself.
 */
const TMP_VARS = ["TMPDIR", "TEMP", "TMP"] as const;

export default function setup(): () => void {
  const root = mkdtempSync(join(tmpdir(), "gs-test-run-"));
  const before = TMP_VARS.map((name) => [name, process.env[name]] as const);
  for (const name of TMP_VARS) process.env[name] = root;
  return () => {
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(root, { recursive: true, force: true });
  };
}
