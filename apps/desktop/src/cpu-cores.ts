/**
 * « Processor cores » (Settings › Solver): keeps the window's process, solver
 * workers included, on the efficiency cores of a Windows PC that has two kinds
 * of cores. Slower, but cooler, and some processors are not stable with every
 * performance core at full speed (sevih 24/12).
 *
 * Only the window's process is held, never the main one: a child process
 * inherits its parent's cores, so a game launched from the app would too.
 * A window that reloads after a crash gets a new process: main.ts calls
 * `window(pid)` at each navigation and the choice is applied again.
 *
 * Windows is asked through PowerShell (no native module, no admin rights).
 * Electron-free, everything it needs is injected.
 */
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { writeAtomic } from "./atomic-write.js";
import { powershellEnv } from "./platform.js";

export const CORE_CHOICES = ["all", "efficiency"] as const;
export type CoreChoice = (typeof CORE_CHOICES)[number];

/** The logical cores of a PC with two kinds of cores, as affinity masks. */
export interface CoreLayout {
  efficiency: bigint;
  all: bigint;
  efficiencyCount: number;
  totalCount: number;
}

/** What `/api/cpu-cores` answers. */
export interface CpuCoresStatus {
  /** The setting has a sense here: Windows, two kinds of cores. */
  available: boolean;
  choice: CoreChoice;
  /** Logical cores of each choice. */
  efficiencyCores: number;
  totalCores: number;
  /** Why the choice is not in force, in our words (Windows' are in the log), null when it is. */
  error: string | null;
}

/** Read Windows' SYSTEM_CPU_SET_INFORMATION records: every core below the
 *  best efficiency class counts as an efficiency core. Null when all cores are
 *  alike, or over more than one processor group (an affinity mask covers one). */
export function parseCpuSets(raw: Buffer): CoreLayout | null {
  const cores: Array<{ index: number; efficiencyClass: number }> = [];
  for (let at = 0; at + 8 <= raw.length;) {
    const size = raw.readUInt32LE(at);
    if (size < 8 || at + size > raw.length) return null;
    // Type 0 = CpuSetInformation, the only one there is today.
    if (raw.readUInt32LE(at + 4) === 0 && size >= 20) {
      if (raw.readUInt16LE(at + 12) !== 0) return null;
      cores.push({ index: raw.readUInt8(at + 14), efficiencyClass: raw.readUInt8(at + 18) });
    }
    at += size;
  }
  const best = Math.max(...cores.map((c) => c.efficiencyClass));
  const slow = cores.filter((c) => c.efficiencyClass < best);
  if (slow.length === 0) return null;
  const maskOf = (list: typeof cores) => list.reduce((mask, c) => mask | (1n << BigInt(c.index)), 0n);
  return { efficiency: maskOf(slow), all: maskOf(cores), efficiencyCount: slow.length, totalCount: cores.length };
}

const PROBE = [
  "$ErrorActionPreference='Stop'",
  `Add-Type -Namespace GearSolver -Name Cpu -MemberDefinition '[DllImport("kernel32.dll")] public static extern bool GetSystemCpuSetInformation(byte[] info, uint length, out uint returned, System.IntPtr process, uint flags);'`,
  "$n=[uint32]0",
  "[void][GearSolver.Cpu]::GetSystemCpuSetInformation($null,0,[ref]$n,[IntPtr]::Zero,0)",
  "$b=New-Object byte[] $n",
  "if(-not [GearSolver.Cpu]::GetSystemCpuSetInformation($b,$n,[ref]$n,[IntPtr]::Zero,0)){throw 'Windows did not list the cores'}",
  "[Convert]::ToBase64String($b)",
].join("; ");

/** Sets the mask, then prints the one the process really has. */
const APPLY = [
  "$ErrorActionPreference='Stop'",
  "(Get-Process -Id $env:GS_PID).ProcessorAffinity=[IntPtr][long]$env:GS_MASK",
  "(Get-Process -Id $env:GS_PID).ProcessorAffinity.ToInt64()",
].join("; ");

/** Run a PowerShell command, resolves to its output. */
export type RunPowershell = (command: string, env: Record<string, string>) => Promise<string>;

const runPowershell: RunPowershell = (command, env) => new Promise((resolve, reject) => {
  execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command],
    { windowsHide: true, encoding: "utf-8", timeout: 20_000, env: powershellEnv(env) },
    (err, stdout, stderr) => {
      if (err) reject(new Error(stderr.trim().split(/\r?\n/)[0] || err.message));
      else resolve(stdout.trim());
    });
});

