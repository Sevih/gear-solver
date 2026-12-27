// A captured lineup file that can't be read is tried again (R-513): its date may
// not move any more.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readCaptured } from "../src/hooks/useLineups.js";

const answers: Array<() => Promise<Response>> = [];
const fetched = vi.fn(() => answers.shift()!());
const good = () => Promise.resolve(new Response('{"a":1}'));
const torn = () => Promise.resolve(new Response('{"a":'));
const missing = () => Promise.resolve(new Response("", { status: 404 }));
const down = () => Promise.reject(new Error("down"));

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("fetch", fetched); fetched.mockClear(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); answers.length = 0; });

describe("readCaptured", () => {
  const read = async (list: typeof answers, wanted = () => true) => {
    answers.push(...list);
    const got: unknown[] = [];
    await readCaptured("lineups_pursuit", wanted, (j) => got.push(j));
    await vi.advanceTimersByTimeAsync(60_000);
    return { got, calls: fetched.mock.calls.length };
  };

  it("reads once when it can, again after a torn, missing or unreachable file, three times at most", async () => {
    expect(await read([good])).toEqual({ got: [{ a: 1 }], calls: 1 });
    fetched.mockClear();
    expect(await read([torn, down, good])).toEqual({ got: [{ a: 1 }], calls: 3 });
    fetched.mockClear();
    expect(await read([missing, missing, missing, good])).toEqual({ got: [], calls: 3 });
  });

  it("stops when the file read is no longer wanted", async () => {
    let wanted = true;
    expect(await read([() => { wanted = false; return torn(); }, good], () => wanted)).toEqual({ got: [], calls: 1 });
  });
});
