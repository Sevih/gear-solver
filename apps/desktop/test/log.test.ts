// The packaged app's log file: both kinds of line, whatever GS_DEBUG says,
// two files at most, and never an error for whoever logs.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dlog, dwarn, logToFile } from "../src/log.js";

beforeEach(() => { vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { logToFile(null); vi.restoreAllMocks(); });
const fresh = () => join(mkdtempSync(join(tmpdir(), "gs-log-")), "logs");

describe("logToFile", () => {
  it("writes warnings and info lines, one per entry, errors with their stack", () => {
    const dir = fresh();
    logToFile(dir);
    dlog("server", "app ready");
    dwarn("capture", "wipe failed:", new Error("EBUSY"));
    const text = readFileSync(join(dir, "main.log"), "utf-8");
    expect(text).toMatch(/^\d{4}-\S+Z info \[server\] app ready\n/);
    expect(text).toMatch(/warn \[capture\] wipe failed: Error: EBUSY\n\s+at /);
  });

  it("stays within two files", () => {
    const dir = fresh();
    logToFile(dir, 1000);
    for (let i = 0; i < 200; i++) dlog("server", `line ${i}`);
    expect(readdirSync(dir).sort()).toEqual(["main.log", "main.old.log"]);
    for (const f of readdirSync(dir)) expect(statSync(join(dir, f)).size).toBeLessThan(1100);
    expect(readFileSync(join(dir, "main.log"), "utf-8")).toContain("line 199");
  });

  it("goes on when the folder is deleted while the app runs", () => {
    const dir = fresh();
    logToFile(dir);
    dlog("server", "before");
    rmSync(dir, { recursive: true });
    dlog("server", "after");
    expect(readFileSync(join(dir, "main.log"), "utf-8")).toMatch(/after\n$/);
  });

  it("a folder that can't be written doesn't throw, and nothing is written before it is set", () => {
    const file = join(mkdtempSync(join(tmpdir(), "gs-log-")), "a-file");
    dwarn("server", "before");
    writeFileSync(file, "");
    logToFile(file);
    expect(() => dwarn("server", "lost")).not.toThrow();
    expect(existsSync(join(file, "main.log"))).toBe(false);
  });
});
