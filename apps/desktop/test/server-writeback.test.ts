import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { electronMock, electronUpdaterMock } from "./electron-mock.js";
import { withServer } from "./http-harness.js";

const userData = mkdtempSync(join(tmpdir(), "gs-wb-"));
vi.mock("electron", () => electronMock(userData));
vi.mock("electron-updater", () => electronUpdaterMock());

// The Steam plugin's liveness is a process probe (tasklist + heartbeat) —
// driven from the test instead.
const steam = vi.hoisted(() => ({ live: false, broken: false }));
vi.mock("../src/steam-capture.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/steam-capture.js")>()),
  steamPluginLive: async () => steam.live,
  steamPluginCapturing: async () => steam.live && !steam.broken,
}));

const ORIGINAL = '{"ItemList":["before"]}';
const EDITED = '{"ItemList":["after"]}';

async function setup() {
  const { CAPTURE_OUT } = await import("../src/paths.js");
  const { handle } = await import("../src/server.js");
  mkdirSync(CAPTURE_OUT, { recursive: true });
  const file = join(CAPTURE_OUT, "user_item.json");
  writeFileSync(file, ORIGINAL);
  return { handle, file };
}

beforeEach(() => { steam.live = false; steam.broken = false; });

describe("POST /api/captured/user-item vs the Steam source", () => {
  it("is refused while the Steam plugin is live (the next lobby would overwrite it), and says in-game moves are followed", async () => {
    const { handle, file } = await setup();
    steam.live = true;
    await withServer(handle, async (call) => {
      const r = await call("/api/captured/user-item", { method: "POST", headers: { "content-type": "application/json" }, body: EDITED });
      expect(r.status).toBe(409);
      expect(JSON.parse(r.body).error).toBe("The game is open: the app now follows in-game moves by itself; close it to apply a local-only edit");
    });
    expect(readFileSync(file, "utf-8")).toBe(ORIGINAL);
  });

  it("is written when a game update broke the capture: nothing will overwrite it", async () => {
    const { handle, file } = await setup();
    steam.live = steam.broken = true;
    await withServer(handle, async (call) => {
      const r = await call("/api/captured/user-item", { method: "POST", headers: { "content-type": "application/json" }, body: EDITED });
      expect(r.status).toBe(204);
    });
    expect(readFileSync(file, "utf-8")).toBe(EDITED);
  });

  it("is written when no capture source is live", async () => {
    const { handle, file } = await setup();
    await withServer(handle, async (call) => {
      const r = await call("/api/captured/user-item", { method: "POST", headers: { "content-type": "application/json" }, body: EDITED });
      expect(r.status).toBe(204);
    });
    expect(readFileSync(file, "utf-8")).toBe(EDITED);
  });
});

describe("POST /api/captured/user-item vs the last in-game moves", () => {
  it("folds them first, refuses an edit computed before them, and never replays them over the next one", async () => {
    const { handle, file } = await setup();
    const item = (uid: string, charUid: string) => ({ ItemUID: uid, ItemID: 1, CharUID: charUid });
    const holderOf = (body: string) => (JSON.parse(body) as { ItemList: { ItemUID: string; CharUID: string }[] }).ItemList.map((i) => i.CharUID);
    writeFileSync(file, JSON.stringify({ ItemList: [item("9", "100")] }));
    const post = (call: Parameters<Parameters<typeof withServer>[1]>[0], etag: string, charUid: string) => call("/api/captured/user-item", {
      method: "POST", headers: { "content-type": "application/json", "if-match": etag }, body: JSON.stringify({ ItemList: [item("9", charUid)] }),
    });
    await withServer(handle, async (call) => {
      const before = await call("/captured/user_item.json");
      // The last move of the session, journaled, not folded yet: 9 goes to 200.
      writeFileSync(join(file, "..", "equip-events.ndjson"), `${JSON.stringify({ seq: 1, path: "/item/equip", res: { CharUID: "200", UnEquipCharUID: "100", ToEquipUID: "9", ToInvenUID: "0" } })}\n`);
      expect((await post(call, String(before.headers.etag), "300")).status).toBe(412);
      const after = await call("/captured/user_item.json");
      expect(holderOf(after.body)).toEqual(["200"]);
      expect((await post(call, String(after.headers.etag), "300")).status).toBe(204);
      await call("/api/capture/status");
      expect(holderOf(readFileSync(file, "utf-8"))).toEqual(["300"]);
    });
  });
});

