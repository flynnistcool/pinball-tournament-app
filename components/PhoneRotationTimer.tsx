"use client";
// ⏱️ Handy: Round-the-Pinball-Timer als Balken ("Noch 7:32").
// Stand kommt mit der normalen Handy-Abfrage (rotation_timer + server_now) – keine extra Abfrage.
// Sekunden zählt das Handy selbst herunter, abgeglichen mit der Server-Uhr.

import { useEffect, useMemo, useRef, useState } from "react";

type TimerState = {
  state?: string;
  endAt?: number | null;
  remainingMs?: number | null;
  durationSec?: number | null;
};

function fmt(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export default function PhoneRotationTimer({
  timer,
  serverNow,
  matchKey,
  hideExpired,
}: {
  timer: TimerState | null | undefined;
  /** Server-Uhr beim letzten Abruf (für den Uhr-Abgleich) */
  serverNow?: number | null;
  /** mein aktuelles Match – "Zeit abgelaufen" bleibt stehen, bis ich weiter bin (Score gespeichert) */
  matchKey?: string | null;
  /** z. B. ⏱️ Nachspielzeit → eigene Anzeige, kein "Zeit abgelaufen" */
  hideExpired?: boolean;
}) {
  // Server-Uhr minus Handy-Uhr (beim Eintreffen der Daten gemessen)
  const offsetMs = useMemo(
    () => (typeof serverNow === "number" && Number.isFinite(serverNow) ? serverNow - Date.now() : 0),
    [serverNow]
  );
  const running = timer?.state === "running" && typeof timer.endAt === "number";
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [running]);

  // ⏰ abgelaufen gesehen → Hinweis merken (für dieses Match), auch wenn der Server den Timer danach abmeldet
  const [expiredKey, setExpiredKey] = useState<string | null>(null);
  const lastEndRef = useRef<number | null>(null);
  // Match, an dem ich war, als dieser Timer-Lauf begann (wer vorher schon gespeichert hat, ist weiter → kein Hinweis)
  const runKeyRef = useRef<string | null>(null);
  const curKey = matchKey ?? null;
  const st = timer?.state ?? "off";
  useEffect(() => {
    if (st === "running" && typeof timer?.endAt === "number") {
      if (lastEndRef.current == null) runKeyRef.current = curKey; // neuer Lauf (nicht nach Pause/Korrektur)
      lastEndRef.current = timer.endAt;
      if (timer.endAt - (now + offsetMs) > 0) setExpiredKey(null);
      else setExpiredKey(runKeyRef.current);
      return;
    }
    if (st === "paused") {
      // Pause: gleicher Lauf geht weiter (Ende verschiebt sich) → Match beibehalten
      lastEndRef.current = -1;
      setExpiredKey(null);
      return;
    }
    if (st === "prestart") {
      lastEndRef.current = null;
      runKeyRef.current = null;
      setExpiredKey(null);
      return;
    }
    // aus: lief vorher ein Timer, der abgelaufen ist → für das Match von damals merken
    if (lastEndRef.current != null && lastEndRef.current > 0 && lastEndRef.current <= Date.now() + offsetMs + 2000)
      setExpiredKey(runKeyRef.current);
    lastEndRef.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st, timer?.endAt, now, curKey]);

  const expiredBanner = (
    <div className="rounded-2xl bg-rose-600 px-4 py-3 text-center text-base font-black text-white shadow-sm">
      ⏰ Zeit abgelaufen – bitte Score eintragen
    </div>
  );
  if (!timer || (timer.state !== "running" && timer.state !== "paused")) {
    return !hideExpired && curKey && expiredKey === curKey ? expiredBanner : null;
  }

  const durationMs = Math.max(0, Number(timer.durationSec) || 0) * 1000;
  const left = running ? (timer.endAt as number) - (now + offsetMs) : Math.max(0, Number(timer.remainingMs) || 0);
  const pct = durationMs > 0 ? Math.min(100, Math.max(0, (left / durationMs) * 100)) : null;

  if (running && left <= 0) return hideExpired || !curKey || runKeyRef.current !== curKey ? null : expiredBanner;

  const paused = timer.state === "paused";
  const last = !paused && left <= 60_000;
  return (
    <div
      className={
        "rounded-2xl px-4 py-2.5 shadow-sm " +
        (paused ? "bg-neutral-200 text-neutral-700" : last ? "animate-pulse bg-rose-100 text-rose-800" : "bg-emerald-50 text-emerald-900")
      }
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-bold">{paused ? "⏸️ Timer pausiert" : "⏱️ Noch"}</span>
        <span className="text-2xl font-black tabular-nums">{fmt(left)}</span>
      </div>
      {pct != null ? (
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-black/10">
          <div
            className={"h-full rounded-full transition-[width] duration-1000 ease-linear " + (paused ? "bg-neutral-500" : last ? "bg-rose-500" : "bg-emerald-500")}
            style={{ width: `${pct}%` }}
          />
        </div>
      ) : null}
    </div>
  );
}
