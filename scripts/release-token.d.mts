/** Type declarations for release-token.mjs (imported by the tests). */
export const TOKEN_FILE: string;
export const TOKEN_HINT: string;
export const GIT_TOKEN_OPTIONS: string;
export type ReleaseToken = { from: "file" | "environment"; read: () => string; error?: undefined } | { error: string };
export function findReleaseToken(o?: { file?: string; env?: Record<string, string | undefined>; platform?: string }): ReleaseToken;
export function withoutToken(env: Record<string, string | undefined>): Record<string, string | undefined>;
export function withToken(env: Record<string, string | undefined>, token: string): Record<string, string | undefined>;