describe("POST /api/capture/wipe vs the Steam source", () => {
  it("is refused while the Steam plugin is live (it would refill the folder behind the wipe)", async () => {
    const { handle, file } = await setup();
    const heartbeat = join(file, "..", ".steam-plugin.json");
    writeFileSync(heartbeat, '{"pid":4242}');
    steam.live = true;
    await withServer(handle, async (call) => {
      const r = await call("/api/capture/wipe", { method: "POST" });
      expect(r.status).toBe(409);
      expect(JSON.parse(r.body).error).toMatch(/steam/i);
    });
    expect(readFileSync(file, "utf-8")).toBe(ORIGINAL);
    expect(readFileSync(heartbeat, "utf-8")).toBe('{"pid":4242}');
  });

  it("empties the folder when no capture source is live", async () => {
    const { handle, file } = await setup();
    await withServer(handle, async (call) => {
      const r = await call("/api/capture/wipe", { method: "POST" });
      expect(r.status).toBe(200);
    });
    expect(readdirSync(join(file, ".."))).toEqual([]);
  });
});

describe("POST /api/capture/import (files the player picked)", () => {
  const post = (call: Parameters<Parameters<typeof withServer>[1]>[0], body: unknown) =>
    call("/api/capture/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const ITEMS = { ItemList: [{ ItemUID: "9", ItemID: 1, CharUID: "100" }] };
  const CHARS = { CharList: [{ CharUID: "100", CharID: 1 }] };
  async function empty() {
    const { handle, file } = await setup();
    for (const f of readdirSync(join(file, ".."))) rmSync(join(file, "..", f), { recursive: true });
    return { handle, file, dir: join(file, "..") };
  }

  it("becomes the capture, and an earlier session's moves aren't replayed over it", async () => {
    const { handle, file, dir } = await empty();
    writeFileSync(join(dir, "equip-events.ndjson"), `${JSON.stringify({ seq: 1, path: "/item/equip", res: { CharUID: "200", UnEquipCharUID: "100", ToEquipUID: "9", ToInvenUID: "0" } })}\n`);
    await withServer(handle, async (call) => {
      expect((await post(call, { userItem: ITEMS, userChar: CHARS })).status).toBe(204);
      const status = JSON.parse((await call("/api/capture/status")).body) as { captured: boolean };
      expect(status.captured).toBe(true);
    });
    expect(JSON.parse(readFileSync(file, "utf-8"))).toEqual(ITEMS);
    expect(JSON.parse(readFileSync(join(dir, "user_character.json"), "utf-8"))).toEqual(CHARS);
  });

  it("never replaces what was captured: the inventory, or the heroes", async () => {
    const { handle, file } = await setup();
    await withServer(handle, async (call) => { expect((await post(call, { userItem: ITEMS })).status).toBe(409); });
    expect(readFileSync(file, "utf-8")).toBe(ORIGINAL);
    const { dir } = await empty();
    writeFileSync(join(dir, "user_character.json"), '{"CharList":["captured"]}');
    await withServer(handle, async (call) => { expect((await post(call, { userItem: ITEMS, userChar: CHARS })).status).toBe(409); });
    expect(readdirSync(dir)).toEqual(["user_character.json"]);
    expect(readFileSync(join(dir, "user_character.json"), "utf-8")).toBe('{"CharList":["captured"]}');
  });

  it("is refused while the plugin is live, and for files of another shape", async () => {
    const { handle, dir } = await empty();
    await withServer(handle, async (call) => {
      expect((await post(call, { userItem: { ItemList: {} } })).status).toBe(400);
      expect((await post(call, { userItem: ITEMS, userChar: {} })).status).toBe(400);
      steam.live = true;
      expect((await post(call, { userItem: ITEMS })).status).toBe(409);
    });
    expect(readdirSync(dir)).toEqual([]);
  });
});
