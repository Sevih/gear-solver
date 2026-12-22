/**
 * The way a player gets the next version: found → downloading → downloaded,
 * then "Install new version" (POST /api/update/install). One launch, told in
 * order — updater.ts keeps its state at module scope.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, it, vi } from "vitest";
import { electronMock } from "./electron-mock.js";
import { withServer } from "./http-harness.js";

// On Linux the updater only runs from an AppImage in a writable folder.
process.env["APPIMAGE"] = join(tmpdir(), "Gear.AppImage");

const fake = vi.hoisted(() => {
  const listeners = new Map<string, (arg?: unknown) => void>();
  const installs: unknown[][] = [];
  const autoUpdater = {
    autoDownload: false,
    on(event: string, fn: (arg?: unknown) => void) { listeners.set(event, fn); return autoUpdater; },
    checkForUpdates: async () => null,
    quitAndInstall: (...args: unknown[]) => { installs.push(args); },
  };
  return { autoUpdater, installs, emit: (event: string, arg?: unknown) => listeners.get(event)!(arg) };
});
const userData = mkdtempSync(join(tmpdir(), "gs-upd-"));
vi.mock("electron", () => {
  const mock = electronMock(userData);
  return { app: { ...mock.app, getVersion: () => "1.0.0" } };
});
vi.mock("electron-updater", () => ({ default: { autoUpdater: fake.autoUpdater }, autoUpdater: fake.autoUpdater }));

const { setupAutoUpdate } = await import("../src/updater.js");
const { handle } = await import("../src/server.js");
const status = () => withServer(handle, async (call) => {
  const { state, version, progress } = JSON.parse((await call("/api/update/status")).body) as Record<string, unknown>;
  return { state, version, progress };
});
const install = () => withServer(handle, async (call) => (await call("/api/update/install", { method: "POST" })).status);

beforeAll(() => { setupAutoUpdate(false); });

it("a new version is downloaded by itself, and can't be installed before the end", async () => {
  expect(fake.autoUpdater.autoDownload).toBe(true);
  expect(await install()).toBe(409);
  fake.emit("checking-for-update");
  fake.emit("update-available", { version: "1.1.0" });
  expect(await status()).toEqual({ state: "downloading", version: "1.1.0", progress: 0 });
  fake.emit("download-progress", { percent: 41.6 });
  expect(await status()).toEqual({ state: "downloading", version: "1.1.0", progress: 42 });
  expect(await install()).toBe(409);
  expect(fake.installs).toEqual([]);
});

it("once downloaded, Install quits, shows the installer and relaunches", async () => {
  fake.emit("update-downloaded", { version: "1.1.0" });
  expect(await status()).toEqual({ state: "downloaded", version: "1.1.0", progress: 100 });
  expect(await install()).toBe(204);
  await vi.waitFor(() => expect(fake.installs).toEqual([[false, true]]));
});
