import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as tsImpl from "../src/data-sync.js";
import { OPTIONAL_SOLVER_FILES, seedDerived, SOLVER_FILES, syncGameData } from "../src/data-sync.js";

// `writeFileSync` and `renameSync` that fail for the paths `fsFault` picks — a
// read-only folder can't be made portably (the CI also runs on Windows).
const fsFault = vi.hoisted(() => ({ failWrite: null as ((path: string) => boolean) | null, failRename: null as ((to: string) => boolean) | null }));
vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs")>();
  const writeFileSync: typeof real.writeFileSync = (file, ...rest) => {
    if (fsFault.failWrite?.(String(file))) throw Object.assign(new Error(`EACCES: permission denied, open '${String(file)}'`), { code: "EACCES" });
    real.writeFileSync(file, ...rest);
  };
  const renameSync: typeof real.renameSync = (from, to) => {
    if (fsFault.failRename?.(String(to))) throw Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" });
    real.renameSync(from, to);
  };
  return { ...real, default: { ...real, writeFileSync, renameSync }, writeFileSync, renameSync };
});

const OLD_SHA = "a".repeat(40);
const NEW_SHA = "b".repeat(40);

/** A derived cache already holding data `hash`, last synced at OLD_SHA. */
function cache(hash: string) {
  const dir = mkdtempSync(join(tmpdir(), "gs-sync-"));
  const derivedDir = join(dir, "derived");
  mkdirSync(derivedDir);
  for (const f of SOLVER_FILES) writeFileSync(join(derivedDir, f), "{}");
  writeFileSync(join(derivedDir, "version.json"), JSON.stringify({ hash, builtAt: "2026-01-01" }));
  const shaStateFile = join(dir, "repo-sha.json");
  writeFileSync(shaStateFile, JSON.stringify({ sha: OLD_SHA, resolvedAt: 0 }));
  return { derivedDir, shaStateFile };
}

/** Fake GitHub API (latest = NEW_SHA) + CDN serving data `remoteHash`, its
 *  version.json carrying `extra` fields too (e.g. a contract `schema`). */
function stubRemote(remoteHash: string, extra: Record<string, unknown> = {}) {
  const urls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    urls.push(url);
    if (url.startsWith("https://api.github.com/")) return new Response(NEW_SHA);
    if (url.endsWith("/version.json")) return Response.json({ ...extra, hash: remoteHash, builtAt: "2026-02-02" });
    return Response.json({ from: "remote" });
  }));
  return urls;
}

beforeEach(() => { vi.stubEnv("OUTERPEDIA_NO_CHECKOUT", "1"); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); fsFault.failWrite = null; fsFault.failRename = null; });

describe("syncGameData — REPO mode", () => {
  it("says there is no network when nothing answers, not when GitHub refuses", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    const offline = { status: "offline", message: "offline — using cached game data" };
    vi.stubGlobal("fetch", vi.fn(async () => new Response("rate limited", { status: 403 })));
    expect(await syncGameData({ derivedDir, shaStateFile, force: false })).toEqual(offline);

    // A network that never answers: the request ends on its own timeout.
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const c = new AbortController();
      setTimeout(() => c.abort(new DOMException("timed out", "TimeoutError")), 5);
      return c.signal;
    });
    vi.stubGlobal("fetch", vi.fn((_url: string, { signal }: { signal: AbortSignal }) =>
      new Promise((_, reject) => { signal.addEventListener("abort", () => reject(signal.reason as Error)); })));
    try { expect(await syncGameData({ derivedDir, shaStateFile, force: false })).toEqual({ ...offline, noNetwork: true }); }
    finally { vi.restoreAllMocks(); }
  });

  it("a site-only commit (same data hash) downloads version.json only", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    const urls = stubRemote("h1");
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r.status).toBe("fresh");
    expect(urls.filter((u) => !u.startsWith("https://api.github.com/"))).toHaveLength(1);
    // The new SHA is recorded, so the next launch doesn't ask again.
    expect(JSON.parse(readFileSync(shaStateFile, "utf-8")).sha).toBe(NEW_SHA);
    expect(readFileSync(join(derivedDir, "characters.json"), "utf-8")).toBe("{}");
  });

  it("same data hash with a new resVersion rewrites version.json only", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    const urls = stubRemote("h1", { resVersion: "1.11.409" });
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r.status).toBe("fresh");
    expect(urls.filter((u) => !u.startsWith("https://api.github.com/"))).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(derivedDir, "version.json"), "utf-8")))
      .toEqual({ resVersion: "1.11.409", hash: "h1", builtAt: "2026-02-02" });
    for (const f of SOLVER_FILES) if (f !== "version.json") expect(readFileSync(join(derivedDir, f), "utf-8")).toBe("{}");
    expect(JSON.parse(readFileSync(shaStateFile, "utf-8")).sha).toBe(NEW_SHA);
  });

  it("a data change downloads every table once", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    const urls = stubRemote("h2");
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r.status).toBe("synced");
    const cdn = urls.filter((u) => !u.startsWith("https://api.github.com/"));
    expect(cdn).toHaveLength(SOLVER_FILES.length);
    expect(new Set(cdn).size).toBe(SOLVER_FILES.length);
    expect(JSON.parse(readFileSync(join(derivedDir, "version.json"), "utf-8")).hash).toBe("h2");
    expect(JSON.parse(readFileSync(shaStateFile, "utf-8")).sha).toBe(NEW_SHA);
  });

  it("the manual Sync (force) still downloads everything", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    const urls = stubRemote("h1");
    const r = await syncGameData({ derivedDir, shaStateFile, force: true });
    expect(r.status).toBe("synced");
    expect(urls.filter((u) => !u.startsWith("https://api.github.com/"))).toHaveLength(SOLVER_FILES.length);
  });
});

