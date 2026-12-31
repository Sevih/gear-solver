/**
 * Teams tab — the mode and boss levels of mode › boss › teams
 * (`lib/teams/teamModes.ts`): the breadcrumb, the hub of mode cards (the game
 * modes with their art, the custom ones, Unsorted, "+ Custom mode") and a
 * mode's boss cards ("Live now" on the boss of the current rotation, "+ Add
 * boss" in a custom mode). The cards follow the site's hubs (sevih, 21/12): a
 * mode is a guide category's card (its icon whole in a tinted tile), a boss
 * card takes its art's own shape — a banner for World Boss and Guild Raid, a
 * standing portrait for Chaos Rift, an icon tile for the rest.
 */
import { useState, type CSSProperties, type ReactNode } from "react";
import { cx } from "../../design/cx.js";
import {
  ART_RATIO, MODE_NAME_MAX, artShape, bossCardShape, bossLabel, liveWindow, validModeName, type BossView, type ModeView,
} from "../../lib/teams/teamModes.js";
import { CloseIcon } from "../../design/Icons.js";

/** `/img/<path>.webp` (the app's image cache). */
const imgSrc = (path: string) => `/img/${path}.webp`;

/** `<img>` of an image path under the image root, `size` px high, drawn by
 *  its shape (`artShape`): a banner at its own width, a portrait cut to a
 *  square on its upper part (the boss's head), an icon whole; the initials
 *  when there is none or it fails. */
export function PlaceArt({ path, name, size, className }: { path: string | null; name: string; size: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!path || failed) {
    return (
      <span style={{ width: size, height: size }} className={cx("grid shrink-0 place-items-center rounded-lg border border-white/10 bg-white/5 font-display text-[13px] font-semibold text-white/80", className)} aria-hidden>
        {initialsOf(name)}
      </span>
    );
  }
  const shape = artShape(path);
  const box = { width: shape === "banner" ? Math.round(size * ART_RATIO.banner) : size, height: size };
  const fit = shape === "icon" ? "object-contain" : shape === "portrait" ? "object-cover object-[50%_22%]" : "object-cover";
  return <img src={imgSrc(path)} alt="" style={box} className={cx("shrink-0 rounded-lg", fit, className)} loading="lazy" draggable={false} onError={() => setFailed(true)} />;
}

