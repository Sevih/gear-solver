/**
 * A value kept in localStorage by its own `load` / `persist` pair (the lists
 * and maps of `lib/storage/`), held by App and handed to the screens. Read once
 * at mount, written at each change, read again when something else rewrote the
 * storage: a backup import or a sync (`onBackupImported`), or `alsoOn` (a data
 * patch that pruned the filters). Without that reading, the next change would
 * put the former value back. `createStored` holds all of it outside React, so
 * it can be tested; keys with a plain JSON value use `usePersistedState`.
 */
import { useEffect, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import { onBackupImported } from "../lib/storage/importSignal.js";

export interface Stored<T> {
  get(): T;
  /** The value, or its change from the current one; the same reference writes nothing. */
  set: Dispatch<SetStateAction<T>>;
  /** Take what is stored now, without writing it. */
  reload(): void;
  subscribe(listener: () => void): () => void;
}

export function createStored<T>(load: () => T, persist: (value: T) => void): Stored<T> {
  let value = load();
  const listeners = new Set<() => void>();
  const put = (next: T) => {
    value = next;
    for (const l of listeners) l();
  };
  return {
    get: () => value,
    set: (action) => {
      const next = typeof action === "function" ? (action as (prev: T) => T)(value) : action;
      if (Object.is(next, value)) return;
      persist(next);
      put(next);
    },
    reload: () => put(load()),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

/** The signals that make a stored value read again; returns the unsubscribe. */
export function reloadOn(stored: Pick<Stored<unknown>, "reload">, alsoOn?: (listener: () => void) => () => void): () => void {
  const off = [onBackupImported(stored.reload), ...(alsoOn ? [alsoOn(stored.reload)] : [])];
  return () => { for (const o of off) o(); };
}

/** `load`, `persist` and `alsoOn`: module functions, read at mount only. */
export function useStored<T>(load: () => T, persist: (value: T) => void, alsoOn?: (listener: () => void) => () => void): [T, Dispatch<SetStateAction<T>>] {
  const [stored] = useState(() => createStored(load, persist));
  useEffect(() => reloadOn(stored, alsoOn), [stored, alsoOn]);
  return [useSyncExternalStore(stored.subscribe, stored.get, stored.get), stored.set];
}
