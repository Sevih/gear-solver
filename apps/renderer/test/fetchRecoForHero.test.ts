import { describe, expect, it } from "vitest";
import { fetchRecoForHero, fetchRecoTwice, passRecos, type RecoFetch } from "../src/lib/reco/fetchReco.js";

const OK: RecoFetch = { status: "ok", reco: { builds: { A: {} } } as never };

/** A fetcher whose answer arrives only when `release()` is called. */
function deferredFetcher() {
  let release!: () => void;
  const fetcher = () => new Promise<RecoFetch>((resolve) => { release = () => resolve(OK); });
  return { fetcher, release: () => release() };
}

describe("Get preset — hero switch during the fetch", () => {
  it("returns the reco when the hero is still selected", async () => {
    const { fetcher, release } = deferredFetcher();
    const p = fetchRecoForHero("A", 1, () => "A", fetcher);
    release();
    expect(await p).toBe(OK);
  });

  it("drops the reco when another hero got selected meanwhile", async () => {
    let current: string | null = "A";
    const { fetcher, release } = deferredFetcher();
    const p = fetchRecoForHero("A", 1, () => current, fetcher);
    current = "B"; // user picks hero B before the reco for A arrives
    release();
    expect(await p).toBeNull();
  });
});

describe("passRecos — a pass over the presets (R-610)", () => {
  it("offline: said once, and one try per preset after the first", async () => {
    let asked = 0, told = 0, up = false;
    const recoOf = passRecos(() => { told++; }, async () => { asked++; return up ? OK : { status: "error", message: "offline" }; });
    for (const id of [1, 2, 3]) expect((await recoOf(id)).status).toBe("error");
    expect([asked, told]).toEqual([4, 1]);
    up = true;
    expect(await recoOf(4)).toBe(OK);
    expect(told).toBe(1);
  });
});

describe("fetchRecoTwice — a preset's reco", () => {
  it("tries once more after a failed transport, not after an answer", async () => {
    const DOWN: RecoFetch = { status: "error", message: "HTTP 502" };
    const answers = (list: RecoFetch[]) => { let n = 0; return { fetcher: async () => list[n++]!, asked: () => n }; };
    const back = answers([DOWN, OK]);
    expect(await fetchRecoTwice(1, back.fetcher)).toBe(OK);
    const down = answers([DOWN, DOWN, OK]);
    expect(await fetchRecoTwice(1, down.fetcher)).toBe(DOWN);
    const none = answers([{ status: "none" }, OK]);
    expect((await fetchRecoTwice(1, none.fetcher)).status).toBe("none");
    expect(none.asked()).toBe(1);
  });
});
