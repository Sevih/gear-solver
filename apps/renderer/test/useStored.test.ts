// The lists and maps App holds from localStorage (hooks/useStored.ts): written
// at each change, read again after a backup import, a sync or a data patch.
import { beforeEach, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createStored, reloadOn, useStored } from "../src/hooks/useStored.js";
import { applyBackup } from "../src/lib/storage/transfer.js";
import { loadPresetHeroes, persistPresetHeroes } from "../src/lib/storage/presetHeroes.js";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: Storage }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: () => null,
    get length() { return store.size; },
  } as Storage;
});
const load = () => JSON.parse(store.get("k") ?? "[]") as string[];
function kept() {
  const writes: string[][] = [];
  const stored = createStored(load, (v) => { writes.push(v); store.set("k", JSON.stringify(v)); });
  let changes = 0;
  stored.subscribe(() => { changes++; });
  return { stored, writes, changes: () => changes };
}

it("reads once, writes at each change, nothing for the same reference", () => {
  store.set("k", '["a"]');
  const { stored, writes, changes } = kept();
  expect(stored.get()).toEqual(["a"]);
  expect(stored.get()).toBe(stored.get()); // useSyncExternalStore needs one reference
  stored.set((prev) => prev);
  expect([writes.length, changes()]).toEqual([0, 0]);
  stored.set((prev) => [...prev, "b"]);
  stored.set((prev) => [...prev, "c"]); // from the change before it, not from the last render
  expect(load()).toEqual(["a", "b", "c"]);
  stored.set([]);
  expect([writes.length, changes(), load()]).toEqual([3, 3, []]);
});

it("reads again on a signal without writing, and the next change starts from there", () => {
  const { stored, writes } = kept();
  let pruned = () => {};
  const off = reloadOn(stored, (l) => { pruned = l; return () => { pruned = () => {}; }; });
  store.set("k", '["patched"]');
  pruned();
  expect([stored.get(), writes]).toEqual([["patched"], []]);
  stored.set((prev) => [...prev, "mine"]);
  expect(load()).toEqual(["patched", "mine"]);
  off();
  store.set("k", '["later"]');
  pruned();
  expect(stored.get()).toEqual(["patched", "mine"]);
});

it("a backup import reaches the value held, and isn't undone by the next change", () => {
  const heroes = { referenceUid: "h", associatedUids: [] };
  const stored = createStored(loadPresetHeroes, persistPresetHeroes);
  const off = reloadOn(stored);
  applyBackup({ kind: "gear-solver-backup", version: 2, exportedAt: 0, "gs.presetHeroes": { 5: heroes } });
  expect(stored.get()).toEqual({ 5: heroes });
  stored.set((m) => ({ ...m, 6: heroes }));
  expect(loadPresetHeroes()).toEqual({ 5: heroes, 6: heroes });
  off();
});

it("the hook gives the stored value at the first render", () => {
  store.set("k", '["a","b"]');
  const Probe = () => createElement("i", null, useStored(load, () => {})[0].join("+"));
  expect(renderToStaticMarkup(createElement(Probe))).toBe("<i>a+b</i>");
});
