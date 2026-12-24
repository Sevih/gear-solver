/**
 * Client for `/api/cpu-cores` — « Processor cores » in Settings › Solver. The
 * desktop app keeps the choice and holds the window on those cores
 * (apps/desktop/src/cpu-cores.ts); here the solver's worker count follows
 * (`setAllowedCores`). Hidden where the route is absent (Vite) or the PC has
 * one kind of cores.
 */
import { setAllowedCores } from "./settings.js";

export type CoreChoice = "all" | "efficiency";

export interface CpuCoresStatus {
  available: boolean;
  choice: CoreChoice;
  efficiencyCores: number;
  totalCores: number;
  /** Why the choice is not in force, null when it is. */
  error: string | null;
}

/** Ask for the state, or change the choice. Null when there is no such setting. */
export async function cpuCores(choice?: CoreChoice): Promise<CpuCoresStatus | null> {
  const r = await fetch("/api/cpu-cores", choice === undefined ? undefined : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ choice }),
  }).catch(() => null);
  if (!r?.ok) return null;
  const status = (await r.json()) as CpuCoresStatus;
  setAllowedCores(status.choice === "efficiency" && status.error === null && status.efficiencyCores > 0 ? status.efficiencyCores : null);
  return status;
}
