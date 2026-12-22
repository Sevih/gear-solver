// data/sync.mjs for real, on a copy of what it needs and a fake outerpedia
// checkout: the BepInEx release outerpedia names is never taken from there.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import SOLVER_FILES from "../src/solver-files.json" with { type: "json" };

const REPO = fileURLToPath(new URL("../../..", import.meta.url));
const COPY = "apps/desktop/src/game-client.json";
const ours = readFileSync(join(REPO, COPY), "utf-8");
type GameClient = { client: { version: string }; bepinex: { version: string; url: string; sha256: string } };
const parse = (text: string) => JSON.parse(text) as GameClient;

/** outerpedia's file after a new client and, when `bepinex`, another BepInEx. */
function theirs(bepinex: boolean): string {
  const o = parse(ours);
  let text = ours.replace(`"version": "${o.client.version}"`, '"version": "9.9.9"');
  if (bepinex) text = text.replaceAll(o.bepinex.version, "5.4.99").replace(o.bepinex.sha256, "0".repeat(64));
  return text;
}

function setup(gameClient: string) {
  const dir = mkdtempSync(join(tmpdir(), "gs-sync-"));
  const repo = join(dir, "repo");
  const solver = join(dir, "outerpedia/data/generated/solver");
  for (const d of [join(repo, "apps/desktop/src"), join(repo, "data/derived"), solver, join(dir, "outerpedia/data/curated")]) mkdirSync(d, { recursive: true });
  for (const f of ["data/sync.mjs", COPY, "apps/desktop/src/solver-files.json", "apps/desktop/src/solver-files-optional.json"]) cpSync(join(REPO, f), join(repo, f));
  cpSync(join(REPO, "scripts"), join(repo, "scripts"), { recursive: true });
  for (const f of SOLVER_FILES) writeFileSync(join(solver, f), f === "version.json" ? '{"schema":2,"hash":"new","builtAt":"now"}' : "{}");
  writeFileSync(join(dir, "outerpedia/data/curated/game-client.json"), gameClient);
  const run = (...args: string[]) => {
    const r = spawnSync(process.execPath, [join(repo, "data/sync.mjs"), ...args], { env: { ...process.env, OUTERPEDIA_PATH: join(dir, "outerpedia") }, encoding: "utf-8" });
    return { status: r.status, said: r.stdout + r.stderr };
  };
  const read = (f: string) => { try { return readFileSync(join(repo, f), "utf-8"); } catch { return null; } };
  return { run, read };
}

it("the same BepInEx: outerpedia's file as it is, for a release too", () => {
  const { run, read } = setup(theirs(false));
  expect(run("--release")).toMatchObject({ status: 0 });
  expect(read(COPY)).toBe(theirs(false));
});

it("another BepInEx: the tables and the client follow, the release checked here stays, and the sync says so", () => {
  const { run, read } = setup(theirs(true));
  const { status, said } = run();
  expect(status).toBe(0);
  expect(said).toContain("another BepInEx release");
  expect(read("data/derived/version.json")).toContain('"hash":"new"');
  // Everything but the block is outerpedia's, to the byte.
  expect(read(COPY)).toBe(theirs(false));
});

it("another BepInEx: a release is refused, with nothing written", () => {
  const { run, read } = setup(theirs(true));
  const { status, said } = run("--release");
  expect(status).toBe(1);
  expect(said).toContain("nothing written");
  expect(read("data/derived/version.json")).toBeNull();
  expect(read(COPY)).toBe(ours);
});

it("release.mjs asks for that refusal", () => {
  expect(readFileSync(join(REPO, "scripts/release.mjs"), "utf-8")).toContain('run("node data/sync.mjs --release")');
});
