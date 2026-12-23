/** A red cross over a portrait: the hero can't be used any more. The count or
 *  the text beside it says why. */
import type { ReactNode } from "react";

export function CrossedOut({ on, children }: { on: boolean; children: ReactNode }) {
  if (!on) return <>{children}</>;
  return (
    <span className="relative inline-flex shrink-0">
      <span className="inline-flex opacity-75">{children}</span>
      <svg viewBox="0 0 24 24" aria-hidden="true" data-crossed="" className="pointer-events-none absolute inset-0 h-full w-full">
        <path d="M4 4 20 20M20 4 4 20" stroke="#000" strokeOpacity=".7" strokeWidth="4" strokeLinecap="round" />
        <path d="M4 4 20 20M20 4 4 20" stroke="#f43f5e" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    </span>
  );
}
