/**
 * Teams tab — the mode and boss levels of mode › boss › teams
 * (`lib/teams/teamModes.ts`): the breadcrumb, the hub of mode cards (the game
 * modes with their art, the custom ones, Unsorted, "+ Custom mode") and a
 * mode's boss cards ("Live now" on the boss of the current rotation, "+ Add
 * boss" in a custom mode).
 */
import { useState, type ReactNode } from "react";
import { cx } from "../../design/cx.js";
import { MODE_NAME_MAX, bossLabel, liveWindow, validModeName, type BossView, type ModeView } from "../../lib/teams/teamModes.js";

/** `<img>` of an image path under the image root (`/img/<path>.webp`, the
 *  app's image cache); the initials when there is none or it fails. */
export function PlaceArt({ path, name, size, className }: { path: string | null; name: string; size: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  const box = { width: size, height: size };
  if (!path || failed) {
    return (
      <span style={box} className={cx("grid shrink-0 place-items-center rounded-lg border border-white/10 bg-white/5 font-display text-[13px] font-semibold text-white/80", className)} aria-hidden>
        {initialsOf(name)}
      </span>
    );
  }
  return <img src={`/img/${path}.webp`} alt="" style={box} className={cx("shrink-0 rounded-lg object-cover", className)} loading="lazy" draggable={false} onError={() => setFailed(true)} />;
}

/** « The Frost Legion » → « FL »; brackets left out. */
export function initialsOf(name: string): string {
  return name.replace(/\(.*?\)/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!).join("").toUpperCase() || "—";
}

/** "Teams › World Boss › Drakhan", each level but the last a link back. */
export function Breadcrumb({ trail }: { trail: Array<{ label: string; go: (() => void) | null }> }) {
  const back = trail.length > 1 ? trail[trail.length - 2]!.go : null;
  return (
    <nav aria-label="Breadcrumb" className="flex min-h-7 flex-wrap items-center gap-2 text-[12px]">
      {back && (
        <button type="button" onClick={back} aria-label="Back" className="grid h-6 w-6 place-items-center rounded-md border border-white/8 bg-white/3 text-zinc-300 hover:bg-white/6">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M7.5 2.5L4 6l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
        </button>
      )}
      {trail.map((t, i) => (
        <span key={i} className="flex items-center gap-2">
          {i > 0 && <span aria-hidden className="text-zinc-500">›</span>}
          {t.go && i < trail.length - 1
            ? <button type="button" onClick={t.go} className="text-zinc-400 hover:text-white hover:underline">{t.label}</button>
            : <span className="font-medium text-white">{t.label}</span>}
        </span>
      ))}
    </nav>
  );
}

/** A name form ("+ Custom mode", "+ Add boss"): refused names grey Add out. */
export function NameForm({ placeholder, label, onSubmit, taken }: {
  placeholder: string;
  label: string;
  /** False when the name is refused. */
  onSubmit: (name: string) => boolean;
  /** Names already in use (case ignored). */
  taken: readonly string[];
}) {
  const [draft, setDraft] = useState("");
  const n = validModeName(draft);
  const ok = !!n && !taken.some((t) => t.toLowerCase() === n.toLowerCase());
  return (
    <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); if (ok && onSubmit(draft)) setDraft(""); }}>
      <input
        value={draft}
        maxLength={MODE_NAME_MAX}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="h-7 min-w-0 flex-1 rounded-md border border-white/8 bg-black/30 px-2 text-[11.5px] text-white placeholder:text-white/45 focus:border-cyan-400/40 focus:outline-none"
      />
      <button
        type="submit"
        disabled={!ok}
        title={n && !ok ? "That name is taken" : undefined}
        className="inline-flex h-7 items-center rounded-md border border-cyan-400/40 bg-cyan-500/15 px-2.5 text-[11px] text-cyan-100 hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-40"
      >Add</button>
    </form>
  );
}

const cardClass = "flex min-h-[88px] items-center gap-3 rounded-xl border border-white/7 bg-bg-elev-2 px-3 py-2.5 text-left transition-colors hover:border-cyan-400/40 hover:bg-white/4";
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** A mode's colour (the hub's banner, as the mock-up has it); grey for a
 *  custom mode or a game mode the list doesn't know. */