/** A boss's element, the game's turn icon (`light` → `IG_Turn_Element_Light`). */
function ElementMark({ element, className }: { element: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!element || failed) return null;
  const file = element.charAt(0).toUpperCase() + element.slice(1).toLowerCase();
  return (
    <img
      src={imgSrc(`ui/elem/IG_Turn_Element_${file}`)}
      alt={element}
      title={element}
      className={cx("h-5 w-5 object-contain drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]", className)}
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}

/** « The Frost Legion » → « FL »; brackets left out. */
export function initialsOf(name: string): string {
  return name.replace(/\(.*?\)/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!).join("").toUpperCase() || "—";
}

/** "Teams › World Boss › Drakhan", each level but the last a link back. */
export function Breadcrumb({ trail }: { trail: Array<{ label: string; go: (() => void) | null }> }) {
  const back = trail.length > 1 ? trail[trail.length - 2]!.go : null;
  return (
    <nav aria-label="Breadcrumb" className="flex min-h-7 flex-wrap items-center gap-2 text-[12.5px]">
      {back && (
        <button type="button" onClick={back} aria-label="Back" className="grid h-6 w-6 place-items-center rounded-md border border-white/8 bg-white/3 text-zinc-300 hover:bg-white/6">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M7.5 2.5L4 6l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
        </button>
      )}
      {trail.map((t, i) => (
        <span key={i} className="flex items-center gap-2">
          {i > 0 && <span aria-hidden className="text-zinc-400">›</span>}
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
        className="h-7 min-w-0 flex-1 rounded-md border border-white/8 bg-black/30 px-2 text-[12.5px] text-white placeholder:text-white/65 focus:border-cyan-400/40 focus:outline-none"
      />
      <button
        type="submit"
        disabled={!ok}
        title={n && !ok ? "That name is taken" : undefined}
        className="inline-flex h-7 items-center rounded-md border border-cyan-400/40 bg-cyan-500/15 px-2.5 text-[12px] text-cyan-100 hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-40"
      >Add</button>
    </form>
  );
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** A mode's colour (its card's accent); grey for a custom mode or a game mode
 *  the list doesn't know. */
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

/** A hub card, as the site's guide categories: the mode's icon whole in a
 *  48 px tile tinted with its colour, its name and team count, a line under;
 *  the border and a glow take the colour on hover. */
function HubCard({ color, art, name, count, stats, live, onOpen }: {
  color: string;
  /** The tile's content: the icon, or a mark. */
  art: ReactNode;
  name: string;
  /** « 2 teams ». */
  count: string;
  /** What follows the count, empty for nothing. */
  stats: string;
  live: string | null;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      style={{ "--accent": color } as CSSProperties}
      className="group relative flex items-start gap-4 overflow-hidden rounded-xl border border-white/8 bg-bg-elev-2 p-4 text-left transition-[transform,border-color,box-shadow] duration-150 hover:-translate-y-px hover:border-(--accent)/55 hover:shadow-[0_0_22px_-8px_var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60"
    >
      <span className="relative grid h-12 w-12 shrink-0 place-items-center rounded-lg border border-(--accent)/40 bg-linear-to-br from-(--accent)/22 to-transparent">
        {art}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-[14px] font-semibold text-white">{name}</span>
        <span className="text-[12.5px] text-zinc-300">{[count, stats].filter(Boolean).join(" · ")}</span>
        {live && <span className="text-[12.5px] text-amber-200">{live}</span>}
      </span>
    </button>
  );
}

/** A mode's icon in a hub tile: whole, whatever its size. */
function TileArt({ path, name }: { path: string | null; name: string }) {
  const [failed, setFailed] = useState(false);
  if (!path || failed) return <span className="font-display text-[14px] font-semibold text-white/85" aria-hidden>{initialsOf(name)}</span>;
  return <img src={imgSrc(path)} alt="" aria-hidden className="absolute inset-0 h-full w-full object-contain p-1" loading="lazy" draggable={false} onError={() => setFailed(true)} />;
}

/** The hub: one card per mode (live ones first), Unsorted when it holds teams, then "Custom mode". */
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
  // What is running now first, then the modes with teams, the list's order kept within.
  const weight = (m: ModeView) => (m.bosses.some((x) => liveWindow(x, now)) ? 2 : 0) + (teamCount(m.id) > 0 ? 1 : 0);
  const shown = [...modes].sort((a, b) => weight(b) - weight(a));
  return (
    <section aria-label="Game modes" className="flex flex-col gap-3">
      {gameModesMissing && (
        <p className="max-w-3xl rounded-md border border-amber-400/30 bg-amber-500/8 px-2.5 py-1.5 text-[12.5px] text-amber-100/90">
          The game modes and their bosses arrive with a game data update (Settings › Data). Until then, use custom modes; teams already placed under a boss wait under Unsorted.
        </p>
      )}
      <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))" }}>
        {shown.map((m) => {
          const n = teamCount(m.id);
          const withTeams = m.bosses.filter((b) => teamCount(m.id, b.id) > 0).length;
          const live = m.bosses.find((b) => liveWindow(b, now));
          return (
            <HubCard
              key={m.id}
              color={modeColor(m)}
              art={<TileArt path={m.icon} name={m.name} />}
              name={m.name}
              count={n === 0 ? "No team yet" : plural(n, "team")}
              stats={m.bosses.length === 0
                ? (m.custom ? "Custom mode · its teams sit in it" : "No boss yet")
                : `${m.custom ? "Custom mode · " : ""}${n === 0 ? "" : `${withTeams} of ${m.bosses.length} boss${m.bosses.length === 1 ? "" : "es"}`}`}
              live={live ? `Live now: ${bossLabel(live, m)}` : null}
              onOpen={() => onOpenMode(m.id)}
            />
          );
        })}
        {unsortedCount > 0 && (
          <HubCard
            color="#a1a1aa"
            art={<span className="text-[22px] leading-none text-zinc-400" aria-hidden>—</span>}
            name="Unsorted"
            count={plural(unsortedCount, "team")}
            stats="Teams without a boss · move each to its own"
            live={null}
            onOpen={onOpenUnsorted}
          />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[12.5px] text-zinc-300">
        <p className="min-w-0">Each boss holds its own teams. In a team, each hero is built with what the ones before leave.</p>
        <details className="ml-auto">
          <summary className="cursor-pointer text-cyan-200 hover:text-white">Custom mode</summary>
          <div className="mt-2 flex w-80 max-w-full flex-col gap-2">
            <span>For a fight the list doesn't have (Arena, a tower floor…). Add bosses to it, or keep its teams in it directly.</span>
            <NameForm placeholder="Mode name" label="Custom mode name" onSubmit={onAddMode} taken={modes.map((m) => m.name)} />
          </div>
        </details>
      </div>
    </section>
  );
}

/** One boss card's content, whatever its shape. */
interface BossCardProps {
  boss: BossView;
  label: string;
  teams: number;
  live: boolean;
  onOpen: () => void;
}

const teamsLine = (n: number) => (n > 0 ? plural(n, "team") : "No team yet");
const LiveBadge = ({ className }: { className?: string }) => (
  <span className={cx("rounded bg-amber-400/90 px-1.5 py-px text-[12px] font-semibold text-zinc-950", className)}>Live now</span>
);

/** A banner card (World Boss, Guild Raid), as the site's banner hubs: the
 *  banner at its own 300 × 128, a veil from the foot, the name and the teams
 *  over it; the boss of the rotation ringed. */
function BannerBossCard({ boss, label, teams, live, onOpen }: BossCardProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={label}
      className={cx(
        "group relative block aspect-300/128 w-[300px] max-w-full shrink-0 overflow-hidden rounded-lg text-left transition-shadow",
        live ? "shadow-lg shadow-amber-400/20 ring-2 ring-amber-400/80" : "ring-1 ring-white/10 hover:ring-cyan-400/60",
      )}
    >
      <BossImage path={boss.image} name={boss.name} className="transition-transform duration-300 group-hover:scale-105" />
      <span className="absolute inset-0 bg-linear-to-t from-bg-app/95 via-bg-app/40 to-bg-app/5" aria-hidden />
      <span className="absolute left-2 top-1.5"><ElementMark element={boss.element} /></span>
      {live && <LiveBadge className="absolute right-2 top-2" />}
      <span className="absolute inset-x-0 bottom-0 flex flex-col px-3 pb-2">
        <span className="line-clamp-2 text-[13px] font-semibold leading-tight text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">{label}</span>
        <span className={cx("text-[12px] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]", teams > 0 ? "text-zinc-200" : "text-zinc-400")}>{teamsLine(teams)}</span>
      </span>
    </button>
  );
}

/** A portrait card (Chaos Rift), as the site's Chaos Rift hub: the standing
 *  portrait at 1 : 2, the element in the top corner, the name on a scrim. */
function PortraitBossCard({ boss, label, teams, live, onOpen }: BossCardProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={label}
      className={cx(
        "group relative block aspect-1/2 w-28 shrink-0 overflow-hidden rounded-md border text-left transition-colors",
        live ? "border-amber-400/80 shadow-lg shadow-amber-400/20" : "border-white/10 hover:border-cyan-400/60",
      )}
    >
      <BossImage path={boss.image} name={boss.name} className="transition-transform duration-200 group-hover:scale-[1.03]" />
      <span className="absolute right-1 top-1"><ElementMark element={boss.element} /></span>
      {live && <LiveBadge className="absolute left-1 top-1.5" />}
      <span className="absolute inset-x-0 bottom-0 flex flex-col items-center bg-linear-to-t from-black/90 via-black/60 to-transparent px-1 pb-1.5 pt-6 text-center">
        <span className="text-[12.5px] font-semibold leading-tight text-white wrap-break-word">{label}</span>
        <span className={cx("text-[12px]", teams > 0 ? "text-zinc-200" : "text-zinc-400")}>{teamsLine(teams)}</span>
      </span>
    </button>
  );
}

/** An icon card (Dimensional Singularity, a custom boss, any art the list
 *  doesn't know): the art whole in a tile, the name and teams beside it. */
function IconBossCard({ boss, label, teams, live, onOpen }: BossCardProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={label}
      className={cx(
        "flex min-h-[80px] w-full items-center gap-3 rounded-xl border bg-bg-elev-2 px-3 py-2.5 text-left transition-colors hover:border-cyan-400/40 hover:bg-white/4",
        live ? "border-amber-400/35" : "border-white/7",
      )}
    >
      <span className="relative grid h-14 w-14 shrink-0 place-items-center rounded-lg border border-white/10 bg-linear-to-br from-white/8 to-transparent">
        <TileArt path={boss.image} name={boss.name} />
        <span className="absolute -right-1.5 -top-1.5"><ElementMark element={boss.element} className="h-4 w-4" /></span>
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="line-clamp-2 text-[13px] font-semibold leading-tight text-white">{label}</span>
        <span className={cx("text-[12px]", teams > 0 ? "text-zinc-300" : "text-zinc-400")}>{teamsLine(teams)}</span>
        {live && <LiveBadge className="self-start" />}
      </span>
    </button>
  );
}

