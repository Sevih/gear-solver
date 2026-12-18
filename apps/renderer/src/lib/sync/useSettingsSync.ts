/**
 * The App's settings sync (`settingsSync.ts`): one pass at start and every
 * `SYNC_EVERY_MS` while on, the offer it finds for the banner, and the yes /
 * not now. A failed pass (folder unreachable, desktop down) is reported once
 * until a pass succeeds again.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  dismissOffer, httpSyncApi, importOffer, onSyncConfig, readSyncConfig, syncPass, SYNC_EVERY_MS,
  type SyncApi, type SyncListing, type SyncOffer,
} from "./settingsSync.js";

export function useSettingsSync(report: (message: string) => void, api: SyncApi = httpSyncApi) {
  const [config, setConfig] = useState(readSyncConfig);
  useEffect(() => onSyncConfig(() => setConfig(readSyncConfig())), []);
  const [offer, setOffer] = useState<SyncOffer | null>(null);
  const [listing, setListing] = useState<SyncListing | null>(null);
  const lastWritten = useRef<{ content: string | null }>({ content: null });
  const reportRef = useRef(report);
  useEffect(() => { reportRef.current = report; });

  useEffect(() => {
    lastWritten.current = { content: null };
    if (!config.enabled) return;
    let stopped = false;
    let busy = false;
    let failed = false;
    const run = async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        const r = await syncPass(api, config.folder, lastWritten.current, Date.now());
        failed = false;
        if (stopped) return;
        setListing(r.listing);
        setOffer((o) => (o && r.offer && o.pc === r.offer.pc && o.exportedAt === r.offer.exportedAt ? o : r.offer));
      } catch (err) {
        if (!failed) reportRef.current(`Settings sync failed: ${err instanceof Error ? err.message : String(err)}`);
        failed = true;
      } finally {
        busy = false;
      }
    };
    void run();
    const timer = setInterval(() => void run(), SYNC_EVERY_MS);
    return () => { stopped = true; clearInterval(timer); };
  }, [config.enabled, config.folder, api]);

  const accept = useCallback(async () => {
    if (!offer) return;
    setOffer(null);
    try {
      const n = await importOffer(api, config.folder, offer, lastWritten.current, Date.now());
      reportRef.current(`Settings imported from ${offer.pc}${n === 0 ? " (nothing changed)" : ""}; this PC's previous ones are kept in the sync folder (settings-${listing?.pc ?? "this PC"}.previous.json)`);
    } catch (err) {
      reportRef.current(`Settings import from ${offer.pc} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [offer, api, config.folder, listing]);

  const later = useCallback(() => {
    if (!offer) return;
    dismissOffer(offer);
    setOffer(null);
  }, [offer]);

  // Off: what a pass found before is no longer offered.
  return { config, listing: config.enabled ? listing : null, offer: config.enabled ? offer : null, accept, later };
}