const MODE_COLORS: Record<string, string> = {
  "world-boss": "#fbbf24",
  "guild-raid": "#34d399",
  "chaos-rift": "#a78bfa",
  "dimensional-singularity": "#f472b6",
  "pursuit-operation": "#fb7185",
};
export function modeColor(m: Pick<ModeView, "id" | "custom">): string {
  return (!m.custom && MODE_COLORS[m.id]) || "#a1a1aa";
}

/** A hub card: a 96 px banner tinted with the mode's colour (its art on the
 *  left, its kind on the right), then its name and counts. */
function HubCard({ color, art, kind, name, stats, live, onOpen }: {
  /** Null: the neutral banner (Unsorted). */
  color: string | null;
  art: ReactNode;
  kind: string;
  name: string;
  stats: string;
  live: string | null;
  onOpen: () => void;
}) {
  const banner = color
    ? { background: `${color}24`, borderBottom: `1px solid ${color}55` }
    : { background: "rgba(255,255,255,0.04)", borderBottom: "1px solid rgba(255,255,255,0.10)" };
  return (
    <button type="button" onClick={onOpen} className="flex flex-col overflow-hidden rounded-xl border border-white/8 bg-bg-elev-2 text-left transition-colors hover:border-cyan-400/40">
      <span style={banner} className="flex h-24 w-full items-end justify-between px-3.5 py-3">
        {art}
        <span className="text-[10px] uppercase tracking-[0.12em] text-white/75">{kind}</span>
      </span>
      <span className="flex flex-col gap-1 px-3.5 pb-3 pt-2.5">
        <span className="truncate text-[14px] text-white">{name}</span>
        <span className="text-[11px] text-zinc-400">{stats}</span>
        {live && <span className="truncate text-[10.5px] text-amber-200/90">{live}</span>}
      </span>
    </button>
  );
}

/** The hub: one card per mode, Unsorted when it holds teams, "+ Custom mode". */
export function ModeHub({ modes, teamCount, unsortedCount, now, gameModesMissing, onOpenMode, onOpenUnsorted, onAddMode }: {
  modes: readonly ModeView[];
  /** Teams per mode id, and per `mode/boss`. */
  teamCount: (modeId: string, bossId?: string | null) => number;
  unsortedCount: number;
  now: number;
  /** No `team-bosses.json` yet: say the game modes come with a data update. */
  gameModesMissing: boolean;
  onOpenMode: (modeId: string) => void;
  onOpenUnsorted: () => void;
  onAddMode: (name: string) => boolean;
}) {
  return (
    <section aria-label="Game modes" className="flex flex-col gap-3">
      <p className="max-w-3xl text-[11.5px] text-zinc-400">
        Pick a game mode, then a boss: each boss holds its own teams. A team is built for one fight — up to 4 heroes in order, each next member gets everything but the builds of the members before.
      </p>
      {gameModesMissing && (
        <p className="max-w-3xl rounded-md border border-amber-400/30 bg-amber-500/8 px-2.5 py-1.5 text-[11.5px] text-amber-100/90">
          The game modes and their bosses arrive with a game data update (Settings › Data). Until then, use custom modes; teams already placed under a boss wait under Unsorted.
        </p>
      )}
      <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}>
        {modes.map((m) => {
          const n = teamCount(m.id);
          const withTeams = m.bosses.filter((b) => teamCount(m.id, b.id) > 0).length;
          const live = m.bosses.find((b) => liveWindow(b, now));
          return (
            <HubCard
              key={m.id}
              color={modeColor(m)}
              art={<PlaceArt path={m.icon} name={m.name} size={64} />}
              kind={m.custom ? "Custom" : "Game mode"}
              name={m.name}
              stats={m.custom && m.bosses.length === 0 ? plural(n, "team") : `${plural(n, "team")} · ${withTeams} of ${m.bosses.length} boss${m.bosses.length === 1 ? "" : "es"}`}
              live={live ? `Live now: ${bossLabel(live, m)}` : null}
              onOpen={() => onOpenMode(m.id)}
            />
          );
        })}
        {unsortedCount > 0 && (
          <HubCard
            color={null}
            art={<span className="font-mono text-[30px] leading-none text-zinc-400">—</span>}
            kind="No boss"
            name="Unsorted"
            stats={`${plural(unsortedCount, "team")} without a boss · move each to its own`}
            live={null}
            onOpen={onOpenUnsorted}
          />
        )}
        <div className="flex min-h-[150px] flex-col justify-center gap-1.5 rounded-xl border border-dashed border-white/12 px-3.5 py-3">
          <span className="text-[12px] text-white">+ Custom mode</span>
          <span className="text-[10.5px] text-zinc-400">For a fight the list doesn't have (Arena, a tower floor…). Add bosses to it, or keep its teams in it directly.</span>
          <NameForm placeholder="Mode name" label="Custom mode name" onSubmit={onAddMode} taken={modes.map((m) => m.name)} />
        </div>
      </div>
    </section>
  );
}

