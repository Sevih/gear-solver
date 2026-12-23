import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApiHandler, type ApiConfig } from "../src/api-handler.js";
import { withServer } from "./http-harness.js";

/** The dev wiring (vite.config.ts) in a temp tree: same handler as prod,
 *  only the paths and the updater differ. */
function devConfig(): ApiConfig {
  const root = mkdtempSync(join(tmpdir(), "gs-api-"));
  const captureOut = join(root, ".cache", "capture-out");
  mkdirSync(captureOut, { recursive: true });
  return {
    captureOut,
    derivedDir: join(root, "data", "derived"),
    repoShaState: join(root, ".cache", "repo-sha.json"),
    repoRoot: root,
    statLocks: join(root, "data", "stat-locks.json"),
    steamPluginDll: join(root, "GearSolverCapture.dll"),
    scratchDir: join(root, ".cache", "scratch"),
    img: { cacheDir: join(root, ".cache", "outerpedia") },
    update: { status: () => ({ state: "uptodate" }), check: () => {}, install: () => true },
  };
}

describe("shared API handler", () => {
  it("leaves the renderer's own paths to the caller", async () => {
    const handle = createApiHandler(devConfig());
    await withServer((req, res) => { if (!handle(req, res)) { res.statusCode = 418; res.end("fallthrough"); } }, async (call) => {
      expect((await call("/index.html")).status).toBe(418);
      expect((await call("/assets/app.js")).status).toBe(418);
    });
  });

  it("no longer owns the routes of the removed emulator source", async () => {
    const handle = createApiHandler(devConfig());
    await withServer((req, res) => { if (!handle(req, res)) { res.statusCode = 418; res.end("fallthrough"); } }, async (call) => {
      for (const [url, method] of [["/api/capture/run", "POST"], ["/api/capture/disarm", "POST"], ["/api/emulators", "GET"], ["/api/preflight", "GET"], ["/api/capture/manual-device", "GET"]] as const) {
        expect((await call(url, { method })).status).toBe(404);
      }
      expect(JSON.parse((await call("/api/capture/status")).body)).toEqual({
        captured: false,
        userItemMtime: null,
        mtimes: { user_item: null, user_character: null, user_gift: null, user_archive: null, user_asset: null }, lineups: { lineups_singularity: null, lineups_pursuit: null, lineups_world_boss: null, lineups_guild_raid: null, lineups_world_boss_ranking: null, lineups_world_boss_ranked: null }, rift: null,
      });
    });
  });

  it("answers an unknown /api/* with a JSON 404 instead of falling through to the SPA", async () => {
    const handle = createApiHandler(devConfig());
    await withServer((req, res) => { if (!handle(req, res)) { res.statusCode = 418; res.end("fallthrough"); } }, async (call) => {
      for (const [url, method] of [["/api/capture/stauts", "GET"], ["/api/nope", "POST"], ["/api/stat-locks?x=1", "DELETE"], ["/api/", "GET"]] as const) {
        const r = await call(url, { method });
        expect(r.status).toBe(404);
        expect(r.headers["content-type"]).toBe("application/json");
        expect(JSON.parse(r.body)).toEqual({ error: "unknown endpoint" });
      }
      // `/api` alone and look-alike prefixes are not API routes.
      expect((await call("/api")).status).toBe(418);
      expect((await call("/apix/foo")).status).toBe(418);
    });
  });

  it("writes stat-locks atomically: full file, folder created, no temp file left", async () => {
    const cfg = devConfig();
    const handle = createApiHandler(cfg);
    const body = JSON.stringify({ hero: { atk: 1234 } });
    await withServer((req, res) => { handle(req, res); }, async (call) => {
      expect((await call("/api/stat-locks", { method: "POST", headers: { "content-type": "application/json" }, body })).status).toBe(204);
    });
    expect(readFileSync(cfg.statLocks, "utf-8")).toBe(body);
    expect(readdirSync(dirname(cfg.statLocks)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("serves the dev update payload through the injected updater", async () => {
    const handle = createApiHandler(devConfig());
    await withServer((req, res) => { handle(req, res); }, async (call) => {
      expect(JSON.parse((await call("/api/update/status")).body)).toEqual({ state: "uptodate" });
    });
  });
});

describe("/api/capture/status — mtimes of every imported snapshot", () => {
  it("reports user_item, user_character, user_gift and user_archive; absent files are null", async () => {
    const cfg = devConfig();
    const out = cfg.captureOut;
    const stamp = (name: string, sec: number) => {
      writeFileSync(join(out, `${name}.json`), "{}");
      utimesSync(join(out, `${name}.json`), sec, sec);
    };
    stamp("user_item", 1_000);
    stamp("user_character", 2_000);
    stamp("user_gift", 3_000);
    stamp("lineups_pursuit", 4_000);
    writeFileSync(join(out, ".captured"), "x");
    const handle = createApiHandler(cfg);
    await withServer((req, res) => { handle(req, res); }, async (call) => {
      expect(JSON.parse((await call("/api/capture/status")).body)).toEqual({
        captured: true,
        userItemMtime: 1_000_000,
        mtimes: { user_item: 1_000_000, user_character: 2_000_000, user_gift: 3_000_000, user_archive: null, user_asset: null }, lineups: { lineups_singularity: null, lineups_pursuit: 4_000_000, lineups_world_boss: null, lineups_guild_raid: null, lineups_world_boss_ranking: null, lineups_world_boss_ranked: null }, rift: null,
      });
    });
  });

  it("folds the plugin's equip journal into user_item.json first, once", async () => {
    const cfg = devConfig();
    const out = cfg.captureOut;
    const file = join(out, "user_item.json");
    writeFileSync(file, JSON.stringify({ ItemList: [{ ItemUID: "6124885095", CharUID: "0" }, { ItemUID: "6036468941", CharUID: "6012124257" }] }));
    utimesSync(file, 1_000, 1_000);
    writeFileSync(join(out, "equip-events.ndjson"), JSON.stringify({
      seq: 1, at: "2026-10-22T08:00:00.0000000Z", path: "/item/equip",
      res: { CharUID: "6012124257", ToEquipUID: "6124885095", ToInvenUID: "6036468941", UnEquipCharUID: "0" },
    }) + "\n");
    const handle = createApiHandler(cfg);
    await withServer((req, res) => { handle(req, res); }, async (call) => {
      const first = JSON.parse((await call("/api/capture/status")).body) as { userItemMtime: number };
      expect(first.userItemMtime).not.toBe(1_000_000);
      expect(statSync(file).mtimeMs).toBe(first.userItemMtime);
      expect((JSON.parse(readFileSync(file, "utf-8")) as { ItemList: unknown[] }).ItemList).toEqual([
        { ItemUID: "6124885095", CharUID: "6012124257" },
        { ItemUID: "6036468941", CharUID: "0" },
      ]);
      // No new event: nothing rewritten.
      const second = JSON.parse((await call("/api/capture/status")).body) as { userItemMtime: number };
      expect(second.userItemMtime).toBe(first.userItemMtime);
    });
  });
});

describe("/api/capture/wipe — the capture folder's own entries", () => {
  it("removes the app's and the plugin's files and sub-folders, keeps the folder itself and a Syncthing marker", async () => {
    const cfg = devConfig();
    const out = cfg.captureOut;
    for (const f of ["user_item.json", "user_character.json", "seen-paths.log", ".captured", ".steam-plugin.json"]) {
      writeFileSync(join(out, f), "x");
    }
    mkdirSync(join(out, "_unknown"));
    writeFileSync(join(out, "_unknown", "a.json"), "{}");
    mkdirSync(join(out, ".stfolder"));
    const handle = createApiHandler(cfg);
    await withServer((req, res) => { if (!handle(req, res)) { res.statusCode = 404; res.end(); } }, async (call) => {
      const r = await call("/api/capture/wipe", { method: "POST" });
      expect(r.status).toBe(200);
      expect(JSON.parse(r.body).removed).toBe(6);
    });
    expect(existsSync(out)).toBe(true);
    expect(readdirSync(out)).toEqual([".stfolder"]);
  });
});

describe("origin guard (host:port) and JSON bodies on POST", () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const JSON_TYPE = { "content-type": "application/json" };

  it("refuses a page of another local port (Origin hostname loopback, port not ours) with a 403, logged once", async () => {
    const cfg = devConfig();
    writeFileSync(join(cfg.captureOut, "user_item.json"), "{}");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const handle = createApiHandler(cfg);
    await withServer((req, res) => { handle(req, res); }, async (call) => {
      for (const origin of ["http://localhost:3000", "http://127.0.0.1:3000", "http://localhost", "https://localhost:17891", "null"]) {
        const headers = { host: "localhost:17891", origin };
        const wipe = await call("/api/capture/wipe", { method: "POST", headers });
        expect(wipe.status).toBe(403);
        expect(wipe.body).toBe("forbidden: non-local origin");
        expect((await call("/api/capture/status", { headers })).status).toBe(403);
        expect((await call("/api/stat-locks", { method: "POST", headers: { ...headers, ...JSON_TYPE }, body: "{}" })).status).toBe(403);
      }
    });
    expect(existsSync(join(cfg.captureOut, "user_item.json"))).toBe(true);
    expect(existsSync(cfg.statLocks)).toBe(false);
    expect(warn.mock.calls.filter((c) => String(c[1]).includes("non-local Host/Origin"))).toHaveLength(1);
  });

  it("lets the renderer through: Origin with the same host:port as Host", async () => {
    const cfg = devConfig();
    const handle = createApiHandler(cfg);
    await withServer((req, res) => { handle(req, res); }, async (call) => {
      for (const [host, origin] of [["localhost:17891", "http://localhost:17891"], ["127.0.0.1:5173", "http://127.0.0.1:5173"]]) {
        expect((await call("/api/capture/status", { headers: { host: host!, origin: origin! } })).status).toBe(200);
        const r = await call("/api/stat-locks", { method: "POST", headers: { host: host!, origin: origin!, ...JSON_TYPE }, body: "{}" });
        expect(r.status).toBe(204);
      }
    });
  });

  it("keeps today's behaviour without an Origin (a local curl)", async () => {
    const cfg = devConfig();
    const handle = createApiHandler(cfg);
    await withServer((req, res) => { handle(req, res); }, async (call) => {
      expect((await call("/api/capture/status")).status).toBe(200);
      expect((await call("/api/stat-locks", { method: "POST", headers: JSON_TYPE, body: "{\"a\":1}" })).status).toBe(204);
      // A body-less POST needs no Content-Type (the renderer's buttons send none).
      expect((await call("/api/capture/wipe", { method: "POST" })).status).toBe(200);
    });
    expect(readFileSync(cfg.statLocks, "utf-8")).toBe('{"a":1}');
  });

  it("refuses a POST body that isn't declared JSON with a 415, before any write, logged once", async () => {
    const cfg = devConfig();
    const file = join(cfg.captureOut, "user_item.json");
    writeFileSync(file, '{"ItemList":["before"]}');
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const handle = createApiHandler(cfg);
    await withServer((req, res) => { handle(req, res); }, async (call) => {
      for (const headers of [{} as Record<string, string>, { "content-type": "text/plain" }, { "content-type": "application/x-www-form-urlencoded" }]) {
        for (const url of ["/api/stat-locks", "/api/captured/user-item", "/api/steam/uninstall"]) {
          const r = await call(url, { method: "POST", headers, body: '{"ItemList":["after"]}' });
          expect(r.status).toBe(415);
          expect(JSON.parse(r.body)).toEqual({ error: "Content-Type must be application/json" });
        }
      }
      // A charset parameter is still JSON.
      expect((await call("/api/stat-locks", { method: "POST", headers: { "content-type": "application/json; charset=utf-8" }, body: "{}" })).status).toBe(204);
    });
    expect(readFileSync(file, "utf-8")).toBe('{"ItemList":["before"]}');
    expect(warn.mock.calls.filter((c) => String(c[1]).includes("not application/json"))).toHaveLength(1);
  });
});

describe("/api/game-version — outerpedia's live game version, fetched server-side (renderer CSP)", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("answers { resVersion, at } from game-version.json and caches it 10 min", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ resVersion: "1.11.502" })));
    vi.stubGlobal("fetch", fetchMock);
    const handle = createApiHandler(devConfig());
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    await withServer((req, res) => { handle(req, res); }, async (call) => {
      const first = await call("/api/game-version");
      expect(first.status).toBe(200);
      expect(first.headers["content-type"]).toBe("application/json");
      expect(JSON.parse(first.body)).toEqual({ resVersion: "1.11.502", at: 1_000_000 });
      expect(fetchMock).toHaveBeenCalledWith(
        "https://raw.githubusercontent.com/Sevih/outerpedia/main/data/generated/game-version.json",
        expect.objectContaining({ cache: "no-cache" }),
      );
      now += 9 * 60 * 1000;
      expect(JSON.parse((await call("/api/game-version")).body)).toEqual({ resVersion: "1.11.502", at: 1_000_000 });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      now += 2 * 60 * 1000;
      await call("/api/game-version");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  it("answers resVersion null in a 200 on a network failure, an upstream error or a JSON without resVersion", async () => {
    for (const upstream of [
      async () => { throw new TypeError("fetch failed"); },
      async () => new Response("rate limited", { status: 429 }),
      async () => new Response(JSON.stringify({ version: "1.11.502" })),
      async () => new Response("not json"),
    ]) {
      vi.stubGlobal("fetch", vi.fn(upstream));
      const handle = createApiHandler(devConfig());
      await withServer((req, res) => { handle(req, res); }, async (call) => {
        const r = await call("/api/game-version");
        expect(r.status).toBe(200);
        expect(JSON.parse(r.body)).toEqual({ resVersion: null, at: null });
      });
    }
  });

  it("refuses a non-GET like its neighbours (JSON 404) and a non-local Host (403)", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ resVersion: "1.11.502" })));
    vi.stubGlobal("fetch", fetchMock);
    const handle = createApiHandler(devConfig());
    await withServer((req, res) => { handle(req, res); }, async (call) => {
      expect((await call("/api/game-version", { method: "POST" })).status).toBe(404);
      expect((await call("/api/game-version", { headers: { host: "evil.example" } })).status).toBe(403);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
