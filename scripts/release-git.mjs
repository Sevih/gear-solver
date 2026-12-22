/**
 * The git side of a release (scripts/release.mjs), apart so it can be tested.
 */
import { execFileSync } from "node:child_process";

/** How many commits `origin/<branch>` has that HEAD lacks, after a fetch (0
 *  for a branch origin doesn't have). data-sync.yml pushes to main every day:
 *  behind, the release's push would be refused — after the upload. Throws
 *  when origin can't be read. */
export function behindOrigin(cwd, branch) {
  const git = (...args) => execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
  git("fetch", "--quiet", "origin");
  try { git("rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`); } catch { return 0; }
  return Number(git("rev-list", "--count", `HEAD..refs/remotes/origin/${branch}`));
}

/** The commits `origin/<branch>` lacks that change a workflow (after
 *  `behindOrigin`'s fetch): GitHub refuses them from a token without the
 *  Workflows permission, which the release's doesn't have. */
export function unpushedWorkflowCommits(cwd, branch) {
  const out = execFileSync("git", ["log", "--format=%h", `refs/remotes/origin/${branch}..HEAD`, "--", ".github/workflows"], { cwd, stdio: ["ignore", "pipe", "pipe"] });
  return out.toString().split("\n").filter(Boolean);
}

/** What to type to finish a release whose files are already on GitHub.
 *  `committed`: the release commit was made before the failure. The rebase
 *  takes what origin got meanwhile; the tag follows the rebased commit. */
export function rescueCommands({ tag, branch, committed }) {
  return [
    ...(committed ? [] : [
      "git add apps/desktop/package.json data/derived docs/release-notes.md docs/changelog.md",
      `git commit -m "chore: release ${tag}"`,
    ]),
    `git pull --rebase origin ${branch}`,
    `git tag -f ${tag}`,
    `git push --follow-tags origin ${branch}`,
    `gh release edit ${tag} --draft=false --latest`,
  ];
}
