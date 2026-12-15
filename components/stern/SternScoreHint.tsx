"use client";

// ⭐ „von Stern“: zeigt neben einem Score-Feld den Stern-Score dieses Platzes (Spieler + Flipper + Runde).
// Gespeichert wird NICHTS automatisch: „übernehmen“ schreibt den Wert nur ins Feld – speichern macht der Mensch
// (Admin: Feld verlassen/Enter wie immer · Handy: Speichern-Knopf). So kann z. B. bei Round the Pinball ein besserer
// Wert vom letzten, abgebrochenen Spiel (kennt Stern nicht) stattdessen eingetragen werden.
//
// Alle Hinweise eines Turniers teilen sich EINE Abfrage (/api/public/stern-scores, alle 30 s).

import { useEffect, useRef, useState } from "react";

type Slot = { score: number; when: string };
type Entry = { slots: Record<string, Slot>; listeners: Set<() => void>; timer: ReturnType<typeof setInterval> | null };

const POLL_MS = 30 * 1000;
const store = new Map<string, Entry>();

async function refresh(code: string) {
  const e = store.get(code);
  if (!e) return;
  try {
    const j = (await (await fetch(`/api/public/stern-scores?code=${encodeURIComponent(code)}&ts=${Date.now()}`, { cache: "no-store" })).json()) as {
      ok?: boolean;
      slots?: Record<string, Slot>;
    };
    if (j?.ok && j.slots) {
      e.slots = j.slots;
      e.listeners.forEach((l) => l());
    }
  } catch {
    /* Stern ist Zusatz – Fehler ignorieren */
  }
}

/** Stern-Score eines Platzes (oder null) – teilt sich die Abfrage mit allen anderen Hinweisen des Turniers */
export function useSternSlot(code: string, matchId: string, playerId: string): Slot | null {
  const [, force] = useState(0);
  useEffect(() => {
    if (!code) return;
    let e = store.get(code);
    if (!e) {
      e = { slots: {}, listeners: new Set(), timer: null };
      store.set(code, e);
    }
    const l = () => force((x) => x + 1);
    e.listeners.add(l);
    if (!e.timer) {
      void refresh(code);
      e.timer = setInterval(() => void refresh(code), POLL_MS);
    }
    return () => {
      const cur = store.get(code);
      if (!cur) return;
      cur.listeners.delete(l);
      if (!cur.listeners.size && cur.timer) {
        clearInterval(cur.timer);
        cur.timer = null;
      }
    };
  }, [code]);
  return store.get(code)?.slots[`${matchId}|${playerId}`] ?? null;
}

const fmt = new Intl.NumberFormat("de-DE");

/** Admin: kleiner Knopf „⭐ 120.450.000“ neben dem Score-Feld → Wert ins Feld (danach Feld verlassen = speichern) */
export function SternScoreHint({
  code,
  matchId,
  playerId,
  current,
  onUse,
}: {
  code: string;
  matchId: string;
  playerId: string;
  /** Wert, der gerade im Feld steht (eingetippt oder gespeichert) */
  current: number | null;
  onUse: (score: number) => void;
}) {
  const slot = useSternSlot(code, matchId, playerId);
  const ref = useRef<HTMLButtonElement>(null);
  if (!slot || slot.score === current) return null;
  return (
    <button
      ref={ref}
      type="button"
      onClick={() => {
        onUse(slot.score);
        // Feld daneben fokussieren: Enter oder Verlassen speichert wie gewohnt
        const input = ref.current?.parentElement?.querySelector("input");
        window.setTimeout(() => input?.focus(), 0);
      }}
      title="Stern-Score ins Feld übernehmen – danach Enter oder Feld verlassen zum Speichern"
      className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-amber-300 bg-amber-50 px-1.5 text-[10px] font-semibold tabular-nums text-amber-900 hover:bg-amber-100 sm:text-xs"
    >
      ⭐ {fmt.format(slot.score)}
    </button>
  );
}

/**
 * Handy: Zeile unter dem Score-Feld. autoFill = Durchgang vorbei und Feld leer → Stern-Wert einmal ins Feld
 * (nicht gespeichert); der Spieler speichert ihn oder tippt einen besseren Wert vom letzten Spiel ein.
 */
export function SternPhoneHint({
  code,
  matchId,
  playerId,
  current,
  autoFill,
  onUse,
}: {
  code: string;
  matchId: string;
  playerId: string;
  current: number | null;
  autoFill: boolean;
  onUse: (score: number) => void;
}) {
  const slot = useSternSlot(code, matchId, playerId);
  const filled = useRef<number | null>(null);
  useEffect(() => {
    if (autoFill && slot && current === null && filled.current !== slot.score) {
      filled.current = slot.score;
      onUse(slot.score);
    }
  }, [autoFill, slot, current, onUse]);
  if (!slot) return null;
  const same = current === slot.score;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-2 py-1 text-xs text-amber-900">
      <span className="font-semibold">⭐ von Stern: {fmt.format(slot.score)}</span>
      {same ? (
        <span className="text-amber-800">– prüfen und speichern, oder besseren Wert vom letzten Spiel eintippen</span>
      ) : (
        <button type="button" onClick={() => onUse(slot.score)} className="rounded-full border border-amber-400 bg-white px-2 py-0.5 font-semibold">
          übernehmen
        </button>
      )}
    </div>
  );
}