describe("syncGameData — items.json is optional (REPO mode)", () => {
  /** stubRemote("h2"), `items.json` answered by `items` (a status, or a body). */
  function remoteItems(items: number | unknown) {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      if (url.startsWith("https://api.github.com/")) return new Response(NEW_SHA);
      if (url.endsWith("/version.json")) return Response.json({ hash: "h2", builtAt: "2026-02-02" });
      if (url.endsWith("/items.json")) return typeof items === "number" ? new Response("nope", { status: items }) : Response.json(items);
      return Response.json({ from: "remote" });
    }));
    return urls;
  }

  it("a source without items.json (404) still delivers every other table, and says so", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    rmSync(join(derivedDir, "items.json"));
    remoteItems(404);
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r).toEqual({ status: "synced", message: `synced 31 tables @ ${NEW_SHA.slice(0, 7)}; items.json not published yet, skipped`, copied: 31 });
    for (const f of TABLES) if (f !== "items.json") expect(JSON.parse(readFileSync(join(derivedDir, f), "utf-8"))).toEqual({ from: "remote" });
    expect(existsSync(join(derivedDir, "items.json"))).toBe(false);
    expect(JSON.parse(readFileSync(join(derivedDir, "version.json"), "utf-8")).hash).toBe("h2");
    expect(JSON.parse(readFileSync(shaStateFile, "utf-8")).sha).toBe(NEW_SHA);
  });

  it("a 404 on items.json leaves a cached copy where it is", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    remoteItems(404);
    expect((await syncGameData({ derivedDir, shaStateFile, force: false })).status).toBe("synced");
    expect(readFileSync(join(derivedDir, "items.json"), "utf-8")).toBe("{}");
  });

  it("a published items.json is delivered like the others", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    const urls = remoteItems({ "10": { name: "Gold" } });
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r).toEqual({ status: "synced", message: `synced 32 tables @ ${NEW_SHA.slice(0, 7)}`, copied: 32 });
    expect(tableUrls(urls).some((u) => u.endsWith("/items.json"))).toBe(true);
    expect(JSON.parse(readFileSync(join(derivedDir, "items.json"), "utf-8"))).toEqual({ "10": { name: "Gold" } });
  });

  it("an items.json that fails otherwise than 404 refuses the sync, cache and SHA kept", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    remoteItems(500);
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    // 5xx on both hosts → status 0 (repo-source.ts).
    expect(r).toEqual({ status: "error", message: "download failed: items.json (0) — keeping cached data" });
    expectAllTablesIntact(derivedDir, shaStateFile);
  });

  it("an items.json that is not JSON refuses the sync like any table", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("https://api.github.com/")) return new Response(NEW_SHA);
      if (url.endsWith("/version.json")) return Response.json({ hash: "h2", builtAt: "2026-02-02" });
      if (url.endsWith("/items.json")) return new Response("<html>Bad gateway</html>");
      return Response.json({ from: "remote" });
    }));
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r).toEqual({ status: "error", message: "items.json downloaded from outerpedia is not valid JSON; keeping the cached data" });
    expectAllTablesIntact(derivedDir, shaStateFile);
  });

  it("another table missing (404) is still a failure", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("https://api.github.com/")) return new Response(NEW_SHA);
      if (url.endsWith("/version.json")) return Response.json({ hash: "h2", builtAt: "2026-02-02" });
      if (url.endsWith("/sets.json") || url.endsWith("/items.json")) return new Response("nope", { status: 404 });
      return Response.json({ from: "remote" });
    }));
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r).toEqual({ status: "error", message: "download failed: sets.json (404) — keeping cached data" });
    expectAllTablesIntact(derivedDir, shaStateFile);
  });

  it("a cache without items.json is complete: offline fallback", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    rmSync(join(derivedDir, "items.json"));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await syncGameData({ derivedDir, shaStateFile, force: false })).toEqual({ status: "offline", message: "offline — using cached game data", noNetwork: true });
  });
});

