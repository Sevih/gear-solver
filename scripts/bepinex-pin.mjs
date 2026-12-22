/**
 * The BepInEx release the app downloads and puts in the player's game: the
 * `bepinex` block of apps/desktop/src/game-client.json. The rest of that file
 * follows outerpedia (`data/sync.mjs`); this block doesn't, or a change of its
 * URL and SHA-256 over there would reach players unseen. Another release is
 * taken by hand: checked on BepInEx's own page, then written in game-client.json
 * and in apps/desktop/test/game-client.test.ts.
 */

const BLOCK = /"bepinex":\s*\{[^{}]*\}/g;
const FIELDS = ["version", "asset", "url", "sha256"];

/** Whether two parsed game-client.json name the same BepInEx release. */
export function sameBepinex(a, b) {
  const keys = new Set([...FIELDS, ...Object.keys(a?.bepinex ?? {}), ...Object.keys(b?.bepinex ?? {})]);
  return [...keys].every((k) => a?.bepinex?.[k] === b?.bepinex?.[k]);
}

/** outerpedia's file (`theirs`) with this repository's `bepinex` block
 *  (`ours`), both as text: `{ text, same }`. The rest stays byte for byte.
 *  Throws when a file doesn't hold the block once, as a flat object. */
export function keepBepinex(theirs, ours) {
  const [t, o] = [JSON.parse(theirs), JSON.parse(ours)];
  if (sameBepinex(t, o)) return { text: theirs, same: true };
  const blocks = [theirs.match(BLOCK), ours.match(BLOCK)];
  if (blocks.some((b) => b?.length !== 1)) throw new Error("game-client.json: no readable bepinex block");
  const text = theirs.replace(BLOCK, () => blocks[1][0]);
  if (!sameBepinex(JSON.parse(text), o)) throw new Error("game-client.json: couldn't keep this repository's bepinex block");
  return { text, same: false };
}
