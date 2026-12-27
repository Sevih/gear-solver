/**
 * The one way the app writes what the player made to localStorage. A refused
 * write (storage full or locked) never throws, but it is told: without a word,
 * a saved build or a Worklist would look kept and be gone at the next launch.
 */
const listeners = new Set<() => void>();
let failing = false;

/** Said once per run of failures, by App. */
export const SAVE_FAILED = "Couldn't save your last change: the app's storage is full or locked. It stays until you close the app. Free some disk space, or export a backup from Settings.";

/** Run `listener` at the first write refused after a good one. Returns the unsubscribe. */
export function onSaveFailed(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function saveLocal(key: string, text: string): void {
  try {
    localStorage.setItem(key, text);
    failing = false;
  } catch {
    if (failing) return;
    failing = true;
    for (const l of listeners) l();
  }
}