// The fixe on 12/12: an app older than the Chaos tables synced hash h1 (and
// recorded the SHA), the updated app then met the same hash — and the same
// SHA — and never asked for the tables it now knows.
describe("syncGameData — an optional table the cache lacks, at an unchanged hash (REPO mode)", () => {
  const CHAOS = ["chaos-equipment.json", "chaos-module-options.json"];
  /** Cache h1 without the Chaos tables, its SHA state written by an older app (no list). */
  function oldAppCache(sha: string) {
    const c = cache("h1");
    for (const f of CHAOS) rmSync(join(c.derivedDir, f));
    writeFileSync(c.shaStateFile, JSON.stringify({ sha, resolvedAt: 0 }));
    return c;
  }
  /** Remote at h1 (latest NEW_SHA) whose tables in `absent` answer 404. */
  function remote(absent: readonly string[] = []) {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      if (url.startsWith("https://api.github.com/")) return new Response(NEW_SHA);
      if (url.endsWith("/version.json")) return Response.json({ hash: "h1", builtAt: "2026-02-02" });
      if (absent.some((f) => url.endsWith(`/${f}`))) return new Response("nope", { status: 404 });
      return Response.json({ from: "remote" });
    }));
    return urls;
  }

  it.each([["a new SHA", OLD_SHA], ["the same SHA", NEW_SHA]])("at %s: the missing tables alone are downloaded", async (_, sha) => {
    const { derivedDir, shaStateFile } = oldAppCache(sha);
    const urls = remote();
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r).toEqual({ status: "synced", message: `synced 3 tables @ ${NEW_SHA.slice(0, 7)} (data h1, ${CHAOS.join(", ")} added)`, copied: 3 });
    expect(tableUrls(urls).map((u) => u.split("/").pop()).sort()).toEqual(CHAOS);
    for (const f of CHAOS) expect(JSON.parse(readFileSync(join(derivedDir, f), "utf-8"))).toEqual({ from: "remote" });
    // The other tables stay as they were.
    expect(readFileSync(join(derivedDir, "characters.json"), "utf-8")).toBe("{}");
    expect(JSON.parse(readFileSync(shaStateFile, "utf-8"))).toMatchObject({ sha: NEW_SHA, files: SOLVER_FILES });
    // Next launch: fresh, nothing asked.
    const again = remote();
    expect((await syncGameData({ derivedDir, shaStateFile, force: false })).status).toBe("fresh");
    expect(again.filter((u) => !u.startsWith("https://api.github.com/"))).toEqual([]);
  });

  it("not published (404): fresh, and not asked again at the same SHA", async () => {
    const { derivedDir, shaStateFile } = oldAppCache(OLD_SHA);
    remote(CHAOS);
    expect((await syncGameData({ derivedDir, shaStateFile, force: false })).status).toBe("fresh");
    for (const f of CHAOS) expect(existsSync(join(derivedDir, f))).toBe(false);
    const again = remote(CHAOS);
    expect((await syncGameData({ derivedDir, shaStateFile, force: false })).status).toBe("fresh");
    expect(again.filter((u) => !u.startsWith("https://api.github.com/"))).toEqual([]);
  });

  it("a missing table that fails otherwise than 404: error, cache and SHA kept", async () => {
    const { derivedDir, shaStateFile } = oldAppCache(OLD_SHA);
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("https://api.github.com/")) return new Response(NEW_SHA);
      if (url.endsWith("/version.json")) return Response.json({ hash: "h1", builtAt: "2026-02-02" });
      if (url.endsWith("/chaos-equipment.json")) return new Response("down", { status: 500 });
      return Response.json({ from: "remote" });
    }));
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r).toEqual({ status: "error", message: "download failed: chaos-equipment.json (0) — keeping cached data" });
    for (const f of CHAOS) expect(existsSync(join(derivedDir, f))).toBe(false);
    expect(JSON.parse(readFileSync(shaStateFile, "utf-8")).sha).toBe(OLD_SHA);
  });
});

