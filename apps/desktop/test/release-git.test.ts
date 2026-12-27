/** The release's git checks, on real repositories: an origin, this PC's clone,
 *  and another clone standing for data-sync.yml. */
import { execSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, it, vi } from "vitest";
import { behindOrigin, lockfileWithVersion, RELEASE_FILES, rescueCommands, unpushedWorkflowCommits } from "../../../scripts/release-git.mjs";

// Real git commands, up to a dozen a test: a second when the PC is free, several
// times that when it is busy (R-366). This file only.
vi.setConfig({ testTimeout: 20_000 });

const RELEASED = ["apps/desktop/package.json", "package-lock.json", "apps/desktop/src/game-client.json", "data/derived/a.json", "docs/release-notes.md", "docs/changelog.md"];

const sh = (cwd: string, cmd: string) => execSync(cmd, { cwd, stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
const tempRoot = () => mkdtempSync(join(tmpdir(), "gs-release-"));

/** The three repositories every test starts from, made once: a git command
 *  takes about 50 ms on Windows, and making them takes more than ten. */
let made = "";
beforeAll(() => {
  made = tempRoot();
  const clone = (name: string) => {
    sh(made, `git clone -q -c core.autocrlf=false origin.git ${name}`);
    const dir = join(made, name);
    // Relative, so that a copy talks to the origin copied with it.
    for (const kv of ["user.name test", "user.email test@example.invalid", "commit.gpgsign false", "remote.origin.url ../origin.git"]) sh(dir, `git config ${kv}`);
    return dir;
  };
  sh(made, "git init -q --bare -b main origin.git");
  const pc = clone("pc");
  sh(pc, "git checkout -q -B main");
  for (const f of RELEASED) {
    mkdirSync(join(pc, f, ".."), { recursive: true });
    writeFileSync(join(pc, f), "1\n");
  }
  sh(pc, "git add . && git commit -q -m first && git push -q origin main");
  clone("bot");
}, 60_000);

/** A copy of them for one test. */
function repos() {
  const root = tempRoot();
  cpSync(made, root, { recursive: true });
  const pc = join(root, "pc"), bot = join(root, "bot");
  const dataSync = () => {
    writeFileSync(join(bot, "items.json"), "new\n");
    sh(bot, "git add . && git commit -q -m data-sync && git push -q origin main");
  };
  return { pc, dataSync };
}

it("counts what origin has and this branch lacks", () => {
  const { pc, dataSync } = repos();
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
  const { pc, dataSync } = repos();
  for (const f of RELEASED) writeFileSync(join(pc, f), "2\n");
  if (committed) sh(pc, 'git add . && git commit -q -m "chore: release v9.9.9" && git tag -a v9.9.9 -m v9.9.9');
  dataSync();
  const cmds = rescueCommands({ tag: "v9.9.9", branch: "main", committed });
  expect(cmds.at(-1)).toMatch(/^gh release edit v9\.9\.9 .*--notes-file \.release-notes\.tmp\.md$/);
  for (const cmd of cmds.slice(0, -1)) sh(pc, cmd);
  expect(sh(pc, "git ls-remote origin refs/heads/main").split("\t")[0]).toBe(sh(pc, "git rev-parse HEAD"));
  expect(sh(pc, "git rev-list -n 1 v9.9.9")).toBe(sh(pc, "git rev-parse HEAD"));
  // The tag went with the branch.
  expect(sh(pc, "git ls-remote --tags origin v9.9.9").split("\t")[0]).toBe(sh(pc, "git rev-parse v9.9.9"));
  expect(sh(pc, "git log --format=%s")).toBe("chore: release v9.9.9\ndata-sync\nfirst");
});

it("names the unpushed commits that change a workflow", () => {
  const { pc } = repos();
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
  const { pc } = repos();
  // What the fetch starts, writing down the environment it was given.
  writeFileSync(join(pc, "../upload-pack.sh"), 'env > ../seen-env\nexec git-upload-pack "$@"\n');
  sh(pc, `git config remote.origin.uploadpack "sh '${join(pc, "../upload-pack.sh").replace(/\\/g, "/")}'"`);
  vi.stubEnv("GH_TOKEN", "terminal-token");
  try { expect(behindOrigin(pc, "main")).toBe(0); } finally { vi.unstubAllEnvs(); }
  const seen = readFileSync(join(pc, "../seen-env"), "utf-8");
  expect(seen).toContain("PATH=");
  expect(seen).not.toContain("terminal-token");
});

it("moves the app's version in the lockfile, that line only (R-504)", () => {
  const root = join(import.meta.dirname, "../../..");
  const before = readFileSync(join(root, "package-lock.json"), "utf-8");
  const app = JSON.parse(readFileSync(join(root, "apps/desktop/package.json"), "utf-8"));
  expect(JSON.parse(before).packages["apps/desktop"].version).toBe(app.version);

  const after = lockfileWithVersion(before, "99.1.2");
  expect(JSON.parse(after).packages["apps/desktop"].version).toBe("99.1.2");
  const old = before.split("\n");
  expect(after.split("\n").filter((line, i) => line !== old[i])).toEqual([expect.stringContaining('"version": "99.1.2"')]);
  expect(lockfileWithVersion(after, app.version)).toBe(before);

  expect(RELEASE_FILES).toContain("package-lock.json");
  expect(() => lockfileWithVersion('{ "packages": {} }', "99.1.2")).toThrow(/apps\/desktop/);
});
