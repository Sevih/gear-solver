/** The release's git checks, on real repositories: an origin, this PC's clone,
 *  and another clone standing for data-sync.yml. */
import { execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { behindOrigin, rescueCommands, unpushedWorkflowCommits } from "../../../scripts/release-git.mjs";

const RELEASED = ["apps/desktop/package.json", "apps/desktop/src/game-client.json", "data/derived/a.json", "docs/release-notes.md", "docs/changelog.md"];

function repos() {
  const root = mkdtempSync(join(tmpdir(), "gs-release-"));
  const sh = (cwd: string, cmd: string) => execSync(cmd, { cwd, stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
  const clone = (name: string) => {
    sh(root, `git clone -q origin.git ${name}`);
    const dir = join(root, name);
    for (const kv of ["user.name test", "user.email test@example.invalid", "commit.gpgsign false", "core.autocrlf false"]) sh(dir, `git config ${kv}`);
    return dir;
  };
  sh(root, "git init -q --bare -b main origin.git");
  const pc = clone("pc");
  sh(pc, "git checkout -q -B main");
  for (const f of RELEASED) {
    mkdirSync(join(pc, f, ".."), { recursive: true });
    writeFileSync(join(pc, f), "1\n");
  }
  sh(pc, "git add . && git commit -q -m first && git push -q origin main");
  const bot = clone("bot");
  const dataSync = () => {
    writeFileSync(join(bot, "items.json"), "new\n");
    sh(bot, "git add . && git commit -q -m data-sync && git push -q origin main");
  };
  return { pc, sh, dataSync };
}

it("counts what origin has and this branch lacks", () => {
  const { pc, sh, dataSync } = repos();
  expect(behindOrigin(pc, "main")).toBe(0);
  sh(pc, "git commit -q --allow-empty -m local");
  expect(behindOrigin(pc, "main")).toBe(0);
  dataSync();
  expect(behindOrigin(pc, "main")).toBe(1);
  expect(behindOrigin(pc, "not-pushed-yet")).toBe(0);
  sh(pc, "git remote set-url origin ./nowhere");
  expect(() => behindOrigin(pc, "main")).toThrow();
});

it.each([false, true])("the rescue commands push the release over a data-sync (committed before the failure: %s)", (committed) => {
  const { pc, sh, dataSync } = repos();
  for (const f of RELEASED) writeFileSync(join(pc, f), "2\n");
  if (committed) sh(pc, 'git add . && git commit -q -m "chore: release v9.9.9" && git tag v9.9.9');
  dataSync();
  const cmds = rescueCommands({ tag: "v9.9.9", branch: "main", committed });
  expect(cmds.at(-1)).toMatch(/^gh release edit v9\.9\.9 /);
  for (const cmd of cmds.slice(0, -1)) sh(pc, cmd);
  expect(sh(pc, "git ls-remote origin refs/heads/main").split("\t")[0]).toBe(sh(pc, "git rev-parse HEAD"));
  expect(sh(pc, "git rev-parse v9.9.9")).toBe(sh(pc, "git rev-parse HEAD"));
  expect(sh(pc, "git log --format=%s")).toBe("chore: release v9.9.9\ndata-sync\nfirst");
});

it("names the unpushed commits that change a workflow", () => {
  const { pc, sh } = repos();
  sh(pc, "git commit -q --allow-empty -m other");
  expect(unpushedWorkflowCommits(pc)).toEqual([]);
  mkdirSync(join(pc, ".github/workflows"), { recursive: true });
  writeFileSync(join(pc, ".github/workflows/ci.yml"), "on: push\n");
  sh(pc, "git add . && git commit -q -m ci");
  expect(unpushedWorkflowCommits(pc)).toEqual([sh(pc, "git log -1 --format=%h")]);
  sh(pc, "git checkout -q -b never-pushed");
  expect(unpushedWorkflowCommits(pc)).toHaveLength(1);
  sh(pc, "git push -q origin HEAD:main");
  expect(unpushedWorkflowCommits(pc)).toEqual([]);
});

it("reads origin without the terminal's GitHub token (R-342)", () => {
  const { pc, sh } = repos();
  // What the fetch starts, writing down the environment it was given.
  writeFileSync(join(pc, "../upload-pack.sh"), 'env > ../seen-env\nexec git-upload-pack "$@"\n');
  sh(pc, `git config remote.origin.uploadpack "sh '${join(pc, "../upload-pack.sh").replace(/\\/g, "/")}'"`);
  vi.stubEnv("GH_TOKEN", "terminal-token");
  try { expect(behindOrigin(pc, "main")).toBe(0); } finally { vi.unstubAllEnvs(); }
  const seen = readFileSync(join(pc, "../seen-env"), "utf-8");
  expect(seen).toContain("PATH=");
  expect(seen).not.toContain("terminal-token");
});