describe("a broken or outdated cache", () => {
  it("a table cut short is downloaded again, though the data hash didn't move", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    writeFileSync(shaStateFile, JSON.stringify({ sha: NEW_SHA, resolvedAt: 0 }));
    writeFileSync(join(derivedDir, "characters.json"), '{"1": {"na');
    stubRemote("h1");
    expect((await syncGameData({ derivedDir, shaStateFile, force: false })).status).toBe("synced");
    expect(JSON.parse(readFileSync(join(derivedDir, "characters.json"), "utf-8"))).toEqual({ from: "remote" });
  });

  /** The tables shipped with the app. */
  function bundle(hash: string, builtAt: string): string {
    const dir = mkdtempSync(join(tmpdir(), "gs-bundle-"));
    for (const f of SOLVER_FILES) writeFileSync(join(dir, f), '{"from":"app"}');
    writeFileSync(join(dir, "version.json"), JSON.stringify({ hash, builtAt }));
    return dir;
  }
  const from = (derivedDir: string) => readFileSync(join(derivedDir, "characters.json"), "utf-8");

  it("the app's own tables replace a cache older than them, and the synced commit is forgotten", () => {
    const c = cache("h1"); // built 2026-01-01
    expect(seedDerived({ bundled: bundle("h0", "2025-12-01"), ...c })).toBeNull();
    expect(seedDerived({ bundled: bundle("h1", "2026-03-01"), ...c })).toBeNull();
    expect(from(c.derivedDir)).toBe("{}");
    expect(seedDerived({ bundled: bundle("h2", "2026-03-01"), ...c })).toMatch(/newer/);
    expect(from(c.derivedDir)).toBe('{"from":"app"}');
    expect(existsSync(c.shaStateFile)).toBe(false);
    expect(readdirSync(c.derivedDir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("they also fill an empty folder, and repair a broken table even when older", () => {
    const c = cache("h1");
    writeFileSync(join(c.derivedDir, "characters.json"), "{");
    expect(seedDerived({ bundled: bundle("h0", "2025-12-01"), ...c })).toMatch(/seeded/);
    expect(from(c.derivedDir)).toBe('{"from":"app"}');
    const empty = join(mkdtempSync(join(tmpdir(), "gs-seed-")), "derived");
    expect(seedDerived({ bundled: bundle("h0", "2025-12-01"), derivedDir: empty, shaStateFile: c.shaStateFile })).toMatch(/seeded/);
    expect(from(empty)).toBe('{"from":"app"}');
  });
});

/** Temp files left in `derivedDir`. */
const leftoverTmps = (derivedDir: string) => readdirSync(derivedDir).filter((f) => f.endsWith(".tmp"));

describe("syncGameData — version.json is the commit marker", () => {
  it("a rename failure mid-sync is an error status that names it, every table as it was", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    stubRemote("h2");
    fsFault.failRename = (to) => to === join(derivedDir, "trust-character.json");
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r.status).toBe("error");
    expect(r.message).toMatch(/^could not write trust-character\.json to the game data folder \(\w+\); keeping the cached data$/);
    // version.json must still say h1 so the next launch retries the download
    // instead of trusting a half-written tree as "fresh".
    expect(JSON.parse(readFileSync(join(derivedDir, "version.json"), "utf-8")).hash).toBe("h1");
    expect(JSON.parse(readFileSync(shaStateFile, "utf-8")).sha).toBe(OLD_SHA);
    // The tables replaced before it are put back.
    for (const f of SOLVER_FILES) if (f !== "version.json") expect(readFileSync(join(derivedDir, f), "utf-8"), f).toBe("{}");
    expect(leftoverTmps(derivedDir)).toEqual([]);
  });
});

/** CDN requests other than version.json (the GitHub API call excluded). */
const tableUrls = (urls: string[]) =>
  urls.filter((u) => !u.startsWith("https://api.github.com/") && !u.endsWith("/version.json"));

/** The cache `cache("h1")` built, untouched. */
function expectCacheIntact(derivedDir: string, shaStateFile: string) {
  expect(JSON.parse(readFileSync(join(derivedDir, "version.json"), "utf-8"))).toEqual({ hash: "h1", builtAt: "2026-01-01" });
  expect(readFileSync(join(derivedDir, "characters.json"), "utf-8")).toBe("{}");
  expect(JSON.parse(readFileSync(shaStateFile, "utf-8")).sha).toBe(OLD_SHA);
}

describe("syncGameData — a cache missing a table is not ready", () => {
  it("REPO, same data hash: downloads everything instead of answering fresh", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    rmSync(join(derivedDir, "sets.json"));
    const urls = stubRemote("h1");
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r.status).toBe("synced");
    expect(tableUrls(urls)).toHaveLength(SOLVER_FILES.length - 1);
    expect(JSON.parse(readFileSync(join(derivedDir, "sets.json"), "utf-8"))).toEqual({ from: "remote" });
  });

  it("REPO, same SHA: not fresh either", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    writeFileSync(shaStateFile, JSON.stringify({ sha: NEW_SHA, resolvedAt: 0 }));
    rmSync(join(derivedDir, "stat-keys.json"));
    stubRemote("h1");
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r.status).toBe("synced");
  });

  it("REPO offline: unavailable, not offline", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    rmSync(join(derivedDir, "equipment.json"));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r).toEqual({ status: "unavailable", message: "offline and no cached game data" });
  });

  it("CHECKOUT, same data hash: copies everything instead of answering fresh", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    rmSync(join(derivedDir, "sets.json"));
    vi.stubEnv("OUTERPEDIA_NO_CHECKOUT", "");
    vi.stubEnv("OUTERPEDIA_PATH", fakeCheckout({ schema: 2, hash: "h1", builtAt: "2026-02-02" }));
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r.status).toBe("synced");
    expect(JSON.parse(readFileSync(join(derivedDir, "sets.json"), "utf-8"))).toEqual({ from: "checkout" });
  });
});

describe("syncGameData — REPO artifacts must be JSON", () => {
  it.each([false, true])("a 200 that is not JSON refuses the sync, cache and SHA kept (force: %s)", async (force) => {
    const { derivedDir, shaStateFile } = cache("h1");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("https://api.github.com/")) return new Response(NEW_SHA);
      if (url.endsWith("/version.json")) return Response.json({ hash: "h2", builtAt: "2026-02-02" });
      if (url.endsWith("/trust-character.json")) return new Response("<html>Bad gateway</html>");
      return Response.json({ from: "remote" });
    }));
    const r = await syncGameData({ derivedDir, shaStateFile, force });
    expect(r).toEqual({ status: "error", message: "trust-character.json downloaded from outerpedia is not valid JSON; keeping the cached data" });
    expectAllTablesIntact(derivedDir, shaStateFile);
    expect(leftoverTmps(derivedDir)).toEqual([]);
  });
});

