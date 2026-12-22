/**
 * The GitHub token of a release (scripts/release.mjs): one limited to this
 * repository, read from its file at the moment a command needs it and given to
 * that command alone. The checks and the builds run hundreds of npm packages:
 * none of them ever sees it. Apart so it can be tested.
 */
import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const TOKEN_FILE = join(homedir(), ".config", "gear-solver", "github-release-token");

/** Every variable gh, git's helper or electron-builder would take a token from. */
const TOKEN_VARS = ["GH_TOKEN", "GITHUB_TOKEN", "GITHUB_RELEASE_TOKEN"];

export const TOKEN_HINT = `Create a fine-grained token at https://github.com/settings/personal-access-tokens/new: only the repository
  Sevih/gear-solver, permission "Contents: Read and write", nothing else. Put it on one line in
  ${TOKEN_FILE}, readable by you alone (chmod 600).`;

/** Where the release's token comes from: its file, else the environment.
 *  `{ from, read }`, the file being read by `read` only; `{ error }` when there
 *  is none or the file is open to others (never passed over for the environment). */
export function findReleaseToken({ file = TOKEN_FILE, env = process.env, platform = process.platform } = {}) {
  const stat = statSync(file, { throwIfNoEntry: false });
  if (stat) {
    if (!stat.isFile()) return { error: `${file} is not a file` };
    // Windows has no such bits: the profile folder is the user's own.
    if (platform !== "win32" && (stat.mode & 0o077) !== 0) return { error: `${file} can be read by others: chmod 600 it` };
    if (stat.size === 0) return { error: `${file} is empty` };
    return {
      from: "file",
      read: () => {
        const token = readFileSync(file, "utf-8").trim();
        if (!/^\S+$/.test(token)) throw new Error(`${file} must hold the token alone, on one line`);
        return token;
      },
    };
  }
  const token = env.GH_TOKEN || env.GITHUB_TOKEN;
  return token ? { from: "environment", read: () => token } : { error: `No release token: ${file} doesn't exist and GH_TOKEN isn't set` };
}

/** `env` without any GitHub token. */
export function withoutToken(env) {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !TOKEN_VARS.includes(k.toUpperCase())));
}

/** `env` with `token` as the only GitHub token. */
export function withToken(env, token) {
  return { ...withoutToken(env), GH_TOKEN: token };
}

/** `git` options that make it ask gh, and gh alone, for github.com: gh answers
 *  with GH_TOKEN when it is set, not with its own login. The empty values drop
 *  the helpers the PC's configuration has. */
export const GIT_TOKEN_OPTIONS = [
  "credential.helper=",
  "credential.https://github.com.helper=",
  "credential.https://github.com.helper=!gh auth git-credential",
].map((v) => `-c "${v}"`).join(" ");
