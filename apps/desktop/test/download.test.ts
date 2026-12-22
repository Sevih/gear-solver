// The BepInEx download: verified, and never left hanging — a disk error or a
// stalled connection ends in an error, with no file left behind.
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { downloadVerified } from "../src/download.js";

const BODY = Buffer.alloc(300_000, "bepinex");
const SHA = createHash("sha256").update(BODY).digest("hex");
const dir = mkdtempSync(join(tmpdir(), "gs-dl-"));

let server: Server | null = null;
async function serve(on: RequestListener): Promise<string> {
  server = createServer(on);
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/b.zip`;
}
afterEach(async () => {
  server?.closeAllConnections();
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server = null;
});

const whole: RequestListener = (_req, res) => { res.setHeader("Content-Length", BODY.length); res.end(BODY); };

describe("downloadVerified", () => {
  it("writes the file and reports the progress", async () => {
    const out = join(dir, "ok.zip");
    const lines: string[] = [];
    await downloadVerified(await serve(whole), out, SHA, (l) => lines.push(l));
    expect(readFileSync(out).equals(BODY)).toBe(true);
    expect(lines.length).toBeGreaterThan(0);
  });

  it("a wrong checksum is refused and the file deleted", async () => {
    const out = join(dir, "bad.zip");
    await expect(downloadVerified(await serve(whole), out, "0".repeat(64), () => {}, "BepInEx download")).rejects.toThrow(/BepInEx download failed: checksum mismatch/);
    expect(existsSync(out)).toBe(false);
  });

  it("an HTTP error is said", async () => {
    await expect(downloadVerified(await serve((_q, r) => { r.statusCode = 503; r.end(); }), join(dir, "503.zip"), SHA, () => {})).rejects.toThrow("HTTP 503");
  });

  it("a file that can't be written ends in an error", async () => {
    const out = join(dir, "missing-folder", "x.zip");
    await expect(downloadVerified(await serve(whole), out, SHA, () => {})).rejects.toThrow(/ENOENT/);
  });

  it("a connection that stalls half-way ends in an error, with no file left", async () => {
    const out = join(dir, "stall.zip");
    const url = await serve((_q, res) => { res.setHeader("Content-Length", BODY.length); res.write(BODY.subarray(0, 1000)); });
    await expect(downloadVerified(url, out, SHA, () => {}, "download", 150)).rejects.toThrow(/nothing received/);
    expect(existsSync(out)).toBe(false);
  });

  it("a connection cut half-way ends in an error, with no file left", async () => {
    const out = join(dir, "cut.zip");
    const url = await serve((_q, res) => { res.setHeader("Content-Length", BODY.length); res.write(BODY.subarray(0, 1000)); setTimeout(() => res.destroy(), 30); });
    await expect(downloadVerified(url, out, SHA, () => {})).rejects.toThrow(/failed/);
    expect(existsSync(out)).toBe(false);
  });
});
