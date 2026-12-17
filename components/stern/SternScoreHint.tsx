"use client";

// ⭐ „von Stern“: zeigt neben einem Score-Feld den Stern-Score dieses Platzes (Spieler + Flipper + Runde).
// Gespeichert wird NICHTS automatisch: „übernehmen“ schreibt den Wert nur ins Feld – speichern macht der Mensch
// (Admin: Feld verlassen/Enter wie immer · Handy: Speichern-Knopf). So kann z. B. bei Round the Pinball ein besserer
// Wert vom letzten, abgebrochenen Spiel (kennt Stern nicht) stattdessen eingetragen werden.
//
// Alle Hinweise eines Turniers teilen sich EINE Abfrage (/api/public/stern-scores, alle 30 s).

import { createContext, useContext, useEffect, useRef, useState } from "react";

type Slot = { score: number; when: string };
type Entry = {
  active: boolean;
  slots: Record<string, Slot>;
  /** 🏆 Finale-Plätze ("final:<kind>:<ref>") mit gerade laufender Stern-Liste */
  finalOpen: string[];
  listeners: Set<() => void>;
  timer: ReturnType<typeof setInterval> | null;
};

const POLL_MS = 30 * 1000;
const store = new Map<string, Entry>();

async function refresh(code: string) {
  const e = store.get(code);
  if (!e) return;
  try {
    const j = (await (await fetch(`/api/public/stern-scores?code=${encodeURIComponent(code)}&ts=${Date.now()}`, { cache: "no-store" })).json()) as {
      ok?: boolean;
      active?: boolean;
      slots?: Record<string, Slot>;
      finalOpen?: string[];
    };
    if (j?.ok && j.slots) {
      e.slots = j.slots;
      e.active = Boolean(j.active);
      e.finalOpen = Array.isArray(j.finalOpen) ? j.finalOpen : [];
      e.listeners.forEach((l) => l());
    }
  } catch {
    /* Stern ist Zusatz – Fehler ignorieren */
  }
}

/** Stern-Score eines Platzes (oder null) – teilt sich die Abfrage mit allen anderen Hinweisen des Turniers */
export function useSternSlot(code: string, matchId: string, playerId: string): Slot | null {
  useSternStore(code);
  return store.get(code)?.slots[`${matchId}|${playerId}`] ?? null;
}

