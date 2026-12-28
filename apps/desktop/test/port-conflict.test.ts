import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:net";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MessageBoxOptions } from "electron";
import { describe, expect, it, vi } from "vitest";
import { electronMock, electronUpdaterMock } from "./electron-mock.js";
import { portRefusedDialog, startOnPort } from "../src/port-conflict.js";

const userData = mkdtempSync(join(tmpdir(), "gs-port-"));
vi.mock("electron", () => electronMock(userData));
vi.mock("electron-updater", () => electronUpdaterMock());

const wait = async () => {};
const refused = (code: string) => Object.assign(new Error(`listen ${code}`), { code });
const close = (s: { close: Server["close"] }) => new Promise<void>((r) => s.close(() => r()));

describe("the app's port is refused", () => {
  it("a taken port: asks, asks again when Retry finds it still taken, and opens on the same port once it is free", async () => {
    const { startServer } = await import("../src/server.js");
    const squatter = createServer();
    await new Promise<void>((r) => squatter.listen(0, "127.0.0.1", r));
    const { port } = squatter.address() as AddressInfo;
    const asked: MessageBoxOptions[] = [];
    const started = await startOnPort({
      port, wait,
      start: () => startServer(port),
      ask: async (o) => { asked.push(o); if (asked.length === 2) await close(squatter); return 0; },
    });
    expect(asked.map((o) => o.message)).toEqual([`Another program uses port ${port}.`, `Another program uses port ${port}.`]);
    expect(started!.port).toBe(port);
    await close(started!.server);
  });

  it("Quit starts nothing", async () => {
    const start = vi.fn(async () => { throw refused("EACCES"); });
    const ask = vi.fn(async (_o: MessageBoxOptions) => 1);
    expect(await startOnPort({ port: 17891, wait, start, ask })).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0]![0].message).toBe("Windows keeps port 17891 for itself.");
  });

  it("a port freed at once (relaunch after an update) asks nothing", async () => {
    let n = 0;
    const ask = vi.fn(async () => 1);
    expect(await startOnPort({ port: 17891, wait, start: async () => { if (++n < 3) throw refused("EADDRINUSE"); return "up"; }, ask })).toBe("up");
    expect(ask).not.toHaveBeenCalled();
  });

  it("any other failure is thrown, not asked", async () => {
    const ask = vi.fn(async () => 0);
    await expect(startOnPort({ port: 17891, wait, start: async () => { throw new Error("disk"); }, ask })).rejects.toThrow("disk");
    expect(ask).not.toHaveBeenCalled();
  });

  it("closing the dialog is Quit", () => {
    const d = portRefusedDialog(17891, "EADDRINUSE");
    expect([d.buttons, d.cancelId]).toEqual([["Retry", "Quit"], 1]);
  });
});