describe("syncGameData — write failures are reported", () => {
  it("REPO: a table that can't be written is an error status, no exception, old cache intact", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    stubRemote("h2");
    fsFault.failWrite = (p) => p.startsWith(join(derivedDir, "sets.json.")) && p.endsWith(".tmp");
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r).toEqual({ status: "error", message: "could not write sets.json to the game data folder (EACCES); keeping the cached data" });
    expectAllTablesIntact(derivedDir, shaStateFile);
    expect(leftoverTmps(derivedDir)).toEqual([]);
  });

  it("REPO: version.json that can't be written, after every table, still leaves the old one", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    stubRemote("h2");
    fsFault.failWrite = (p) => p.startsWith(join(derivedDir, "version.json.")) && p.endsWith(".tmp");
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r).toEqual({ status: "error", message: "could not write version.json to the game data folder (EACCES); keeping the cached data" });
    // No rename ran: the temp files of the tables are gone too.
    expectAllTablesIntact(derivedDir, shaStateFile);
    expect(leftoverTmps(derivedDir)).toEqual([]);
  });

  it("REPO: the version stamp that can't be rewritten is an error, SHA not recorded", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    stubRemote("h1", { resVersion: "1.11.409" });
    fsFault.failWrite = (p) => p.endsWith(".tmp");
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r).toEqual({ status: "error", message: "could not write version.json to the game data folder (EACCES); keeping the cached data" });
    expectCacheIntact(derivedDir, shaStateFile);
  });

  it("CHECKOUT: same rule", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    vi.stubEnv("OUTERPEDIA_NO_CHECKOUT", "");
    vi.stubEnv("OUTERPEDIA_PATH", fakeCheckout({ schema: 2, hash: "h2", builtAt: "2026-02-02" }));
    fsFault.failWrite = (p) => p.startsWith(join(derivedDir, "characters.json.")) && p.endsWith(".tmp");
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r).toEqual({ status: "error", message: "could not write characters.json to the game data folder (EACCES); keeping the cached data" });
    expectAllTablesIntact(derivedDir, shaStateFile);
    expect(leftoverTmps(derivedDir)).toEqual([]);
  });

  it("no cache and nothing writable: unavailable, no exception", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gs-sync-"));
    const derivedDir = join(dir, "derived");
    stubRemote("h2");
    fsFault.failWrite = (p) => p.endsWith(".tmp");
    const r = await syncGameData({ derivedDir, shaStateFile: join(dir, "repo-sha.json"), force: false });
    expect(r.status).toBe("unavailable");
    expect(r.message).toMatch(/^could not write \S+ to the game data folder \(EACCES\); no cached game data$/);
    expect(readdirSync(derivedDir)).toEqual([]);
  });
});

describe("syncGameData — one sync at a time", () => {
  it("a call while a sync runs gets the same promise: one download", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    const urls = stubRemote("h2");
    const first = syncGameData({ derivedDir, shaStateFile, force: false });
    const second = syncGameData({ derivedDir, shaStateFile, force: true });
    expect(second).toBe(first);
    const [a, b] = await Promise.all([first, second]);
    expect(a.status).toBe("synced");
    expect(b).toBe(a);
    expect(tableUrls(urls)).toHaveLength(SOLVER_FILES.length - 1);
    expect(urls.filter((u) => u.startsWith("https://api.github.com/"))).toHaveLength(1);
  });

  it("the lock is released once it settles", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    stubRemote("h2");
    const first = syncGameData({ derivedDir, shaStateFile, force: false });
    await first;
    const urls = stubRemote("h2");
    const again = syncGameData({ derivedDir, shaStateFile, force: true });
    expect(again).not.toBe(first);
    expect((await again).status).toBe("synced");
    expect(tableUrls(urls)).toHaveLength(SOLVER_FILES.length - 1);
  });
});

describe("syncGameData — contract schema (REPO mode)", () => {
  it("schema 1 behaves like no schema", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    const urls = stubRemote("h2", { schema: 1, resVersion: "1.11.407" });
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r.status).toBe("synced");
    expect(tableUrls(urls)).toHaveLength(SOLVER_FILES.length - 1);
    expect(JSON.parse(readFileSync(shaStateFile, "utf-8")).sha).toBe(NEW_SHA);
  });

  it("schema 2 (corePassive dropped) is read", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    const urls = stubRemote("h2", { schema: 2 });
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r.status).toBe("synced");
    expect(tableUrls(urls)).toHaveLength(SOLVER_FILES.length - 1);
    expect(JSON.parse(readFileSync(join(derivedDir, "version.json"), "utf-8"))).toMatchObject({ schema: 2, hash: "h2" });
  });

  it.each([false, true])("a newer schema is refused before any table, cache and SHA kept (force: %s)", async (force) => {
    const { derivedDir, shaStateFile } = cache("h1");
    const urls = stubRemote("h2", { schema: 3 });
    const r = await syncGameData({ derivedDir, shaStateFile, force });
    expect(r.status).toBe("error");
    expect(r.message).toBe(
      "outerpedia's game data uses format 3, this version of gear-solver reads up to format 2 — update gear-solver; keeping the cached data",
    );
    expect(tableUrls(urls)).toEqual([]);
    expectCacheIntact(derivedDir, shaStateFile);
  });

  it("a newer schema with no cache is unavailable", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gs-sync-"));
    const derivedDir = join(dir, "derived");
    const shaStateFile = join(dir, "repo-sha.json");
    const urls = stubRemote("h2", { schema: 3 });
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r.status).toBe("unavailable");
    expect(r.message).toMatch(/format 3.*; no cached game data$/);
    expect(tableUrls(urls)).toEqual([]);
    expect(existsSync(join(derivedDir, "characters.json"))).toBe(false);
    expect(existsSync(shaStateFile)).toBe(false);
  });

  it.each([["1"], [1.5], [0], [-1], [null]])("an unreadable schema (%j) is refused", async (schema) => {
    const { derivedDir, shaStateFile } = cache("h1");
    const urls = stubRemote("h2", { schema });
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r.status).toBe("error");
    expect(r.message).toBe("outerpedia's game data has an unreadable format; keeping the cached data");
    expect(tableUrls(urls)).toEqual([]);
    expectCacheIntact(derivedDir, shaStateFile);
  });

  it("after a refusal, an app that reads the newer schema syncs on its next launch", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    stubRemote("h2", { schema: 3 });
    expect((await syncGameData({ derivedDir, shaStateFile, force: false })).status).toBe("error");
    // Same outerpedia commit, updated app: the unrecorded SHA lets it through the gate.
    const urls = stubRemote("h2", { schema: 3 });
    const r = await syncGameData({ derivedDir, shaStateFile, force: false, supportedSchema: 3 });
    expect(r.status).toBe("synced");
    expect(tableUrls(urls)).toHaveLength(SOLVER_FILES.length - 1);
    expect(JSON.parse(readFileSync(join(derivedDir, "version.json"), "utf-8"))).toMatchObject({ schema: 3, hash: "h2" });
    expect(JSON.parse(readFileSync(shaStateFile, "utf-8")).sha).toBe(NEW_SHA);
  });
});

