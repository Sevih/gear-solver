// The release's GitHub token (scripts/release-token.mjs): its file first, never
// one open to others, and only in the commands that talk to GitHub.
import { execSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findReleaseToken, GIT_TOKEN_OPTIONS, withoutToken, withToken } from "../../../scripts/release-token.mjs";

const tokenFile = (text: string, mode = 0o600) => {
  const file = join(mkdtempSync(join(tmpdir(), "gs-token-")), "github-release-token");
  writeFileSync(file, text);
  chmodSync(file, mode);
  return file;
};
const read = (t: ReturnType<typeof findReleaseToken>) => { if (t.error !== undefined) throw new Error(t.error); return t.read(); };

describe("findReleaseToken", () => {
  it("takes the file over the environment, read when asked", () => {
    const file = tokenFile("first\n");
    const t = findReleaseToken({ file, env: { GH_TOKEN: "env" } });
    writeFileSync(file, "second\n");
    expect(t).toMatchObject({ from: "file" });
    expect(read(t)).toBe("second");
  });

  it("falls back on the environment, else says what is missing", () => {
    const file = join(tmpdir(), "gs-no-such-token");
    expect(read(findReleaseToken({ file, env: { GH_TOKEN: "env" } }))).toBe("env");
    expect(findReleaseToken({ file, env: {} }).error).toContain("No release token");
  });

  it("refuses a file others can read, even with a token in the environment; Windows has no such bits", () => {
    const file = tokenFile("t", 0o640);
    if (process.platform !== "win32") expect(findReleaseToken({ file, env: { GH_TOKEN: "env" }, platform: "linux" }).error).toContain("chmod 600");
    expect(read(findReleaseToken({ file, env: {}, platform: "win32" }))).toBe("t");
  });

  it("refuses an empty file, or more than a token in it", () => {
    expect(findReleaseToken({ file: tokenFile(""), env: {} }).error).toContain("empty");
    expect(() => read(findReleaseToken({ file: tokenFile("a\nb\n"), env: {} }))).toThrow(/one line/);
  });
});

describe("who gets it", () => {
  it("one variable for the commands that need it, none for the others", () => {
    const env = { PATH: "p", GH_TOKEN: "a", GITHUB_TOKEN: "b", GITHUB_RELEASE_TOKEN: "c" };
    expect(withoutToken(env)).toEqual({ PATH: "p" });
    expect(withToken(env, "t")).toEqual({ PATH: "p", GH_TOKEN: "t" });
  });

  it("release.mjs: the upload, the push and gh release, nothing else", () => {
    const src = readFileSync(new URL("../../../scripts/release.mjs", import.meta.url), "utf-8");
    const given = src.split("\n").filter((l) => /\brun(Silent)?\(.*withGitHub\(\)/.test(l)).map((l) => /`?(gh release \w+|git \$\{GIT_TOKEN_OPTIONS\} push|npm run dist)/.exec(l)?.[1]);
    expect(given).toEqual(["gh release view", "npm run dist", "git ${GIT_TOKEN_OPTIONS} push", "gh release edit", "gh release edit"]);
    expect(src.match(/env: BARE_ENV/g)).toHaveLength(2);
  });

  const hasGh = (() => { try { execSync("gh --version", { stdio: "ignore" }); return true; } catch { return false; } })();
  it.skipIf(!hasGh)("git asks gh, which answers with this token", () => {
    const out = execSync(`git ${GIT_TOKEN_OPTIONS} credential fill`, {
      input: "protocol=https\nhost=github.com\n\n", env: { ...withToken(process.env, "fake-token"), GIT_TERMINAL_PROMPT: "0" } as NodeJS.ProcessEnv,
    }).toString();
    expect(out).toContain("password=fake-token\n");
  });
});