export interface CpuCoresDeps {
  /** Where the choice is kept: this PC's, never in a backup nor synced. */
  file: string;
  log: (line: string) => void;
  warn: (line: string) => void;
  platform?: NodeJS.Platform;
  run?: RunPowershell;
}

export interface CpuCores {
  /** Cores that could not be read are read again. */
  status(): Promise<CpuCoresStatus>;
  choose(choice: CoreChoice): Promise<CpuCoresStatus>;
  /** The window's process, at each navigation. */
  window(pid: number): void;
  /** The window's process died: the next one may get the same number. */
  windowGone(): void;
  /** The setting exists here and is off: worth a word after a crash. */
  canOffer(): boolean;
}

const UNREAD = "Windows did not say which cores are which.";
const REFUSED = "Windows did not accept the change.";

function readChoice(file: string): CoreChoice {
  try {
    return (JSON.parse(readFileSync(file, "utf-8")) as { choice?: unknown } | null)?.choice === "efficiency" ? "efficiency" : "all";
  } catch {
    return "all"; // never set, or unreadable
  }
}

export function createCpuCores({ file, log, warn, platform = process.platform, run = runPowershell }: CpuCoresDeps): CpuCores {
  let choice = readChoice(file);
  let pid: number | null = null;
  /** The process this module holds on the efficiency cores. */
  let held: number | null = null;
  let layout: CoreLayout | null = null;
  let error: string | null = null;
  let probing: Promise<void> | null = null;
  /** One change at a time, in order. */
  let queue: Promise<void> = Promise.resolve();

  const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

  function probe(): Promise<void> {
    probing ??= platform !== "win32" ? Promise.resolve() : run(PROBE, {}).then((out) => {
      layout = parseCpuSets(Buffer.from(out, "base64"));
      log(layout ? `processor cores: ${layout.efficiencyCount} efficiency of ${layout.totalCount}` : "processor cores: one kind only");
      error = null;
    }).catch((err: unknown) => {
      error = UNREAD;
      probing = null; // the next call tries again
      warn(`processor cores not read: ${messageOf(err)}`);
    });
    return probing;
  }

  async function apply(): Promise<void> {
    await probe();
    const target = pid;
    if (!layout || target === null) return;
    const wanted = choice;
    // « All » leaves alone a process this module never held: the player may
    // have started the app on cores of their own choice.
    if (wanted === "all" && held !== target) { error = null; return; }
    if (wanted === "efficiency" && held === target) return;
    const mask = BigInt.asIntN(64, wanted === "efficiency" ? layout.efficiency : layout.all).toString();
    try {
      const got = await run(APPLY, { GS_PID: String(target), GS_MASK: mask });
      if (got !== mask) throw new Error(`Windows kept another set of cores (${got})`);
      if (pid !== target) return; // the window died or moved on meanwhile
      held = wanted === "efficiency" ? target : null;
      error = null;
      log(`window process ${target}: ${wanted === "efficiency" ? "efficiency cores only" : "all cores"}`);
    } catch (err) {
      if (pid !== target) return;
      error = REFUSED;
      warn(`processor cores not set (${wanted}, process ${target}): ${messageOf(err)}`);
    }
  }

  function enqueue(): Promise<void> {
    queue = queue.then(apply);
    return queue;
  }

  async function status(): Promise<CpuCoresStatus> {
    const known = layout !== null;
    await probe();
    if (!known && layout) void enqueue(); // read at last: the choice may wait for it
    await queue;
    return {
      // Cores that can't be read hide the setting, unless it is on: then why it does nothing.
      available: layout !== null || (choice === "efficiency" && error !== null),
      choice,
      efficiencyCores: layout?.efficiencyCount ?? 0,
      totalCores: layout?.totalCount ?? 0,
      error,
    };
  }

  return {
    status,
    choose(next) {
      choice = next;
      try {
        writeAtomic(file, JSON.stringify({ choice }));
      } catch (err) {
        warn(`processor cores choice not saved: ${messageOf(err)}`);
      }
      void enqueue();
      return status();
    },
    window(next) {
      pid = next;
      void enqueue();
    },
    windowGone() {
      pid = null;
      held = null;
    },
    canOffer: () => layout !== null && choice === "all",
  };
}
