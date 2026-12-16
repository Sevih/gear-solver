/**
 * The results table's height moved from 12 rows to 5 by default (sevih, 16/12:
 * « 5 résultats par défaut et conserver le réglage s'il a été changé »). Every
 * install has written the old default on its first launch, so a new default
 * alone would reach nobody: once, a stored 12 (the old default) becomes 5;
 * any other stored height was set by hand and stays. A flag keeps it once —
 * a 12 chosen afterwards stays 12.
 */
import { SETTINGS } from "../settings.js";

export const RESULT_ROWS_RESET_KEY = "gs.builder.resultRowsReset";
/** The height every install stored before 16/12. */
const OLD_DEFAULT = 12;

export function resetOldResultRowsDefault(store: Storage): void {
  try {
    if (store.getItem(RESULT_ROWS_RESET_KEY) != null) return;
    const key = SETTINGS.resultRows.key;
    if (store.getItem(key) === String(OLD_DEFAULT)) store.setItem(key, String(SETTINGS.resultRows.default));
    store.setItem(RESULT_ROWS_RESET_KEY, "1");
  } catch {
    // storage unavailable: the stored height stays
  }
}