/** A fake outerpedia checkout whose solver artifacts carry `version`. */
function fakeCheckout(version: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), "gs-outerpedia-"));
  const solver = join(root, "data", "generated", "solver");
  mkdirSync(solver, { recursive: true });
  for (const f of SOLVER_FILES) writeFileSync(join(solver, f), JSON.stringify({ from: "checkout" }));
  writeFileSync(join(solver, "version.json"), JSON.stringify(version));
  return root;
}

describe("syncGameData — contract schema (CHECKOUT mode)", () => {
  it("a newer schema copies nothing", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    vi.stubEnv("OUTERPEDIA_NO_CHECKOUT", "");
    vi.stubEnv("OUTERPEDIA_PATH", fakeCheckout({ schema: 3, hash: "h2", builtAt: "2026-02-02" }));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("no network in CHECKOUT mode"); }));
    const r = await syncGameData({ derivedDir, shaStateFile, force: true });
    expect(r.status).toBe("error");
    expect(r.message).toMatch(/^outerpedia's game data uses format 3, .*; keeping the cached data$/);
    expectCacheIntact(derivedDir, shaStateFile);
  });

  it("same data hash with a new resVersion rewrites version.json only", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    vi.stubEnv("OUTERPEDIA_NO_CHECKOUT", "");
    vi.stubEnv("OUTERPEDIA_PATH", fakeCheckout({ schema: 1, resVersion: "1.11.409", hash: "h1", builtAt: "2026-02-02" }));
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r.status).toBe("fresh");
    expect(JSON.parse(readFileSync(join(derivedDir, "version.json"), "utf-8")))
      .toEqual({ schema: 1, resVersion: "1.11.409", hash: "h1", builtAt: "2026-02-02" });
    for (const f of SOLVER_FILES) if (f !== "version.json") expect(readFileSync(join(derivedDir, f), "utf-8")).toBe("{}");
  });

  it.each([1, 2])("schema %i still copies", async (schema) => {
    const { derivedDir, shaStateFile } = cache("h1");
    vi.stubEnv("OUTERPEDIA_NO_CHECKOUT", "");
    vi.stubEnv("OUTERPEDIA_PATH", fakeCheckout({ schema, hash: "h2", builtAt: "2026-02-02" }));
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r.status).toBe("synced");
    expect(JSON.parse(readFileSync(join(derivedDir, "characters.json"), "utf-8"))).toEqual({ from: "checkout" });
  });
});

const TABLES = SOLVER_FILES.filter((f) => f !== "version.json");
/** The tables whose absence refuses a sync. */
const REQUIRED_TABLES = TABLES.filter((f) => !OPTIONAL_SOLVER_FILES.includes(f));

/** The cache `cache("h1")` built, every table included, untouched. */
function expectAllTablesIntact(derivedDir: string, shaStateFile: string) {
  expectCacheIntact(derivedDir, shaStateFile);
  for (const f of TABLES) expect(readFileSync(join(derivedDir, f), "utf-8")).toBe("{}");
}

