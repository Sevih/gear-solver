/**
 * The App's settings sync (`settingsSync.ts`): one pass at start and every
 * `SYNC_EVERY_MS` while on, the offer it finds for the banner, and the yes /
 * not now. A failed pass (no folder, folder unreachable, desktop down) and a
 * warning are reported once until they change.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  dismissOffer, httpSyncApi, importOffer, onSyncConfig, readSyncConfig, stillOffered, syncPass, SYNC_EVERY_MS,
  type SyncApi, type SyncListing, type SyncOffer,
} from "./settingsSync.js";

export function useSettingsSync(report: (message: string) => void, api: SyncApi = httpSyncApi) {
  const [config, setConfig] = useState(readSyncConfig);
  useEffect(() => onSyncConfig(() => setConfig(readSyncConfig())), []);
  const [offer, setOffer] = useState<SyncOffer | null>(null);
  const [listing, setListing] = useState<SyncListing | null>(null);
  const lastWritten = useRef<{ content: string | null }>({ content: null });
  // While an import waits or runs, a pass ending meanwhile offers nothing.
  const importing = useRef(false);
  const reportRef = useRef(report);
  useEffect(() => { reportRef.current = report; });

  useEffect(() => {
    lastWritten.current = { content: null };
    if (!config.enabled) return;
    let stopped = false;
    let busy = false;
    let said: string | null = null;
    const say = (message: string | null) => {
      if (message && message !== said) reportRef.current(message);
      said = message;
    };
    const run = async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        const r = await syncPass(api, readSyncConfig(), lastWritten.current, Date.now());
        if (stopped) return;
        say(r.warning);
        setListing(r.listing);
        const found = r.offer && !importing.current && stillOffered(r.offer) ? r.offer : null;
        setOffer((o) => (o && found && o.pc === found.pc && o.exportedAt === found.exportedAt && o.first === found.first ? o : found));
      } catch (err) {
        say(`Settings sync failed: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        busy = false;
      }
    };
    void run();
    const timer = setInterval(() => void run(), SYNC_EVERY_MS);
    return () => { stopped = true; clearInterval(timer); };
  }, [config.enabled, config.folder, config.waiting, api]);

  const accept = useCallback(async () => {
    if (!offer || importing.current) return;
    importing.current = true;
    setOffer(null);
    try {
      const n = await importOffer(api, config.folder, offer, lastWritten.current, Date.now());
      reportRef.current(`Settings imported from ${offer.pc}${n === 0 ? " (nothing changed)" : ""}; this PC's previous ones can be restored in Settings › Backup`);
    } catch (err) {
      reportRef.current(`Settings import from ${offer.pc} failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      importing.current = false;
    }
  }, [offer, api, config.folder]);

  const later = useCallback(() => {
    if (!offer) return;
    dismissOffer(offer);
    setOffer(null);
  }, [offer]);

  // Off: what a pass found before is no longer offered.
  return { config, listing: config.enabled ? listing : null, offer: config.enabled ? offer : null, accept, later };
}
