/**
 * « Processor cores » (Settings › Solver): keeps the window's process, solver
 * workers included, off some cores of a Windows PC. Either on the efficiency
 * cores only, where there are two kinds: slower, but cooler. Or on every core
 * but one: a processor can have a single faulty core.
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

export const CORE_CHOICES = ["all", "efficiency", "avoid"] as const;
export type CoreChoice = (typeof CORE_CHOICES)[number];

/** A physical core: its logical processors, numbered as Windows does (« CPU 4 »
 *  in the Task Manager). */
export interface Core {
  threads: number[];
  efficiency: boolean;
}

/** The cores of this PC, a core's number being its place in the list: in the
 *  order of their logical processors, from 0. */
export type CoreLayout = Core[];

/** What `/api/cpu-cores` answers. */
export interface CpuCoresStatus {
  /** The setting has a sense here: Windows, more than one core. */
  available: boolean;
  choice: CoreChoice;
  /** The core left out with « avoid », null with the others. */
  core: number | null;
  cores: CoreLayout;
  /** Logical processors the choice leaves to the window. */
  allowed: number;
  /** Why the choice is not in force, in our words (Windows' are in the log), null when it is. */
  error: string | null;
}

/** Read Windows' SYSTEM_CPU_SET_INFORMATION records: every core below the
 *  best efficiency class counts as an efficiency core. Null with a single
 *  core, or over more than one processor group (an affinity mask covers one). */
export function parseCpuSets(raw: Buffer): CoreLayout | null {
  // By CoreIndex, the same for the logical processors of one core.
  const found = new Map<number, { threads: number[]; efficiencyClass: number }>();
  for (let at = 0; at + 8 <= raw.length;) {
    const size = raw.readUInt32LE(at);
    if (size < 8 || at + size > raw.length) return null;
    // Type 0 = CpuSetInformation, the only one there is today.
    if (raw.readUInt32LE(at + 4) === 0 && size >= 20) {
      if (raw.readUInt16LE(at + 12) !== 0) return null;
      const core = raw.readUInt8(at + 15);
      const known = found.get(core) ?? { threads: [], efficiencyClass: raw.readUInt8(at + 18) };
      known.threads.push(raw.readUInt8(at + 14));
      found.set(core, known);
    }
    at += size;
  }
  if (found.size < 2) return null;
  const best = Math.max(...[...found.values()].map((c) => c.efficiencyClass));
  return [...found.values()]
    .map((c) => ({ threads: c.threads.sort((a, b) => a - b), efficiency: c.efficiencyClass < best }))
    .sort((a, b) => a.threads[0]! - b.threads[0]!);
}

/** The logical processors `choice` leaves to the window. */
const threadsOf = (layout: CoreLayout, choice: CoreChoice, core: number | null): number[] =>
  layout.filter((c, i) => (choice === "efficiency" ? c.efficiency : choice === "all" || i !== core)).flatMap((c) => c.threads);

const maskOf = (threads: number[]): bigint => threads.reduce((mask, t) => mask | (1n << BigInt(t)), 0n);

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
  /** `core`: the one to leave out, with « avoid ». */
  choose(choice: CoreChoice, core?: number | null): Promise<CpuCoresStatus>;
  /** The window's process, at each navigation. */
  window(pid: number): void;
  /** The window's process died: the next one may get the same number. */
  windowGone(): void;
  /** « Efficiency cores only » exists here and is off: worth a word after a crash. */
  canOffer(): boolean;
}

const UNREAD = "Windows did not say which cores are which.";
const REFUSED = "Windows did not accept the change.";

interface Wanted { choice: CoreChoice; core: number | null }
const ALL: Wanted = { choice: "all", core: null };

export const isCore = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

function readChoice(file: string): Wanted {
  try {
    const kept = JSON.parse(readFileSync(file, "utf-8")) as { choice?: unknown; core?: unknown } | null;
    if (kept?.choice === "efficiency") return { choice: "efficiency", core: null };
    if (kept?.choice === "avoid" && isCore(kept.core)) return { choice: "avoid", core: kept.core };
  } catch { /* never set, or unreadable */ }
  return ALL;
}

export function createCpuCores({ file, log, warn, platform = process.platform, run = runPowershell }: CpuCoresDeps): CpuCores {
  let kept = readChoice(file);
  let pid: number | null = null;
  /** The process this module holds on some of the cores, and which. */
  let held: { pid: number; mask: string } | null = null;
  let layout: CoreLayout | null = null;
  let error: string | null = null;
  let probing: Promise<void> | null = null;
  /** One change at a time, in order. */
  let queue: Promise<void> = Promise.resolve();

  /** The choice, or All when this PC doesn't have the cores it is about (the
   *  processor was changed, the file edited). */
  const current = (): Wanted => {
    if (!layout) return kept;
    const some = kept.choice === "efficiency" ? layout.some((c) => c.efficiency) : kept.core === null || kept.core < layout.length;
    return some ? kept : ALL;
  };

  const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

  function probe(): Promise<void> {
    probing ??= platform !== "win32" ? Promise.resolve() : run(PROBE, {}).then((out) => {
      layout = parseCpuSets(Buffer.from(out, "base64"));
      log(layout ? `processor cores: ${layout.length}, ${layout.filter((c) => c.efficiency).length} of them efficiency` : "processor cores: no choice on this PC");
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
    const { choice, core } = current();
    const mask = BigInt.asIntN(64, maskOf(threadsOf(layout, choice, core))).toString();
    // « All » leaves alone a process this module never held: the player may
    // have started the app on cores of their own choice.
    if (choice === "all" ? held?.pid !== target : held?.pid === target && held.mask === mask) { error = null; return; }
    const name = choice === "all" ? "all cores" : choice === "efficiency" ? "efficiency cores only" : `all cores but core ${core}`;
    try {
      const got = await run(APPLY, { GS_PID: String(target), GS_MASK: mask });
      if (got !== mask) throw new Error(`Windows kept another set of cores (${got})`);
      if (pid !== target) return; // the window died or moved on meanwhile
      held = choice === "all" ? null : { pid: target, mask };
      error = null;
      log(`window process ${target}: ${name}`);
    } catch (err) {
      if (pid !== target) return;
      error = REFUSED;
      warn(`processor cores not set (${name}, process ${target}): ${messageOf(err)}`);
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
    const { choice, core } = current();
    return {
      // Cores that can't be read hide the setting, unless it is on: then why it does nothing.
      available: layout !== null || (choice !== "all" && error !== null),
      choice,
      core,
      cores: layout ?? [],
      allowed: layout ? threadsOf(layout, choice, core).length : 0,
      error,
    };
  }

  return {
    status,
    choose(choice, core = null) {
      kept = choice === "avoid" ? { choice, core } : { choice, core: null };
      try {
        writeAtomic(file, JSON.stringify(choice === "avoid" ? kept : { choice }));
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
    canOffer: () => (layout?.some((c) => c.efficiency) ?? false) && current().choice !== "efficiency",
  };
}
