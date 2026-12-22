// A local edit is written against the snapshot it was computed on: when the
// server folded in-game moves meanwhile (412), it is computed again.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameData } from "@gear-solver/core";
import { equipPieces } from "../src/equip.js";

const game = {} as GameData;
const snapshot = (extra: string) => ({ ItemList: [{ ItemUID: "9", CharUID: "100" }, { ItemUID: extra, CharUID: "0" }] });

afterEach(() => { vi.unstubAllGlobals(); });

/** A server whose snapshot moves `moves` times under the client. */
function stub(moves: number) {
  let version = 0;
  const posts: { etag: string | undefined; body: ReturnType<typeof snapshot> }[] = [];
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (!init) return new Response(JSON.stringify(snapshot(`v${version}`)), { headers: { ETag: `W/"${version}"` } });
    const etag = (init.headers as Record<string, string>)["If-Match"];
    posts.push({ etag, body: JSON.parse(String(init.body)) as ReturnType<typeof snapshot> });
    if (version < moves) version++;
    return new Response(null, { status: etag === `W/"${version}"` ? 204 : 412 });
  });
  return posts;
}

describe("equipPieces on a snapshot that changed meanwhile", () => {
  it("reads the new snapshot and writes the edit on it", async () => {
    const posts = stub(1);
    expect(await equipPieces(game, [], "100", ["9"])).toBe("ok");
    expect(posts.map((p) => p.etag)).toEqual(['W/"0"', 'W/"1"']);
    expect(posts[1]!.body.ItemList).toEqual([{ ItemUID: "9", CharUID: "0" }, { ItemUID: "v1", CharUID: "0" }]);
  });

  it("gives up after a few tries", async () => {
    const posts = stub(99);
    expect(await equipPieces(game, [], "100", ["9"])).toBe("failed");
    expect(posts).toHaveLength(3);
  });
});
