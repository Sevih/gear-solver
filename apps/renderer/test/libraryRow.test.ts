// A saved build or filter set: the ✕ asks for a second click (`useConfirmClick`)
// and shows on keyboard focus. Rendered server-side, unarmed.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LibraryRow } from "../src/screens/builder/RightSidebar.js";

describe("LibraryRow", () => {
  it("names what it deletes and shows on focus", () => {
    const html = renderToStaticMarkup(createElement(LibraryRow, { title: "Speed build", subtitle: "now", onClick: () => {}, onDelete: () => {} }));
    expect(html).toContain('aria-label="Delete Speed build"');
    expect(html).toContain("focus-visible:opacity-100");
  });

  it("never deletes on the first click", () => {
    const src = readFileSync(new URL("../src/screens/builder/RightSidebar.tsx", import.meta.url), "utf8");
    expect(src).toContain("onClick={() => confirmClick(onDelete)}");
    expect(src).not.toContain("onClick={onDelete}");
  });
});
