import { spawn } from "node:child_process";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Writable } from "node:stream";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { serveStatic } from "../src/api-handler.js";
import { writeAtomic } from "../src/atomic-write.js";

const tmpFiles = (dir: string) => readdirSync(dir).filter((f) => f.endsWith(".tmp"));

describe("writeAtomic", () => {
  it("creates the folder and writes the whole file, leaving no temp file", () => {
    const root = mkdtempSync(join(tmpdir(), "gs-atomic-"));
    const file = join(root, "a", "b", "state.json");
    const body = JSON.stringify({ items: Array.from({ length: 5000 }, (_, i) => i) });
    writeAtomic(file, body);
    expect(readFileSync(file, "utf-8")).toBe(body);
    expect(tmpFiles(join(root, "a", "b"))).toEqual([]);
  });

  it("replaces an existing file, bytes included", () => {
    const root = mkdtempSync(join(tmpdir(), "gs-atomic-"));
    const file = join(root, "img.webp");
    writeFileSync(file, "old");
    writeAtomic(file, Buffer.from([1, 2, 3]));
    expect([...readFileSync(file)]).toEqual([1, 2, 3]);
    expect(tmpFiles(root)).toEqual([]);
  });

  it("waits out a reader holding the file for a moment", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "gs-atomic-")), "user_item.json");
    writeFileSync(file, "old");
    const reader = spawn(process.execPath, ["-e", "require('fs').openSync(process.argv[1]);console.log('open');setTimeout(()=>process.exit(),60)", file]);
    await new Promise((r) => reader.stdout.once("data", r));
    writeAtomic(file, "new");
    expect(readFileSync(file, "utf-8")).toBe("new");
  });

  it("is never refused by the app serving that file to a slow page", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "gs-atomic-")), "user_item.json");
    writeFileSync(file, "x".repeat(1_000_000));
    // A page that takes nothing in.
    const res = Object.assign(new Writable({ write: () => {} }), { setHeader: () => {}, removeHeader: () => {}, statusCode: 200, headersSent: false });
    serveStatic({ headers: {} } as IncomingMessage, res as unknown as ServerResponse, file, "etag");
    await new Promise((r) => setTimeout(r, 50));
    writeAtomic(file, "new");
    expect(readFileSync(file, "utf-8")).toBe("new");
  });

  it("throws and removes its temp file when the rename fails", () => {
    const root = mkdtempSync(join(tmpdir(), "gs-atomic-"));
    const target = join(root, "taken");
    mkdirSync(join(target, "child"), { recursive: true }); // a non-empty folder can't be renamed over
    expect(() => writeAtomic(target, "x")).toThrow();
    expect(tmpFiles(root)).toEqual([]);
  });
});