function useSternStore(code: string): void {
  const [, force] = useState(0);
  useEffect(() => {
    if (!code) return;
    let e = store.get(code);
    if (!e) {
      e = { active: false, slots: {}, finalOpen: [], listeners: new Set(), timer: null };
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

/** 🏆 Finale am iPad: Turnier-Code für SternFinaleHint (gesetzt in FinalStageCard) */
export const SternFinaleCode = createContext("");

/** 🏆 Finale am iPad: „⭐ 120.450.000“ neben dem Score-Feld eines Finale-Spiels (slotKey = "final:<kind>:<ref>") */
export function SternFinaleHint({ slotKey, playerId, current, onUse }: { slotKey: string; playerId: string; current: number | null; onUse: (score: number) => void }) {
  const code = useContext(SternFinaleCode);
  if (!code) return null;
  return <SternScoreHint code={code} matchId={slotKey} playerId={playerId} current={current} onUse={onUse} />;
}

/** 🏆 Finale am iPad: „⭐ prüfen“ für ein offenes Finale-Spiel (Code aus SternFinaleCode) */
export function SternFinaleCheck({ slotKey }: { slotKey: string }) {
  const code = useContext(SternFinaleCode);
  if (!code) return null;
  return <SternCheckButton code={code} slotKey={slotKey} />;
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
  noLook = false,
}: {
  code: string;
  matchId: string;
  playerId: string;
  current: number | null;
  autoFill: boolean;
  onUse: (score: number) => void;
  /** ohne eigenen „⭐ bei Stern nachsehen“-Knopf (es gibt einen gemeinsamen fürs ganze Spiel: SternPhoneCheck) */
  noLook?: boolean;
}) {
  const slot = useSternSlot(code, matchId, playerId);
  // im Finale nur, wenn für genau dieses Spiel gerade eine Stern-Liste läuft (sonst käme dort nie etwas)
  const entry = store.get(code);
  const active = matchId.startsWith("final:") ? Boolean(entry?.finalOpen.includes(matchId)) : Boolean(entry?.active);
  const filled = useRef<number | null>(null);
  const [check, setCheck] = useState<{ busy: boolean; note: string | null }>({ busy: false, note: null });
  useEffect(() => {
    if (autoFill && slot && current === null && filled.current !== slot.score) {
      filled.current = slot.score;
      onUse(slot.score);
    }
  }, [autoFill, slot, current, onUse]);
  if (!slot && (!active || noLook)) return null;

  // „⭐ bei Stern nachsehen“: sofort holen (Server bremst: höchstens alle 15 s für alle zusammen)
  async function lookNow() {
    setCheck({ busy: true, note: null });
    setCheck({ busy: false, note: await sternLookNow(code, [`${matchId}|${playerId}`]) });
  }

  const lookButton = active && !noLook ? (
    <button
      type="button"
      disabled={check.busy}
      onClick={() => void lookNow()}
      className="rounded-full border border-amber-400 bg-white px-2 py-0.5 font-semibold disabled:opacity-60"
    >
      {check.busy ? "⭐ …" : slot ? "⭐ neu nachsehen" : "⭐ bei Stern nachsehen"}
    </button>
  ) : null;

  if (!slot) {
    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50/70 px-2 py-1 text-xs text-amber-900">
        {lookButton}
        {check.note ? <span className="text-amber-800">{check.note}</span> : null}
      </div>
    );
  }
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
      {lookButton}
      {check.note ? <span className="w-full text-amber-800">{check.note}</span> : null}
    </div>
  );
}

/**
 * „⭐ bei Stern nachsehen“: holt sofort die Stern-Scores des GANZEN Turniers (Server bremst: höchstens alle 15 s).
 * Rückgabe: Hinweis-Text (null = alles gut, mind. einer der Plätze hat jetzt einen Stern-Wert).
 */
async function sternLookNow(code: string, slotKeys: string[]): Promise<string | null> {
  try {
    const j = (await (
      await fetch("/api/public/stern-check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) })
    ).json()) as { ok?: boolean; error?: string };
    await refresh(code);
    if (!j?.ok) return j?.error || "Hat nicht geklappt";
    const slots = store.get(code)?.slots ?? {};
    return slotKeys.some((k) => slots[k]) ? null : "Noch nichts da – Stern braucht ca. 1 Minute nach Spielende.";
  } catch {
    return "Server nicht erreichbar";
  }
}

/**
 * Handy: EIN Knopf „⭐ bei Stern nachsehen“ für ein ganzes Spiel (z. B. Finale 1 gegen 1) – ein Druck holt die
 * Scores aller Spieler; die Werte erscheinen dann unter den einzelnen Feldern (SternPhoneHint mit noLook).
 * Nur sichtbar, solange für dieses Spiel eine Stern-Liste läuft.
 */
export function SternPhoneCheck({ code, matchId, playerIds }: { code: string; matchId: string; playerIds: string[] }) {
  useSternStore(code);
  const [check, setCheck] = useState<{ busy: boolean; note: string | null }>({ busy: false, note: null });
  const entry = store.get(code);
  const active = matchId.startsWith("final:") ? Boolean(entry?.finalOpen.includes(matchId)) : Boolean(entry?.active);
  if (!code || !active) return null;
  const found = playerIds.some((id) => entry?.slots[`${matchId}|${id}`]);
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50/70 px-2 py-1 text-xs text-amber-900">
      <button
        type="button"
        disabled={check.busy}
        onClick={async () => {
          setCheck({ busy: true, note: null });
          setCheck({ busy: false, note: await sternLookNow(code, playerIds.map((id) => `${matchId}|${id}`)) });
        }}
        className="rounded-full border border-amber-400 bg-white px-2 py-0.5 font-semibold disabled:opacity-60"
      >
        {check.busy ? "⭐ …" : found ? "⭐ neu nachsehen" : "⭐ bei Stern nachsehen"}
      </button>
      {check.note ? <span className="text-amber-800">{check.note}</span> : null}
    </div>
  );
}

/**
 * Admin: Knopf „⭐ prüfen“ im Match-Kopf – holt sofort die Stern-Scores (statt bis zu 1 Min. zu warten).
 * Nur sichtbar, solange eine Stern-Liste dieses Turniers läuft. Speichert nichts.
 */
export function SternCheckButton({ code, slotKey }: { code: string; /** 🏆 Finale: nur zeigen, solange für dieses Spiel eine Liste läuft */ slotKey?: string }) {
  useSternStore(code);
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const e = store.get(code);
  if (!code || !(slotKey ? e?.finalOpen.includes(slotKey) : e?.active)) return null;
  async function check() {
    setState("busy");
    try {
      const j = (await (
        await fetch("/api/stern/tournaments/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code }),
        })
      ).json()) as { ok?: boolean };
      await refresh(code);
      setState(j?.ok ? "done" : "error");
    } catch {
      setState("error");
    }
    window.setTimeout(() => setState("idle"), 2500);
  }
  return (
    <button
      type="button"
      disabled={state === "busy"}
      onClick={() => void check()}
      title="Jetzt bei Stern nachsehen, ob neue Scores da sind (Stern selbst braucht ca. 1 Minute nach Spielende)"
      className="inline-flex items-center justify-center rounded-xl border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
    >
      {state === "busy" ? "⭐ …" : state === "done" ? "⭐ ✓" : state === "error" ? "⭐ ✕" : "⭐ prüfen"}
    </button>
  );
}