describe("syncGameData — CHECKOUT mode reads every artifact before writing", () => {
  function checkoutMode(version: Record<string, unknown> = { schema: 2, hash: "h2", builtAt: "2026-02-02" }) {
    const root = fakeCheckout(version);
    vi.stubEnv("OUTERPEDIA_NO_CHECKOUT", "");
    vi.stubEnv("OUTERPEDIA_PATH", root);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("no network in CHECKOUT mode"); }));
    return join(root, "data", "generated", "solver");
  }

  it("a complete checkout copies every table, version.json included", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    checkoutMode();
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r).toEqual({ status: "synced", message: "synced 32 tables (checkout h2)", copied: 32 });
    for (const f of TABLES) expect(JSON.parse(readFileSync(join(derivedDir, f), "utf-8"))).toEqual({ from: "checkout" });
    expect(JSON.parse(readFileSync(join(derivedDir, "version.json"), "utf-8"))).toEqual({ schema: 2, hash: "h2", builtAt: "2026-02-02" });
  });

  // version.json is not in the list: without it the checkout isn't found at all (REPO mode).
  it.each(REQUIRED_TABLES)("a missing %s writes nothing and keeps the cache", async (f) => {
    const { derivedDir, shaStateFile } = cache("h1");
    rmSync(join(checkoutMode(), f));
    const r = await syncGameData({ derivedDir, shaStateFile, force: true });
    expect(r).toEqual({ status: "error", message: `${f} is missing from the outerpedia checkout; keeping the cached data` });
    expectAllTablesIntact(derivedDir, shaStateFile);
  });

  it("same data hash, an optional table the cache lacks: copied, with nothing else", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    rmSync(join(derivedDir, "chaos-equipment.json"));
    checkoutMode({ schema: 2, hash: "h1", builtAt: "2026-02-02" });
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r).toEqual({ status: "synced", message: "synced 2 tables (checkout h1, chaos-equipment.json added)", copied: 2 });
    expect(JSON.parse(readFileSync(join(derivedDir, "chaos-equipment.json"), "utf-8"))).toEqual({ from: "checkout" });
    expect(readFileSync(join(derivedDir, "characters.json"), "utf-8")).toBe("{}");
    expect((await syncGameData({ derivedDir, shaStateFile, force: false })).status).toBe("fresh");
  });

  it("a checkout without items.json copies every other table, and says so", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    rmSync(join(checkoutMode(), "items.json"));
    const r = await syncGameData({ derivedDir, shaStateFile, force: false });
    expect(r).toEqual({ status: "synced", message: "synced 31 tables (checkout h2); items.json not published yet, skipped", copied: 31 });
    for (const f of REQUIRED_TABLES) expect(JSON.parse(readFileSync(join(derivedDir, f), "utf-8"))).toEqual({ from: "checkout" });
    // The cached copy is left as it was.
    expect(readFileSync(join(derivedDir, "items.json"), "utf-8")).toBe("{}");
    expect(JSON.parse(readFileSync(join(derivedDir, "version.json"), "utf-8")).hash).toBe("h2");
  });

  it("an items.json that is not JSON writes nothing and keeps the cache", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    writeFileSync(join(checkoutMode(), "items.json"), "{ truncated");
    const r = await syncGameData({ derivedDir, shaStateFile, force: true });
    expect(r).toEqual({ status: "error", message: "items.json is not valid JSON in the outerpedia checkout; keeping the cached data" });
    expectAllTablesIntact(derivedDir, shaStateFile);
  });

  it("an artifact that is not JSON writes nothing and keeps the cache", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    writeFileSync(join(checkoutMode(), "trust-character.json"), "{ truncated");
    const r = await syncGameData({ derivedDir, shaStateFile, force: true });
    expect(r).toEqual({ status: "error", message: "trust-character.json is not valid JSON in the outerpedia checkout; keeping the cached data" });
    expectAllTablesIntact(derivedDir, shaStateFile);
  });

  it("an artifact that can't be read writes nothing and keeps the cache", async () => {
    const { derivedDir, shaStateFile } = cache("h1");
    const solver = checkoutMode();
    rmSync(join(solver, "sets.json"));
    mkdirSync(join(solver, "sets.json"));
    const r = await syncGameData({ derivedDir, shaStateFile, force: true });
    expect(r).toEqual({ status: "error", message: "sets.json is unreadable in the outerpedia checkout; keeping the cached data" });
    expectAllTablesIntact(derivedDir, shaStateFile);
  });

  it("a missing artifact with no cache is unavailable, nothing written", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gs-sync-"));
    const derivedDir = join(dir, "derived");
    rmSync(join(checkoutMode(), "characters.json"));
    const r = await syncGameData({ derivedDir, shaStateFile: join(dir, "repo-sha.json"), force: false });
    expect(r).toEqual({ status: "unavailable", message: "characters.json is missing from the outerpedia checkout; no cached game data" });
    expect(readdirSync(derivedDir)).toEqual([]);
  });
});

describe("one list of solver artifacts", () => {
  it("data-sync.ts exports solver-files.json, 32 distinct names", () => {
    const shared = JSON.parse(readFileSync(fileURLToPath(new URL("../src/solver-files.json", import.meta.url)), "utf-8"));
    expect(SOLVER_FILES).toEqual(shared);
    expect(new Set(SOLVER_FILES).size).toBe(32);
    expect(SOLVER_FILES).toContain("version.json");
  });

  it("the optional ones are entries of the list: the Chaos tables, items.json, personal-gift.json, team-bosses.json, boss-targets.json, damage-nodes.json and the hero progress costs, never version.json", () => {
    const shared = JSON.parse(readFileSync(fileURLToPath(new URL("../src/solver-files-optional.json", import.meta.url)), "utf-8"));
    expect(OPTIONAL_SOLVER_FILES).toEqual(shared);
    expect(OPTIONAL_SOLVER_FILES).toEqual(["boss-targets.json", "chaos-equipment.json", "chaos-module-options.json", "chaos-rift.json", "chests.json", "damage-nodes.json", "gear-effects.json", "hero-growth.json", "items.json", "personal-gift.json", "team-bosses.json"]);
    for (const f of OPTIONAL_SOLVER_FILES) expect(SOLVER_FILES).toContain(f);
  });
});

// data/sync.mjs can't import TypeScript and uses the plain-node twin.
type SchemaImpl = Pick<typeof tsImpl, "SUPPORTED_SOLVER_SCHEMA" | "solverSchemaOf" | "schemaRefusal">;
const mjsPath = fileURLToPath(new URL("../../../scripts/solver-schema.mjs", import.meta.url));
const mjsImpl = (await import(/* @vite-ignore */ mjsPath)) as SchemaImpl;

