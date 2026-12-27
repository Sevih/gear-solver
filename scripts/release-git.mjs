/**
 * The git side of a release (scripts/release.mjs), apart so it can be tested.
 */
import { execFileSync } from "node:child_process";
import { withoutToken } from "./release-token.mjs";

/** A git reading, without the GitHub token the terminal may hold. */
const gitRead = (cwd, ...args) =>
  execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"], env: withoutToken(process.env) }).toString().trim();

/** How many commits `origin/<branch>` has that HEAD lacks, after a fetch (0
 *  for a branch origin doesn't have). data-sync.yml pushes to main every day:
 *  behind, the release's push would be refused — after the upload. Throws
 *  when origin can't be read. */
export function behindOrigin(cwd, branch) {
  const git = (...args) => gitRead(cwd, ...args);
  git("fetch", "--quiet", "origin");
  try { git("rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`); } catch { return 0; }
  return Number(git("rev-list", "--count", `HEAD..refs/remotes/origin/${branch}`));
}

/** The commits origin has on no branch that change a workflow (after
 *  `behindOrigin`'s fetch): GitHub refuses them from a token without the
 *  Workflows permission, which the release's doesn't have. */
export function unpushedWorkflowCommits(cwd) {
  return gitRead(cwd, "log", "--format=%h", "HEAD", "--not", "--remotes=origin", "--", ".github/workflows").split("\n").filter(Boolean);
}

/** What a release commits: the version (lockfile too), both journals and all that
 *  `data/sync.mjs` rewrites. */
export const RELEASE_FILES = ["apps/desktop/package.json", "package-lock.json", "apps/desktop/src/game-client.json", "data/derived", "docs/release-notes.md", "docs/changelog.md"];

/** package-lock.json's text with the desktop app at `version`, that one line
 *  changed. Left behind, the next `npm install` rewrites it and the release
 *  after that refuses the dirty tree (R-504). */
export function lockfileWithVersion(text, version) {
  const line = /("apps\/desktop": \{\s*"name": "[^"]*",\s*"version": ")[^"]*(?=")/;
  if (!line.test(text)) throw new Error("package-lock.json has no version for apps/desktop");
  return text.replace(line, (_, before) => before + version);
}

/** The release's notes, written before the push and named by `rescueCommands`;
 *  ignored by git, removed once posted. */
export const NOTES_FILE = ".release-notes.tmp.md";

/** What to type to finish a release whose files are already on GitHub.
 *  `committed`: the release commit was made before the failure. The rebase
 *  takes what origin got meanwhile; the tag follows the rebased commit, and is
 *  annotated: `--follow-tags` leaves a lightweight one behind. */
export function rescueCommands({ tag, branch, committed }) {
  return [
    ...(committed ? [] : [
      `git add ${RELEASE_FILES.join(" ")}`,
      `git commit -m "chore: release ${tag}"`,
    ]),
    `git pull --rebase origin ${branch}`,
    `git tag -f -a ${tag} -m ${tag}`,
    `git push --follow-tags origin ${branch}`,
    `gh release edit ${tag} --draft=false --latest --notes-file ${NOTES_FILE}`,
  ];
}
