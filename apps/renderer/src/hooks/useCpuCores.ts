/** « Processor cores » for Settings › Solver: read at launch, changed there. */
import { useCallback, useEffect, useState } from "react";
import { cpuCores, type CoreChoice, type CpuCoresStatus } from "../lib/cpuCores.js";

export interface CpuCoresSetting {
  /** Null until read, or where the setting doesn't exist. */
  status: CpuCoresStatus | null;
  /** `core`: the one to leave out, with « avoid ». */
  choose: (choice: CoreChoice, core?: number) => void;
  /** Ask again: the desktop app retries cores it could not read. */
  refresh: () => void;
}

export function useCpuCores(): CpuCoresSetting {
  const [status, setStatus] = useState<CpuCoresStatus | null>(null);
  useEffect(() => {
    let live = true;
    void cpuCores().then((s) => { if (live) setStatus(s); });
    return () => { live = false; };
  }, []);
  const choose = useCallback((choice: CoreChoice, core?: number) => {
    void cpuCores(choice, core).then((s) => { if (s) setStatus(s); });
  }, []);
  const refresh = useCallback(() => {
    void cpuCores().then((s) => { if (s) setStatus(s); });
  }, []);
  return { status, choose, refresh };
}
