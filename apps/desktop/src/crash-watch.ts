/**
 * What the main process does when the window's renderer dies: a `dwarn` line
 * (console and `main.log`), then an offer to reload. Without it Electron keeps the window open and
 * blank, and nothing tells why (sevih 17/12, a solve that ran out of memory).
 *
 * Electron is only used through its types, so the tests need no mock.
 */
import type { BrowserWindow, Details, MessageBoxOptions, RenderProcessGoneDetails } from "electron";

/** Log line of a dead child process (GPU, network…), null for a normal exit. */
export function childGoneLine(d: Details): string | null {
  if (d.reason === "clean-exit") return null;
  return `child process gone: ${d.type}${d.name ? ` (${d.name})` : ""}, ${d.reason}, exit code ${d.exitCode}`;
}

/** The question asked over the blank window. Button 0 reloads. */
export function rendererGoneDialog(reason: RenderProcessGoneDetails["reason"]): MessageBoxOptions {
  return {
    type: "error",
    title: "Outerpedia Gear Solver",
    message: reason === "oom" ? "The window ran out of memory." : "The window stopped working.",
    detail: `Reload it to continue. A solve that was running is lost and has to be started again.\n\nReason: ${reason}`,
    buttons: ["Reload", "Close"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  };
}

export interface WindowWatchDeps {
  warn: (line: string) => void;
  /** Shows the dialog over the window, resolves to the button's index. */
  ask: (options: MessageBoxOptions) => Promise<number>;
}

type WatchedWindow = Pick<BrowserWindow, "isDestroyed" | "close"> & {
  webContents: Pick<BrowserWindow["webContents"], "on" | "reload">;
};

/** Log the death of the window's renderer and offer to reload it. */
export function watchWindow(win: WatchedWindow, deps: WindowWatchDeps): void {
  win.webContents.on("render-process-gone", (_e, details) => {
    if (details.reason === "clean-exit") return;
    deps.warn(`window renderer gone: ${details.reason}, exit code ${details.exitCode}`);
    if (win.isDestroyed()) return;
    deps.ask(rendererGoneDialog(details.reason)).then((button) => {
      if (win.isDestroyed()) return;
      if (button === 0) win.webContents.reload();
      else win.close();
    }).catch((err: unknown) => deps.warn(`reload dialog failed: ${err instanceof Error ? err.message : String(err)}`));
  });
}
