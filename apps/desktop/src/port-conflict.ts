/**
 * The app's fixed port is taken or reserved: ask, never move to another one.
 * The builds, teams and Worklist are stored for `127.0.0.1:17891` — on another
 * port the app opened empty, and what was done there was lost at the next launch.
 *
 * Electron is only used through its types, so the tests need no mock.
 */
import type { MessageBoxOptions } from "electron";

/** EADDRINUSE: another program listens there. EACCES: Windows reserved it. */
function isPortRefused(err: unknown): err is NodeJS.ErrnoException {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  return code === "EADDRINUSE" || code === "EACCES";
}

/** The question asked. Button 0 tries again. */
export function portRefusedDialog(port: number, code: string | undefined): MessageBoxOptions {
  return {
    type: "error",
    title: "Outerpedia Gear Solver",
    message: code === "EACCES" ? `Windows keeps port ${port} for itself.` : `Another program uses port ${port}.`,
    detail: "Gear Solver needs this port to find your builds, teams and Worklist. They are safe.\n\n"
      + (code === "EACCES"
        ? "Restart the PC, then open Gear Solver again."
        : "Close the other program (or restart the PC), then try again."),
    buttons: ["Retry", "Quit"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  };
}

export interface PortDeps<T> {
  port: number;
  start: () => Promise<T>;
  /** Shows the dialog, resolves to the button's index. */
  ask: (options: MessageBoxOptions) => Promise<number>;
  /** Pause between the silent tries. */
  wait?: (ms: number) => Promise<void>;
}

/** Tries before the first question: the previous instance may still be closing
 *  (relaunch after an update). */
const SILENT_TRIES = 5;

/** Start the server on its port, asking while the port is refused. Null = the
 *  user chose to quit. Any other error is thrown. */
export async function startOnPort<T>({ port, start, ask, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }: PortDeps<T>): Promise<T | null> {
  for (let attempt = 1; ; attempt++) {
    try { return await start(); }
    catch (err) {
      if (!isPortRefused(err)) throw err;
      if (attempt < SILENT_TRIES) await wait(300);
      else if (await ask(portRefusedDialog(port, err.code)) !== 0) return null;
    }
  }
}
