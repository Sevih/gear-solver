/**
 * Settings → Backup — export / import of everything the user set up (JSON):
 * the keys `lib/storage/keys.ts` marks `backup: true`, listed under Export.
 */
import { applyBackup, buildBackup, type ImportResult } from "../../lib/storage/transfer.js";
import { BACKUP_KEYS, backupLabels } from "../../lib/storage/keys.js";
import { TEAMS_KEY } from "../../lib/storage/teams.js";
import { WORLD_BOSS_MODE } from "../../lib/teams/worldBossPlan.js";
import type { TeamBossesTable } from "@gear-solver/core";
import { localDateStamp } from "../../lib/dateStamp.js";
import { SectionStrip, DataAction } from "./SettingsControls.js";
import { useEffect, useRef, useState } from "react";
import { httpSyncApi, onSyncConfig, readSyncConfig, restorePrevious, writeSyncConfig, type SyncListing } from "../../lib/sync/settingsSync.js";

export function BackupPane({ importInputRef, onStatus, bosses = null }: { importInputRef: { current: HTMLInputElement | null }; onStatus: (message: string) => void; bosses?: TeamBossesTable | null }) {
  return (
    <div className="flex flex-col gap-3">
      <SectionStrip title="Backup" />
      <div className="flex flex-col gap-1.5">
        <DataAction
          label="Export backup"
          description="Download everything you set up in the app as a JSON file (backup / move to another device)."
          actionLabel="Export"
          onClick={() => exportBackupFile(onStatus)}
        />
        <div className="px-3 text-[11px] leading-snug text-zinc-400">
          <div className="text-zinc-400">{backupLabels().join(" · ")}</div>
          <div>Never the captured gear: that comes from the game.</div>
        </div>
      </div>
      <DataAction
        label="Import backup"
        description="Merge an exported JSON file, old ones included, into what is here: builds and presets already present are kept; ranks, worklist entries, notes and settings from the file replace yours."
        actionLabel="Import"
        onClick={() => importInputRef.current?.click()}
      />
      <SyncBetweenPcs onStatus={onStatus} />
      <input
        ref={importInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => void importBackupFile(e.target.files?.[0] ?? null, onStatus, bosses, () => { if (importInputRef.current) importInputRef.current.value = ""; })}
      />
    </div>
  );
}

/** Settings sync between PCs (`settingsSync.ts`): the folder (none by
 *  default, R-223; the one used always shown, a path refused said why), on as
 *  the reference or waiting for another PC, off, and this PC's copies before
 *  an import, each restorable. */
