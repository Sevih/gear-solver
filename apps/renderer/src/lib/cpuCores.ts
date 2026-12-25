/**
 * Client for `/api/cpu-cores` — « Processor cores » in Settings › Solver. The
 * desktop app keeps the choice and holds the window on those cores
 * (apps/desktop/src/cpu-cores.ts); here the solver's worker count follows
 * (`setAllowedCores`). Hidden where the route is absent (Vite) or outside
 * Windows.
 */
import { setAllowedCores } from "./settings.js";

export type CoreChoice = "all" | "efficiency" | "avoid";

/** A physical core: its logical processors, numbered as Windows does. */
export interface Core {
  threads: number[];
  efficiency: boolean;
}

export interface CpuCoresStatus {
  available: boolean;
  choice: CoreChoice;
  /** The core left out with « avoid », null with the others. */
  core: number | null;
  /** A core's number is its place here; empty when Windows did not list them. */
  cores: Core[];
  /** Logical processors the choice leaves to the app. */
  allowed: number;
  /** Why the choice is not in force, null when it is. */
  error: string | null;
}

/** Ask for the state, or change the choice (`core`: the one to leave out, with
 *  « avoid »). Null when there is no such setting. */
export async function cpuCores(choice?: CoreChoice, core?: number): Promise<CpuCoresStatus | null> {
  const r = await fetch("/api/cpu-cores", choice === undefined ? undefined : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ choice, core }),
  }).catch(() => null);
  if (!r?.ok) return null;
  const status = (await r.json()) as CpuCoresStatus;
  setAllowedCores(status.choice !== "all" && status.error === null && status.allowed > 0 ? status.allowed : null);
  return status;
}
