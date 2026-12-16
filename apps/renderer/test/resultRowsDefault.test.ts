/** O2 (sevih, 16/12): 5 result rows by default; a height set by hand stays. */
import { describe, expect, it } from "vitest";
import { SETTINGS } from "../src/lib/settings.js";
import { RESULT_ROWS_RESET_KEY, resetOldResultRowsDefault } from "../src/lib/storage/resultRowsDefault.js";

function memStore(init: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(init));
  return {
    get length() { return m.size; }, clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); },
  };
}
const KEY = SETTINGS.resultRows.key;

describe("result rows: 5 by default", () => {
  it("the new default is 5", () => {
    expect(SETTINGS.resultRows.default).toBe(5);
  });

  it("a stored 12 (the old default every install wrote) becomes 5, once", () => {
    const s = memStore({ [KEY]: "12" });
    resetOldResultRowsDefault(s);
    expect(s.getItem(KEY)).toBe("5");
    s.setItem(KEY, "12"); // chosen afterwards
    resetOldResultRowsDefault(s);
    expect(s.getItem(KEY)).toBe("12");
  });

  it("a height set by hand stays; nothing stored stays nothing (the default applies)", () => {
    const hand = memStore({ [KEY]: "8" });
    resetOldResultRowsDefault(hand);
    expect(hand.getItem(KEY)).toBe("8");
    const fresh = memStore();
    resetOldResultRowsDefault(fresh);
    expect(fresh.getItem(KEY)).toBeNull();
    expect(fresh.getItem(RESULT_ROWS_RESET_KEY)).toBe("1");
  });
});
