import { afterEach, describe, expect, it, vi } from "vitest";
import { offlineNotice, waitForStartupSync } from "../src/lib/startupSync.js";

afterEach(() => { vi.unstubAllGlobals(); });
const noSleep = async () => {};

describe("waitForStartupSync", () => {
  it("polls while pending and returns the settled result", async () => {
    const states = [
      { phase: "pending", result: null },
      { phase: "pending", result: null },
      { phase: "done", result: { status: "synced", message: "synced 19 tables @ abc1234" } },
    ];
    const f = vi.fn(async () => Response.json(states.shift()));
    vi.stubGlobal("fetch", f);
    expect(await waitForStartupSync({ sleep: noSleep })).toEqual({ status: "synced", message: "synced 19 tables @ abc1234" });
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("returns null without the endpoint (older backend)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not found", { status: 404 })));
    expect(await waitForStartupSync({ sleep: noSleep })).toBeNull();
  });

  it("gives up after maxPolls", async () => {
    const f = vi.fn(async () => Response.json({ phase: "pending", result: null }));
    vi.stubGlobal("fetch", f);
    expect(await waitForStartupSync({ sleep: noSleep, maxPolls: 4 })).toBeNull();
    expect(f).toHaveBeenCalledTimes(4);
  });
});

describe("offlineNotice", () => {
  const offline = { status: "offline", message: "offline — using cached game data", noNetwork: true } as const;
  /** The window's sessionStorage: a new one is a new launch. */
  const launch = () => {
    const kept = new Map<string, string>();
    return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } };
  };

  it("says it once per launch, a reload of the window included", () => {
    const first = launch();
    expect(offlineNotice(offline, false, first)).toBe("Offline: using the game data already on this PC");
    expect(offlineNotice(offline, false, first)).toBeNull();
    expect(offlineNotice(offline, false, launch())).not.toBeNull();
  });

  it("says nothing when the sync worked, or failed with a network there", () => {
    const results = [
      { status: "synced", message: "synced 22 tables" },
      { status: "fresh", message: "data up to date" },
      { status: "offline", message: "offline — using cached game data" }, // GitHub refused: rate limit
      { status: "unavailable", message: "offline and no cached game data" },
      { status: "error", message: "download failed" },
    ] as const;
    for (const r of results) expect(offlineNotice(r, false, launch())).toBeNull();
  });

  it("leaves the user's own Sync to its message", () => {
    expect(offlineNotice(offline, true, launch())).toBeNull();
  });

  it("still says it when the storage is refused", () => {
    const refused = { getItem: () => { throw new Error("denied"); }, setItem: () => {} };
    expect(offlineNotice(offline, false, refused)).not.toBeNull();
  });
});
