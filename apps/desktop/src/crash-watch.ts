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

/** The question asked over the blank window. Button 0 reloads. `offerCores`:
 *  a word on the « Processor cores » setting (cpu-cores.ts). */
export function rendererGoneDialog(reason: RenderProcessGoneDetails["reason"], offerCores = false): MessageBoxOptions {
  return {
    type: "error",
    title: "Outerpedia Gear Solver",
    message: reason === "oom" ? "The window ran out of memory." : "The window stopped working.",
    detail: `Reload it to continue. A solve that was running is lost and has to be started again.${offerCores ? "\n\nIf it happens again during long solves, try Settings › Solver › Processor cores › Efficiency cores only." : ""}\n\nReason: ${reason}`,
    buttons: ["Reload", "Close"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  };
}

/** Memory of the window's process and of the machine, in MB. `committed`: what
 *  the process reserved, Windows only; it can run out while RAM is left. */
export interface MemorySample { used: number; committed?: number; free: number; /** Processor time used since its start, in seconds. */ cpu?: number }

/** Time between two samples, and how many are kept: the last minute. */
export const SAMPLE_MS = 5_000;
const KEPT = 12;

/** The Windows codes that tell something on their own. */
const EXIT_CODES: Record<string, string> = {
  C0000005: "access violation",
  80000003: "abort",
  C0000409: "abort",
  E0000008: "out of memory",
};

/** Log line of the window's death: the code as Windows writes it, and the
 *  memory over the last minute (the process is gone, it can't be asked). */
export function rendererGoneLine(d: Pick<RenderProcessGoneDetails, "reason" | "exitCode">, samples: readonly MemorySample[]): string {
  const hex = (d.exitCode >>> 0).toString(16).toUpperCase();
  const code = d.exitCode < 0 ? ` (0x${hex}${EXIT_CODES[hex] ? `, ${EXIT_CODES[hex]}` : ""})` : "";
  const memory = samples.length > 0
    ? `; memory every ${SAMPLE_MS / 1000} s, MB: ${samples.map((s) => Math.round(s.used)).join(" ")}${samples.at(-1)!.committed != null ? `; committed: ${samples.map((s) => Math.round(s.committed ?? 0)).join(" ")}` : ""}; machine free: ${Math.round(samples.at(-1)!.free)}`
    : "";
  return `window renderer gone: ${d.reason}, exit code ${d.exitCode}${code}${memory}`;
}

/** A solve was running at the last sample: more than two cores' worth of work
 *  since the one before. */
export function wasSolving(samples: readonly MemorySample[]): boolean {
  const last = samples.at(-1)?.cpu, before = samples.at(-2)?.cpu;
  return last != null && before != null && last - before > 2 * (SAMPLE_MS / 1000);
}

export interface WindowWatchDeps {
  warn: (line: string) => void;
  /** The window's process now, null when it can't be read. */
  memory: () => MemorySample | null;
  /** Shows the dialog over the window, resolves to the button's index. */
  ask: (options: MessageBoxOptions) => Promise<number>;
  /** The « Processor cores » setting can be proposed. */
  offerCores?: () => boolean;
}

type WatchedWindow = Pick<BrowserWindow, "isDestroyed" | "close" | "once"> & {
  webContents: Pick<BrowserWindow["webContents"], "on" | "reload">;
};

/** Log the death of the window's renderer and offer to reload it. */
export function watchWindow(win: WatchedWindow, deps: WindowWatchDeps): void {
  let samples: MemorySample[] = [];
  const timer = setInterval(() => {
    const now = deps.memory();
    if (now) samples = [...samples, now].slice(-KEPT);
  }, SAMPLE_MS);
  timer.unref();
  win.once("closed", () => clearInterval(timer));
  win.webContents.on("render-process-gone", (_e, details) => {
    if (details.reason === "clean-exit") return;
    deps.warn(rendererGoneLine(details, samples));
    const offerCores = details.reason !== "oom" && wasSolving(samples) && (deps.offerCores?.() ?? false);
    samples = [];
    if (win.isDestroyed()) return;
    deps.ask(rendererGoneDialog(details.reason, offerCores)).then((button) => {
      if (win.isDestroyed()) return;
      if (button === 0) win.webContents.reload();
      else win.close();
    }).catch((err: unknown) => deps.warn(`reload dialog failed: ${err instanceof Error ? err.message : String(err)}`));
  });
}
