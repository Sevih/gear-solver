/**
 * usePersistedState / useSessionState — useState that mirrors its value into a
 * Web Storage so the setting survives a remount (and, for localStorage, a full
 * relaunch). Optional `codec` lets callers override the default JSON
 * (de)serialization for shapes containing Maps/Sets/Dates.
 *
 * - `usePersistedState` → **localStorage**: durable user settings/content that
 *   should survive an app relaunch (theme, onboarding flag, per-hero notes…).
 * - `useSessionState` → **sessionStorage**: per-session *view state* (sorts,
 *   filters, active sub-tab) that should survive remounting on a tab switch but
 *   reset to its default on the next app launch — sessionStorage is wiped when
 *   the window closes, so each relaunch starts clean.
 *
 * The initial value is only used when nothing's stored under `key` (first
 * visit) or when deserialization throws (storage poisoned by a stale schema —
 * we fall back to defaults rather than crash the screen).
 *
 * A localStorage value is read again after a backup import
 * (`onBackupImported`), which may have written its key behind the mounted
 * component: the next write would otherwise put the pre-import value back.
 */
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { saveLocal } from "../lib/storage/saveLocal.js";
import { onBackupImported } from "../lib/storage/importSignal.js";

export interface PersistedCodec<T> {
  serialize?: (v: T) => string;
  deserialize?: (raw: string) => T;
}

/** The value stored under `key`, else `initial` (nothing stored, or a value
 *  the codec refuses). */
function readStorage<T>(store: Storage, key: string, initial: T | (() => T), codec?: PersistedCodec<T>): T {
  try {
    const raw = store.getItem(key);
    if (raw != null) {
      const des = codec?.deserialize ?? (JSON.parse as (s: string) => T);
      return des(raw);
    }
  } catch {
    // fall through to defaults — keeps the screen mounting on stale schemas
  }
  return typeof initial === "function" ? (initial as () => T)() : initial;
}

// Shared implementation parameterized by the Storage backend. `pick` is read
// once when the hook mounts (initializer) so HMR/StrictMode don't re-evaluate
// against a different backend mid-life.
function useStorageState<T>(
  pick: () => Storage,
  key: string,
  initial: T | (() => T),
  codec?: PersistedCodec<T>,
  reloadOnImport = false,
): [T, Dispatch<SetStateAction<T>>] {
  // Hold the codec in a ref so callers can inline `{serialize, deserialize}`
  // each render without triggering the persist effect on every render.
  const codecRef = useRef(codec);
  useEffect(() => { codecRef.current = codec; });
  const [store] = useState(pick);

  const initialRef = useRef(initial);
  useEffect(() => { initialRef.current = initial; });

  const [value, setValue] = useState<T>(() => readStorage(store, key, initial, codec));
  useEffect(() => {
    if (!reloadOnImport) return;
    return onBackupImported(() => setValue(readStorage(store, key, initialRef.current, codecRef.current)));
  }, [store, key, reloadOnImport]);

  useEffect(() => {
    try {
      const ser = codecRef.current?.serialize ?? (JSON.stringify as (v: T) => string);
      const text = ser(value);
      if (store === localStorage) saveLocal(key, text);
      else store.setItem(key, text);
    } catch {
      // storage quota exceeded — silently skip persistence
    }
  }, [store, key, value]);

  return [value, setValue];
}

/** Durable across relaunches — backed by localStorage. */
export function usePersistedState<T>(
  key: string,
  initial: T | (() => T),
  codec?: PersistedCodec<T>,
): [T, Dispatch<SetStateAction<T>>] {
  return useStorageState(() => localStorage, key, initial, codec, true);
}

/** Survives remounts within a session but resets on the next launch — backed
 *  by sessionStorage. For ephemeral view state (sorts/filters/active sub-tab)
 *  we want stable while tab-hopping but fresh each time the app reopens. */
export function useSessionState<T>(
  key: string,
  initial: T | (() => T),
  codec?: PersistedCodec<T>,
): [T, Dispatch<SetStateAction<T>>] {
  return useStorageState(() => sessionStorage, key, initial, codec);
}

/** Codec factory for shapes mixing JSON-safe fields with Set<string>-typed
 *  fields. Pass the list of Set-keyed fields; everything else round-trips
 *  through JSON.stringify/parse as-is. We don't constrain `T extends Record<…>`
 *  because TS interfaces lack the implicit index signature that constraint
 *  would require — accepting any `T` keeps call sites ergonomic. */
export function jsonWithSets<T>(setFields: (keyof T & string)[]): PersistedCodec<T> {
  return {
    serialize: (v: T) => {
      const src = v as Record<string, unknown>;
      const out: Record<string, unknown> = { ...src };
      for (const k of setFields) {
        const s = src[k];
        if (s instanceof Set) out[k] = [...s];
      }
      return JSON.stringify(out);
    },
    deserialize: (raw: string) => {
      const o = JSON.parse(raw) as Record<string, unknown>;
      // Always materialize the declared Set fields, even when missing from
      // storage — older sessions saved before a field was added would
      // otherwise leave it `undefined`, blowing up downstream `.size`/`.has`
      // accesses with `Cannot read properties of undefined`.
      for (const k of setFields) {
        const arr = o[k];
        o[k] = Array.isArray(arr) ? new Set(arr) : new Set();
      }
      return o as T;
    },
  };
}

/** Codec for a `Set<string>` stored as a JSON list. Tolerant: a stored value
 *  that isn't a list throws (→ the hook's default), non-string entries are
 *  dropped. */
export function jsonStringSet(): PersistedCodec<Set<string>> {
  return {
    serialize: (v) => JSON.stringify([...v]),
    deserialize: (raw) => {
      const arr: unknown = JSON.parse(raw);
      if (!Array.isArray(arr)) throw new Error("not a list");
      return new Set(arr.filter((x): x is string => typeof x === "string"));
    },
  };
}

/** Codec for one of a closed list of strings: a stored value outside `values`
 *  (a renamed or removed option) throws, so the hook falls back to its
 *  default. */
export function jsonOneOf<T extends string>(values: readonly T[]): PersistedCodec<T> {
  return {
    deserialize: (raw) => {
      const v: unknown = JSON.parse(raw);
      if (!values.includes(v as T)) throw new Error("unknown value");
      return v as T;
    },
  };
}
