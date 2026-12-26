/** Type declarations for release-git.mjs (imported by the tests). */
export function behindOrigin(cwd: string, branch: string): number;
export function unpushedWorkflowCommits(cwd: string): string[];
export const RELEASE_FILES: string[];
export function lockfileWithVersion(text: string, version: string): string;
export function rescueCommands(release: { tag: string; branch: string; committed: boolean }): string[];