function SyncBetweenPcs({ onStatus }: { onStatus: (message: string) => void }) {
  const [config, setConfig] = useState(readSyncConfig);
  useEffect(() => onSyncConfig(() => setConfig(readSyncConfig())), []);
  const [folder, setFolder] = useState(config.folder);
  const [listing, setListing] = useState<SyncListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const lastWritten = useRef<{ content: string | null }>({ content: null });
  useEffect(() => {
    let live = true;
    httpSyncApi.list(config.folder).then(
      (l) => { if (live) { setListing(l); setError(null); } },
      (err: unknown) => { if (live) setError(err instanceof Error ? err.message : String(err)); },
    );
    return () => { live = false; };
  }, [config.folder, config.enabled, config.waiting, tick]);
  const others = listing?.files.filter((f) => f.pc !== listing.pc) ?? [];
  const usable = listing?.folder != null;
  const turnOn = (waiting: boolean) => writeSyncConfig({ ...config, folder: folder.trim(), enabled: true, waiting });
  const restore = (id: string) => restoreCopy(config.folder, id, lastWritten.current, onStatus).then(() => setTick((t) => t + 1));
  const BTN = "inline-flex h-7 items-center rounded-md border px-2.5 text-[11.5px] disabled:opacity-40";
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-white/8 px-3 py-2.5" data-settings-sync="">
      <div className="flex flex-col gap-0.5">
        <span className="text-[13px] font-medium text-white">Sync between PCs</span>
        <span className="text-[11.5px] leading-snug text-zinc-400">
          Writes this PC's settings to a folder your file sync (Syncthing…) shares, and offers another PC's when they
          differ, with what importing them changes. Nothing is imported without your yes; this PC's settings are kept
          first and can be restored. The worker count stays per PC.
        </span>
      </div>
      <label className="flex items-center gap-2 text-[11.5px] text-zinc-300">
        <span className="shrink-0">Folder</span>
        <input
          value={folder}
          disabled={config.enabled}
          placeholder="Full path of a synced folder, e.g. ~/Sync/gear-solver"
          onChange={(e) => setFolder(e.target.value)}
          onBlur={() => { if (folder.trim() !== config.folder) writeSyncConfig({ ...config, folder: folder.trim() }); }}
          className="h-7 min-w-0 flex-1 rounded-md border border-white/12 bg-black/20 px-2 font-mono text-[11px] text-white placeholder:text-zinc-500 disabled:opacity-60"
        />
      </label>
      <div className="text-[11px] leading-snug text-zinc-400" data-settings-sync-status="">
        {error ? <span className="text-rose-300/80">{error}</span> : listing && (
          listing.folder == null
            ? <span className={config.folder ? "text-rose-300/80" : undefined}>{listing.error}</span>
            : <>
                Folder used: <span className="font-mono text-zinc-300">{listing.folder}</span>
                {" · "}This PC: <span className="text-zinc-300">{listing.pc}</span>
                {" · "}{others.length === 0 ? "no other PC in the folder yet" : `other PCs: ${others.map((f) => `${f.pc}${f.exportedAt ? ` (${new Date(f.exportedAt).toLocaleString()})` : ""}`).join(", ")}`}
                {config.enabled && config.waiting && <span className="text-amber-200/80"> · waiting for another PC's settings: this PC writes nothing until you choose</span>}
              </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {config.enabled ? (
          <button type="button" onClick={() => writeSyncConfig({ ...config, enabled: false, waiting: false })} className={`${BTN} border-white/15 text-zinc-200 hover:text-white`}>Turn off</button>
        ) : (
          <>
            <button type="button" disabled={!usable || folder.trim() !== config.folder} onClick={() => turnOn(false)} data-sync-on="reference"
              title="This PC's settings are the ones to keep: written to the folder now; another PC's are offered when they differ"
              className={`${BTN} border-cyan-300/40 bg-cyan-500/15 text-white hover:bg-cyan-500/25`}>Turn on — this PC is the reference</button>
            <button type="button" disabled={!usable || folder.trim() !== config.folder} onClick={() => turnOn(true)} data-sync-on="wait"
              title="This PC writes nothing to the folder until another PC's settings arrived and you chose: import them, or keep this PC's"
              className={`${BTN} border-white/15 text-zinc-200 hover:text-white`}>Turn on — wait for another PC</button>
          </>
        )}
      </div>
      {listing && listing.previous.length > 0 && (
        <div className="flex flex-col gap-1 text-[11px] text-zinc-400" data-sync-previous="">
          <span>This PC's settings before an import (the last {listing.previous.length}):</span>
          {listing.previous.map((p) => (
            <span key={p.id} className="flex items-center gap-2">
              <span className="font-mono text-zinc-300">{p.exportedAt ? new Date(p.exportedAt).toLocaleString() : p.id}</span>
              <button type="button" onClick={() => void restore(p.id)} className="rounded border border-white/15 px-1.5 text-[10.5px] text-zinc-200 hover:text-white"
                title="Replace this PC's settings with this copy (the current ones are kept as a copy first)">Restore</button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** « Restore »: this PC's settings back to copy `id`, the outcome reported. */
async function restoreCopy(folder: string, id: string, lastWritten: { content: string | null }, onStatus: (message: string) => void): Promise<void> {
  try {
    const n = await restorePrevious(httpSyncApi, folder, id, lastWritten, Date.now());
    onStatus(`Settings restored from the copy of ${id}${n === 0 ? " (nothing changed)" : ""}; the ones just replaced are kept as a copy too`);
  } catch (err) {
    onStatus(`Restore failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** « Imported: 12 saved builds · 3 filter sets · hero ranks · worklist (4) » —
 *  what an import took, by registry label (keys sharing a label add up), each
 *  cited as its `summary` says. Then the World Boss plans left out, their boss
 *  (`plansKept`) having one here, and how to take the file's (R-527). */
export function importSummary(result: ImportResult, plansKept: readonly string[] = []): string {
  const byLabel = new Map<string, { summary: (typeof BACKUP_KEYS)[number]["summary"]; count: number }>();
  for (const { key, label, summary } of BACKUP_KEYS) {
    const n = result[key] ?? 0;
    if (n > 0) byLabel.set(label, { summary, count: (byLabel.get(label)?.count ?? 0) + n });
  }
  const one = plansKept.length === 1;
  const kept = plansKept.length === 0 ? "" : ` World Boss plan${one ? "" : "s"} not imported, you already have one: ${plansKept.join(", ")}. To take the file's, click Clear on ${one ? "that plan" : "those plans"} in Teams › World Boss, then import again.`;
  if (byLabel.size === 0) return kept ? `Nothing imported.${kept}` : "Nothing new to import — everything in this file is already here.";
  const parts = [...byLabel].map(([label, { summary, count }]) => {
    const word = label.charAt(0).toLowerCase() + label.slice(1);
    if (summary === "count") return `${count} ${count === 1 ? word.replace(/s$/, "") : word}`;
    return summary === "paren" ? `${word} (${count})` : word;
  });
  return `Imported: ${parts.join(" · ")}${kept && `.${kept}`}`;
}

/* ─────────────────────────────────────────────────────────────────────────
 * Side-effect helpers — outcomes go to the App's status (and journal)
 * ───────────────────────────────────────────────────────────────────────── */

/** Snapshot every backed-up key and trigger a browser download.
 *  Filename carries the date so multiple backups don't collide. */
function exportBackupFile(onStatus: (message: string) => void): void {
  try {
    const now = Date.now();
    const bundle = buildBackup(now);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const stamp = localDateStamp(now); // YYYY-MM-DD
    const a = document.createElement("a");
    a.href = url;
    a.download = `gear-solver-backup-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Revoke on the next tick so the click has consumed the URL.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  } catch (err) {
    onStatus(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Read a user-picked JSON file, merge it into localStorage, and report what
 *  it took. Always clears the input (via `done`) so re-picking the same file
 *  fires `onChange` again. */
async function importBackupFile(file: File | null, onStatus: (message: string) => void, bosses: TeamBossesTable | null, done: () => void): Promise<void> {
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text()) as unknown;
    let plansKept: string[] = [];
    const result = applyBackup(parsed, (key, groups) => { if (key === TEAMS_KEY) plansKept = groups; });
    const named = bosses?.modes.find((m) => m.id === WORLD_BOSS_MODE)?.bosses ?? [];
    onStatus(importSummary(result, plansKept.map((id) => named.find((b) => b.id === id)?.name ?? `boss ${id}`)));
  } catch (err) {
    onStatus(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    done();
  }
}