describe("contract schema — TypeScript and data/sync.mjs twins agree", () => {
  const bodies = [
    "{}", '{"hash":"h"}', '{"schema":1}', '{"schema":2}', '{"schema":3}', '{"schema":7,"hash":"h"}',
    '{"schema":"1"}', '{"schema":1.5}', '{"schema":0}', '{"schema":-3}', '{"schema":null}',
    "[]", "null", "not json", "",
  ];
  it("same supported schema", () => {
    expect(mjsImpl.SUPPORTED_SOLVER_SCHEMA).toBe(tsImpl.SUPPORTED_SOLVER_SCHEMA);
  });
  it.each(bodies)("same reading of %j", (body) => {
    expect(mjsImpl.solverSchemaOf(body)).toBe(tsImpl.solverSchemaOf(body));
    for (const supported of [1, 2, 3]) {
      expect(mjsImpl.schemaRefusal(body, supported)).toBe(tsImpl.schemaRefusal(body, supported));
    }
  });
  it("both read format 2 and refuse format 3", () => {
    for (const impl of [tsImpl, mjsImpl]) {
      expect(impl.SUPPORTED_SOLVER_SCHEMA).toBe(2);
      expect(impl.schemaRefusal('{"schema":2}')).toBeNull();
      expect(impl.schemaRefusal('{"schema":3}')).toBe(
        "outerpedia's game data uses format 3, this version of gear-solver reads up to format 2 — update gear-solver",
      );
    }
  });
  it("reads the documented values", () => {
    expect(tsImpl.solverSchemaOf('{"hash":"h"}')).toBe(1);
    expect(tsImpl.solverSchemaOf('{"schema":3}')).toBe(3);
    for (const b of ['{"schema":"1"}', '{"schema":1.5}', '{"schema":0}', "not json"]) expect(tsImpl.solverSchemaOf(b)).toBeNull();
  });
});

/** These run the real script in a process of its own: 5 s is short on a busy machine. */
const SPAWNS = { timeout: 30_000 };

describe("data/sync.mjs — contract schema", SPAWNS, () => {
  it("refuses a newer schema and exits non-zero without touching data/derived", () => {
    const derived = fileURLToPath(new URL("../../../data/derived/version.json", import.meta.url));
    const before = readFileSync(derived, "utf-8");
    // Only version.json in the fake checkout: even a broken check would stop
    // at the first missing table, before writing into the repo's data/derived.
    const root = mkdtempSync(join(tmpdir(), "gs-outerpedia-"));
    const solver = join(root, "data", "generated", "solver");
    mkdirSync(solver, { recursive: true });
    writeFileSync(join(solver, "version.json"), JSON.stringify({ schema: 3, hash: "h2", builtAt: "2026-02-02" }));
    const script = fileURLToPath(new URL("../../../data/sync.mjs", import.meta.url));
    const run = spawnSync(process.execPath, [script], { env: { ...process.env, OUTERPEDIA_PATH: root }, encoding: "utf-8" });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("uses format 3, this version of gear-solver reads up to format 2");
    expect(readFileSync(derived, "utf-8")).toBe(before);
  });
});

describe("data/sync.mjs — reads the shared list, every artifact before writing", SPAWNS, () => {
  const script = fileURLToPath(new URL("../../../data/sync.mjs", import.meta.url));
  const derived = fileURLToPath(new URL("../../../data/derived", import.meta.url));
  // An optional table may be absent from the committed tree (items.json until published).
  const committed = () => SOLVER_FILES.filter((f) => existsSync(join(derived, f)));
  const snapshot = () => Object.fromEntries(committed().map((f) => [f, readFileSync(join(derived, f), "utf-8")]));

  /** A fake checkout holding the committed tree's own bytes: even a broken
   *  script that wrote before failing would leave data/derived unchanged. */
  function checkoutOfCommittedTree(): { root: string; solver: string } {
    const root = mkdtempSync(join(tmpdir(), "gs-outerpedia-"));
    const solver = join(root, "data", "generated", "solver");
    mkdirSync(solver, { recursive: true });
    for (const f of committed()) cpSync(join(derived, f), join(solver, f));
    // The copied game-client.json would make a full run touch the repo: never reached here.
    return { root, solver };
  }

  const run = (root: string) =>
    spawnSync(process.execPath, [script], { env: { ...process.env, OUTERPEDIA_PATH: root }, encoding: "utf-8" });

  it.each(REQUIRED_TABLES)("a checkout without %s (an entry of solver-files.json) exits non-zero, data/derived untouched", (f) => {
    const before = snapshot();
    const { root, solver } = checkoutOfCommittedTree();
    rmSync(join(solver, f), { force: true });
    const r = run(root);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(`missing artifact: ${join(solver, f)}; data/derived left untouched`);
    expect(snapshot()).toEqual(before);
  });

  it("a checkout without items.json goes past it with a log line", () => {
    const before = snapshot();
    const { root, solver } = checkoutOfCommittedTree();
    rmSync(join(solver, "items.json"), { force: true });
    // A later required table missing stops the run before any write: reaching
    // it proves the absent items.json was not the failure.
    rmSync(join(solver, "trust-character.json"));
    const r = run(root);
    expect(r.stdout).toContain(`optional artifact not published yet: ${join(solver, "items.json")}; skipped`);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(`missing artifact: ${join(solver, "trust-character.json")}; data/derived left untouched`);
    expect(r.stderr).not.toContain("items.json");
    expect(snapshot()).toEqual(before);
  });

  it("an items.json that is not JSON exits non-zero, data/derived untouched", () => {
    const before = snapshot();
    const { root, solver } = checkoutOfCommittedTree();
    writeFileSync(join(solver, "items.json"), "{ truncated");
    const r = run(root);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(`unreadable or not JSON: ${join(solver, "items.json")}; data/derived left untouched`);
    expect(snapshot()).toEqual(before);
  });

  it("an artifact that is not JSON exits non-zero, data/derived untouched", () => {
    const before = snapshot();
    const { root, solver } = checkoutOfCommittedTree();
    writeFileSync(join(solver, "trust-character.json"), "{ truncated");
    const r = run(root);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(`unreadable or not JSON: ${join(solver, "trust-character.json")}; data/derived left untouched`);
    expect(snapshot()).toEqual(before);
  });
});