/** A mode's boss cards, "+ Add boss" in a custom mode. */
export function BossGrid({ mode, teamCount, now, onOpenBoss, onAddBoss, onRemoveBoss }: {
  mode: ModeView;
  teamCount: (bossId: string) => number;
  now: number;
  onOpenBoss: (bossId: string) => void;
  onAddBoss?: (name: string) => boolean;
  /** A custom boss only — its teams fall to Unsorted. */
  onRemoveBoss?: (bossId: string) => void;
}) {
  const [confirm, setConfirm] = useState<string | null>(null);
  if (mode.bosses.length === 0 && !onAddBoss) {
    return <p className="text-[11.5px] italic text-zinc-400">No boss in this mode.</p>;
  }
  return (
    <div className="grid gap-2.5" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))" }}>
      {/* The bosses with a team first (the mock-up), the list's order kept within. */}
      {[...mode.bosses].sort((x, y) => Number(teamCount(y.id) > 0) - Number(teamCount(x.id) > 0)).map((b: BossView) => {
        const n = teamCount(b.id);
        const live = !!liveWindow(b, now);
        const label = bossLabel(b, mode);
        return (
          <div key={b.id} className="relative">
            <button type="button" onClick={() => onOpenBoss(b.id)} className={cx(cardClass, "w-full", live && "border-amber-400/35")}>
              <PlaceArt path={b.image} name={b.name} size={56} />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-[13px] font-semibold text-white" title={label}>{label}</span>
                <span className={cx("text-[11px]", n > 0 ? "text-zinc-300" : "text-zinc-500")}>{n > 0 ? plural(n, "team") : "No team yet"}</span>
                {live && <span className="self-start rounded bg-amber-400/14 px-1.5 py-px text-[9.5px] uppercase tracking-wider text-amber-200">Live now</span>}
              </span>
            </button>
            {onRemoveBoss && (
              <button
                type="button"
                onClick={() => { if (confirm === b.id) onRemoveBoss(b.id); else setConfirm(b.id); }}
                onBlur={() => setConfirm(null)}
                title={confirm === b.id ? "Click again to delete this boss" : "Delete this boss (its teams go to Unsorted)"}
                className={cx("absolute right-1.5 top-1.5 rounded px-1.5 text-[10px]", confirm === b.id ? "bg-rose-500/20 text-rose-200" : "text-zinc-500 hover:text-rose-300")}
              >{confirm === b.id ? "Delete?" : "✕"}</button>
            )}
          </div>
        );
      })}
      {onAddBoss && (
        <div className="flex min-h-[88px] flex-col justify-center gap-1.5 rounded-xl border border-dashed border-white/12 px-3 py-2.5">
          <span className="text-[12px] text-white">+ Add boss</span>
          <span className="text-[10.5px] text-zinc-400">Optional in a custom mode: without bosses, its teams sit in the mode itself.</span>
          <NameForm placeholder="Boss name" label="Boss name" onSubmit={onAddBoss} taken={mode.bosses.map((b) => b.name)} />
        </div>
      )}
    </div>
  );
}
