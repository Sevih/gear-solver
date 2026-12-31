/**
 * Heroes › Stats and gear: the window a gear slot of a card opens, to equip a
 * piece on the hero or take theirs off, in the captured snapshot (`equip.ts`),
 * never in the game.
 */
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { effectiveCharacter, type Character, type GameData, type Inventory } from "@gear-solver/core";
import { cx } from "../../design/cx.js";
import { toUiPiece } from "../../design/adapter.js";
import { GearCardPanel } from "../../design/GearCard.js";
import type { SlotId } from "../../design/tokens.js";
import { EQUIP_FAILURE, equipPieces, type EquipOutcome } from "../../equip.js";
import { displayNameOf } from "../../lib/heroes/heroName.js";
import { SLOT_LABEL, slotChoices } from "../../lib/heroes/slotChoices.js";
import { Modal } from "../../design/Modal.js";
import { VirtualGearGrid } from "../inventory/VirtualGearGrid.js";
import { CloseIcon } from "../../design/Icons.js";

const BUTTON = "rounded-md border px-3 py-1.5 text-[12.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-40";

export function SlotPicker({ hero, slot, inventory, game, claimedBy, blockedReason, onDone, onClose }: {
  hero: Character;
  slot: SlotId;
  inventory: Inventory;
  game: GameData;
  /** Unapplied Worklist reservations, pieceUid → heroUid. */
  claimedBy: Readonly<Record<string, string>>;
  /** Why nothing can be written now (`applyBlockedReason`), null when it can. */
  blockedReason: string | null;
  /** The snapshot was rewritten: read it again. */
  onDone: () => void;
  /** Stable: the Escape listener is keyed on it. */
  onClose: () => void;
}) {
  const [freeOnly, setFreeOnly] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Exclude<EquipOutcome, "ok"> | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const nameOf = (c: Character) => displayNameOf(c, effectiveCharacter(c, game.characters).def);
  const charsByUid = useMemo(() => new Map(inventory.characters.map((c) => [c.uid, c])), [inventory]);
  const choices = useMemo(() => slotChoices(inventory.gear, hero, slot, game).map((g) => toUiPiece(g, game)), [inventory, hero, slot, game]);
  const worn = choices.find((p) => p.equippedBy === hero.uid) ?? null;
  const shown = useMemo(() => choices.filter((p) => p.equippedBy !== hero.uid && (!freeOnly || !p.equippedBy)), [choices, freeOnly, hero.uid]);
  const piece = shown.find((p) => p.id === picked) ?? null;
  const wearer = piece?.equippedBy ? charsByUid.get(piece.equippedBy) ?? null : null;
  const claimer = piece && claimedBy[piece.id] !== undefined && claimedBy[piece.id] !== hero.uid ? charsByUid.get(claimedBy[piece.id]!) ?? null : null;

  const write = async (uids: string[], takeOff: string[]) => {
    setBusy(true); setFailed(null);
    const outcome = await equipPieces(game, uids, hero.uid, takeOff);
    setBusy(false);
    if (outcome !== "ok") { setFailed(outcome); return; }
    onDone();
    onClose();
  };
  const off = busy || blockedReason != null;

  return createPortal(
    <Modal label={`${nameOf(hero)}: ${SLOT_LABEL[slot]}`} onBackdrop={() => { if (!busy) onClose(); }}>
      <div className="flex h-[min(680px,90vh)] w-full max-w-6xl flex-col rounded-xl border border-white/10 bg-zinc-950 p-4 shadow-[0_20px_60px_-15px_rgba(0,0,0,0.8)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <h3 className="font-display text-[14px] font-semibold text-white">{nameOf(hero)}: {SLOT_LABEL[slot]}</h3>
          <label className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-white/80">
            <input type="checkbox" checked={freeOnly} onChange={(e) => setFreeOnly(e.target.checked)} className="accent-cyan-400" />
            Only pieces nobody wears
          </label>
          <span className="text-[12px] text-white/65">{shown.length} piece{shown.length === 1 ? "" : "s"}</span>
          <button type="button" onClick={onClose} disabled={busy} className="-my-1.5 -mr-1.5 ml-auto grid h-7 w-7 place-items-center rounded-md text-white/65 hover:bg-white/8 hover:text-white disabled:opacity-40" aria-label="Close"><CloseIcon /></button>
        </div>
        <div className="mt-3 flex min-h-0 flex-1 gap-3">
          <div className="w-64 shrink-0">
            <GearCardPanel piece={worn} equippedChar={worn ? hero : null} game={game} effects="card" compact fluid emptyLabel="Nothing worn here" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            {shown.length > 0
              ? <VirtualGearGrid items={shown} selectedId={picked} onSelect={setPicked} charsByUid={charsByUid} />
              : <p className="m-auto text-[12.5px] text-white/70">{freeOnly && choices.length > (worn ? 1 : 0) ? "Every other piece is worn." : "No other piece fits here."}</p>}
          </div>
          <div className="w-64 shrink-0">
            <GearCardPanel piece={piece} equippedChar={wearer} game={game} effects="card" compact fluid emptyLabel="No piece picked" emptyHint="Click a piece to see it here." />
          </div>
        </div>
        {(blockedReason || failed || wearer || claimer) && (
          <p className={cx("mt-3 text-[12.5px] leading-snug", failed ? "text-rose-300" : "text-amber-300/90")}>
            {failed ? EQUIP_FAILURE[failed] : blockedReason ?? [
              wearer && `${nameOf(wearer)} wears this piece and will lose it.`,
              claimer && `The Worklist keeps it for ${nameOf(claimer)}.`,
            ].filter(Boolean).join(" ")}
          </p>
        )}
        <div className="mt-3 flex items-center gap-2">
          <span className="mr-auto text-[12px] text-white/65">Only the local capture is rewritten, never the game: move the piece in-game yourself.</span>
          {worn && (
            <button type="button" disabled={off} onClick={() => void write([], [worn.id])} className={cx(BUTTON, "border-white/10 bg-white/4 text-zinc-300 hover:bg-white/8")}>
              Take off
            </button>
          )}
          <button type="button" disabled={off || !piece} onClick={() => { if (piece) void write([piece.id], []); }} className={cx(BUTTON, "border-cyan-400/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25")}>
            {busy ? "Applying…" : "Equip"}
          </button>
        </div>
      </div>
    </Modal>,
    document.body,
  );
}
