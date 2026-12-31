/**
 * The last solve's diagnostic snapshot (`gs.debug.solver` on), for Settings ›
 * Advanced › Copy debug info. In memory: gone with the app.
 */
import type { SolveDebugInfo } from "./orchestrator.js";

let last: SolveDebugInfo | null = null;
export const setLastSolveDebug = (info: SolveDebugInfo | null): void => { last = info; };
export const lastSolveDebug = (): SolveDebugInfo | null => last;
