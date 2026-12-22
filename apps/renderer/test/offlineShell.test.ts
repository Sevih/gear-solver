/// <reference types="node" />
// The first paint waits for no other server: Google Fonts hanging left the
// window empty for 30 s. The document and its stylesheet name no outside URL,
// and the fonts they use come with the app.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

describe("renderer shell", () => {
  it("loads nothing from outside", () => {
    for (const f of ["index.html", "src/theme.css"]) expect(read(f)).not.toMatch(/(?:src|href)="https?:|url\(["']?https?:|@import ["']https?:/);
  });

  it("the font families of the theme are the ones the packages declare", () => {
    const require = createRequire(import.meta.url);
    for (const [pkg, family] of [["geist", "Geist Variable"], ["geist-mono", "Geist Mono Variable"]] as const) {
      const css = readFileSync(require.resolve(`@fontsource-variable/${pkg}/index.css`), "utf8");
      expect(css).toContain(`font-family: '${family}'`);
      expect(read("src/theme.css")).toContain(`"${family}"`);
      expect(read("src/theme.css")).toContain(`@import "@fontsource-variable/${pkg}"`);
    }
    expect(existsSync(new URL("../public/licenses/geist-OFL.txt", import.meta.url))).toBe(true);
  });
});