/** A boss card's art filling the card; its initials on a plain ground when
 *  there is none or it fails. */
function BossImage({ path, name, className }: { path: string | null; name: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!path || failed) {
    return <span className="absolute inset-0 grid place-items-center bg-white/5 font-display text-[20px] font-semibold text-white/60" aria-hidden>{initialsOf(name)}</span>;
  }
  return <img src={imgSrc(path)} alt="" aria-hidden className={cx("absolute inset-0 h-full w-full object-cover", className)} loading="lazy" draggable={false} onError={() => setFailed(true)} />;
}

const BOSS_CARD = { banner: BannerBossCard, portrait: PortraitBossCard, icon: IconBossCard } as const;

/** A mode's boss cards, in the shape of their art (`bossCardShape`), "+ Add
 *  boss" in a custom mode. */
export function BossGrid({ mode, teamCount, now, drawn = null, onOpenBoss, onAddBoss, onRemoveBoss }: {
  mode: ModeView;
  teamCount: (bossId: string) => number;
  now: number;
  /** The bosses of the current draw (Chaos Rift): first, the others greyed. */
  drawn?: ReadonlySet<string> | null;
  onOpenBoss: (bossId: string) => void;
  onAddBoss?: (name: string) => boolean;
  /** A custom boss only — its teams fall to Unsorted. */
  onRemoveBoss?: (bossId: string) => void;
}) {
  const [confirm, setConfirm] = useState<string | null>(null);
  if (mode.bosses.length === 0 && !onAddBoss) {
    return <p className="text-[12.5px] text-zinc-400">No boss in this mode.</p>;
  }
  const shape = bossCardShape(mode);
  const Card = BOSS_CARD[shape];
  return (
    <div
      className={shape === "icon" ? "grid gap-2.5" : cx("flex flex-wrap", shape === "banner" ? "gap-3" : "gap-2")}
      style={shape === "icon" ? { gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))" } : undefined}
    >
      {/* The bosses with a team first (the mock-up), the list's order kept within. */}
      {[...mode.bosses].sort((x, y) => (drawn ? Number(drawn.has(y.id)) - Number(drawn.has(x.id)) : 0) || Number(teamCount(y.id) > 0) - Number(teamCount(x.id) > 0)).map((b: BossView) => (
        <div key={b.id} className={cx("relative", drawn && !drawn.has(b.id) && "opacity-40 grayscale transition hover:opacity-100 hover:grayscale-0")}>
          <Card boss={b} label={bossLabel(b, mode)} teams={teamCount(b.id)} live={!!liveWindow(b, now)} onOpen={() => onOpenBoss(b.id)} />
          {onRemoveBoss && (
            <button
              type="button"
              onClick={() => { if (confirm === b.id) onRemoveBoss(b.id); else setConfirm(b.id); }}
              onBlur={() => setConfirm(null)}
              title={confirm === b.id ? "Click again to delete this boss" : "Delete this boss (its teams go to Unsorted)"}
              className={cx("absolute right-1.5 top-1.5 rounded px-1.5 text-[12px]", confirm === b.id ? "bg-rose-500/20 text-rose-200" : "text-zinc-400 hover:text-rose-300")}
            >{confirm === b.id ? "Delete?" : <CloseIcon className="h-3 w-3" />}</button>
          )}
        </div>
      ))}
      {onAddBoss && (
        <div className="flex min-h-[80px] flex-col justify-center gap-1.5 rounded-xl border border-dashed border-white/12 px-3 py-2.5">
          <span className="text-[12.5px] text-white">+ Add boss</span>
          <span className="text-[12px] text-zinc-400">Optional in a custom mode: without bosses, its teams sit in the mode itself.</span>
          <NameForm placeholder="Boss name" label="Boss name" onSubmit={onAddBoss} taken={mode.bosses.map((b) => b.name)} />
        </div>
      )}
    </div>
  );
}
