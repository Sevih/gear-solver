// A solve that searches again for the Mins says so in the footer (R-528).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { FilterFooter } from "../src/screens/builder/FilterFooter.js";
import { RETRY_TEXT, createSolveCountsStore } from "../src/screens/builder/solveCounts.js";

it("the footer tells the search running again, while it runs", () => {
  const progress = createSolveCountsStore();
  let ticks = 0;
  progress.subscribe(() => { ticks++; });
  const html = (solving: boolean) => renderToStaticMarkup(createElement(FilterFooter, {
    progress, poolSizes: null, resultCount: 0, solving, workerCount: 1, durationMs: null, debugInfo: null,
  }));
  progress.set({ permutations: 5, searched: 0 });
  expect(html(true)).not.toContain(RETRY_TEXT);
  // Same counts: the word alone is news.
  progress.set({ permutations: 5, searched: 0, retry: true });
  expect(ticks).toBe(2);
  expect(html(true)).toContain(RETRY_TEXT);
  expect(html(false)).not.toContain(RETRY_TEXT);
});
