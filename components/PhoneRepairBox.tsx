"use client";
// 🔧 Handy (Round the Pinball): "Flipper defekt" melden, Stand der eigenen Reparatur-Gutschrift,
// und ⏱️ Countdown der eigenen Nachspielzeit. Bewusst KEIN "Pause"-Wort (verleitet sonst zum Pausieren).
// Daten kommen mit dem normalen Laden (/api/public/tournament → rotation_repairs, server_now).

import { useEffect, useRef, useState } from "react";
import {
  activeRepairOf,
  creditTotals,
  extraSlotFor,
  needsExtraStart,
  fmtRepairMs,
  normalizeRepairs,
  repairCreditMs,
} from "@/lib/rotationRepairs";

function useServerNow(serverNow: number | null | undefined, tickOn: boolean): number {
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    if (Number.isFinite(Number(serverNow))) setOffset(Number(serverNow) - Date.now());
  }, [serverNow]);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!tickOn) return;
    const id = window.setInterval(() => setTick((x) => x + 1), 1000);
    return () => window.clearInterval(id);
  }, [tickOn]);
  return Date.now() + offset;
}

/** 🔧 Meldeknopf + eigener Reparatur-Stand */
export function PhoneRepairBox({
  code,
  token,
  meId,
  raw,
  serverNow,
  canReport,
  ask: askProp,
  onAskChange,
  onChanged,
  nameOf,
}: {
  code: string;
  token: string;
  meId: string;
  raw: unknown;
  serverNow?: number | null;
  /** gerade an einem Flipper dran → melden möglich */
  canReport: boolean;
  /** Rückfrage offen (Knopf "🔧 Flipper defekt?" sitzt in der Namenszeile am Flipper) */
  ask?: boolean;
  onAskChange?: (v: boolean) => void;
  onChanged: () => void | Promise<void>;
  /** Spielername (für "⚠️ Max meldet …" beim 👑 Admin-Spieler) */
  nameOf?: (playerId: string) => string;
}) {
  const [local, setLocal] = useState<unknown>(null); // Stand direkt nach eigenem Knopfdruck
  useEffect(() => setLocal(null), [JSON.stringify(raw ?? null)]); // eslint-disable-line react-hooks/exhaustive-deps
  const repairs = normalizeRepairs(local ?? raw);
  const mine = activeRepairOf(repairs, meId);
  const now = useServerNow(serverNow, !!mine && mine.since != null);
  const [askLocal, setAskLocal] = useState(false);
  const ask = askProp ?? askLocal;
  const setAsk = (v: boolean) => (onAskChange ? onAskChange(v) : setAskLocal(v));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // 📳 neue Meldung beim 👑 Admin-Spieler → kurz vibrieren (Android; iPhone-Browser kann das nicht)
  const seenPendingRef = useRef<Set<string> | null>(null);
  const pendingSig =
    repairs.adminPlayerId && repairs.adminPlayerId === String(meId)
      ? repairs.items.filter((it) => it.status === "pending" && it.playerId !== String(meId)).map((it) => it.id).join(",")
      : "";
  useEffect(() => {
    const ids = pendingSig ? pendingSig.split(",") : [];
    if (seenPendingRef.current === null) {
      seenPendingRef.current = new Set(ids);
      return;
    }
    const fresh = ids.some((id) => !seenPendingRef.current!.has(id));
    ids.forEach((id) => seenPendingRef.current!.add(id));
    if (fresh) {
      try {
        navigator.vibrate?.([300, 150, 300, 150, 300]);
      } catch {
        /* egal */
      }
    }
  }, [pendingSig]);

  {
    // ⏱️ meine Nachspielzeit läuft/pausiert → eigene Anzeige (PhoneExtraTime); vorher (Timer läuft noch) darf ich wieder melden
    const xs = extraSlotFor(repairs, meId, now);
    if (xs && (xs.started || xs.paused)) return null;
  }

  const lastMine = repairs.items.filter((it) => it.playerId === String(meId)).slice(-1)[0] ?? null;
  const rejected = lastMine && !lastMine.active && lastMine.status === "rejected" ? lastMine : null;
  // 🔧 nur Gutschrift, deren Nachspielzeit noch auf den Start wartet (gespielte/verworfene zählen nicht mehr)
  const credit = creditTotals(
    { ...repairs, items: repairs.items.filter((it) => it.playerId === String(meId) && needsExtraStart(it, now)) },
    now
  );
  // 👑 bin ich der Admin-Spieler? → Meldungen der anderen hier bestätigen, eigener Knopf "Ich repariere"
  const iAmAdmin = !!repairs.adminPlayerId && repairs.adminPlayerId === String(meId);
  const othersPending = iAmAdmin ? repairs.items.filter((it) => it.status === "pending" && it.playerId !== String(meId)) : [];

  async function act(action: "report" | "stop" | "confirm" | "reject", id?: string) {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/public/me/repair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, t: token, action, id }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.ok) {
        setErr(String(j?.error ?? "Hat nicht geklappt"));
        return;
      }
      setLocal(j.repairs);
      setAsk(false);
      if (j.note) setErr(String(j.note));
      await onChanged();
    } catch {
      setErr("Keine Verbindung – bitte nochmal versuchen");
    } finally {
      setBusy(false);
    }
  }

  const pendingBox = othersPending.length ? (
    <div className="space-y-2">
      {othersPending.map((it) => (
        <div key={it.id} className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-3 text-sm text-amber-950 shadow-sm">
          <div className="font-black">
            ⚠️ {nameOf ? nameOf(it.playerId) : "Ein Spieler"} meldet: {it.machineName ?? "Flipper"} defekt
          </div>
          <div className="mt-0.5 text-xs">
            Seine Zeit läuft schon: <b className="font-mono tabular-nums">{fmtRepairMs(repairCreditMs(it, now))}</b>
          </div>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void act("confirm", it.id)}
              className="flex-1 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-black text-white disabled:opacity-50"
            >
              ✅ Ich repariere mit
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void act("reject", it.id)}
              className="flex-1 rounded-xl bg-neutral-200 px-3 py-2 text-sm font-bold text-neutral-700 disabled:opacity-50"
            >
              ❌ ablehnen
            </button>
          </div>
        </div>
      ))}
    </div>
  ) : null;

  // 👑 Admin-Handy: Mitteilungen über frühere Meldungen anderer (zum Nachlesen, zugeklappt)
  const log = iAmAdmin
    ? repairs.items
        .filter((it) => it.playerId !== String(meId) && it.status !== "pending" && !it.linkedTo)
        .slice(-8)
        .reverse()
    : [];
  const hhmm = (ms: number) => {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };
  const logBox = log.length ? (
    <details className="rounded-xl bg-white/80 px-3 py-2 text-xs text-neutral-700 shadow-sm ring-1 ring-neutral-200">
      <summary className="cursor-pointer select-none font-semibold">🔧 Flipper-Meldungen ({log.length})</summary>
      <div className="mt-1.5 space-y-1">
        {log.map((it) => (
          <div key={it.id} className="flex flex-wrap items-baseline gap-x-1.5">
            <span className="tabular-nums text-neutral-400">{hhmm(it.createdAt)}</span>
            <b>{nameOf ? nameOf(it.playerId) : "Spieler"}</b>
            <span className="text-neutral-500">{it.machineName ?? "Flipper"}</span>
            <span className="font-mono tabular-nums">{fmtRepairMs(repairCreditMs(it, now))}</span>
            <span>
              {it.active
                ? "🔧 läuft noch"
                : it.status === "rejected"
                ? "❌ abgelehnt"
                : it.selfFixed
                ? "✅ selbst behoben"
                : "✅ behoben"}
            </span>
          </div>
        ))}
      </div>
    </details>
  ) : null;

  if (mine) {
    // 👑 Admin repariert bei einem anderen mit → dessen Flipper anzeigen (eigene Zeit zählt an meinem Flipper)
    const fixing = mine.linkedTo ? repairs.items.find((it) => it.id === mine.linkedTo) ?? null : null;
    return (
      <div className="space-y-2">
      {pendingBox}
      {logBox}
      <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="font-black">
            {iAmAdmin ? "🔧 Du reparierst" : "🔧 Reparatur"} · {fixing?.machineName ?? mine.machineName ?? "Flipper"}
            {fixing && nameOf ? <span className="font-semibold"> ({nameOf(fixing.playerId)})</span> : null}
          </div>
          <div className="font-mono text-lg font-black tabular-nums">{fmtRepairMs(repairCreditMs(mine, now))}</div>
        </div>
        <div className="mt-0.5 text-xs text-amber-900/80">
          {fixing
            ? `Deine Zeit an ${mine.machineName ?? "deinem Flipper"} wird dir gutgeschrieben und dort nachgespielt.`
            : "Die Zeit wird dir gutgeschrieben und nachgespielt."}
        </div>
        {mine.status !== "confirmed" || mine.since == null ? (
          <div className="mt-0.5 text-[11px] text-amber-900/60">
            {mine.status !== "confirmed" ? "⏳ der Admin prüft die Meldung" : ""}
            {mine.status !== "confirmed" && mine.since == null ? " · " : ""}
            {mine.since == null ? "Uhr steht (Timer läuft nicht)" : ""}
          </div>
        ) : null}
        <button
          type="button"
          disabled={busy}
          onClick={() => void act("stop")}
          className="mt-2 w-full rounded-xl bg-sky-600 px-3 py-3 text-base font-black text-white disabled:opacity-50"
        >
          ▶ Flipper läuft wieder
        </button>
        {err ? <div className="mt-1 text-xs text-red-600">{err}</div> : null}
      </div>
      </div>
    );
  }

  // nichts anzuzeigen → kein leerer Abstand (Knopf sitzt in der Namenszeile)
  if (!pendingBox && !logBox && !rejected && !credit.length && !(canReport && (ask || !onAskChange))) return null;

  return (
    <div className="space-y-2">
      {pendingBox}
      {logBox}
      {rejected ? (
        <div className="rounded-xl bg-neutral-100 px-3 py-2 text-xs text-neutral-700">
          ❌ Deine Reparatur-Meldung ({rejected.machineName ?? "Flipper"}) wurde vom Admin abgelehnt.
        </div>
      ) : null}
      {credit.length ? (
        <div className="rounded-xl bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
          🔧 Gutschrift:{" "}
          {credit.map((s) => `${fmtRepairMs(s.ms)} an ${s.machineName ?? "Flipper"}`).join(", ")} – der Admin startet
          deine ⏱️ Nachspielzeit an diesem Flipper.
        </div>
      ) : null}
      {canReport ? (
        ask ? (
          <div className="rounded-2xl border border-amber-300 bg-white p-3 text-sm shadow-sm">
            <div className="font-black">{iAmAdmin ? "🔧 Reparatur starten?" : "🔧 Flipper wirklich defekt?"}</div>
            <div className="mt-1 text-xs text-neutral-600">
              {iAmAdmin
                ? "Deine Spielzeit an deinem aktuellen Flipper wird ab jetzt gutgeschrieben, solange der Timer läuft."
                : "Deine Spielzeit wird ab jetzt gutgeschrieben, solange der Timer läuft. Der Admin prüft die Meldung – nur bei echten Problemen (Kugel steckt, Fehler, Reparatur)."}
            </div>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void act("report")}
                className="flex-1 rounded-xl bg-amber-500 px-3 py-2 text-sm font-black text-white disabled:opacity-50"
              >
                {iAmAdmin ? "Ja, ich repariere" : "Ja, melden"}
              </button>
              <button
                type="button"
                onClick={() => setAsk(false)}
                className="flex-1 rounded-xl bg-neutral-200 px-3 py-2 text-sm font-bold text-neutral-700"
              >
                Abbrechen
              </button>
            </div>
            {err ? <div className="mt-1 text-xs text-red-600">{err}</div> : null}
          </div>
        ) : onAskChange ? null /* Knopf sitzt in der Namenszeile am Flipper */ : (
          <div className="text-right">
            <button
              type="button"
              onClick={() => setAsk(true)}
              className="rounded-full px-2 py-1 text-xs font-semibold text-neutral-500 underline decoration-dotted"
            >
              {iAmAdmin ? "🔧 Ich repariere" : "🔧 Flipper defekt?"}
            </button>
          </div>
        )
      ) : null}
    </div>
  );
}

/** ⏱️ eigener Countdown in der Nachspielzeit (null = keine Nachspielzeit für mich) */
export function PhoneExtraTime({
  meId,
  raw,
  serverNow,
}: {
  meId: string;
  raw: unknown;
  serverNow?: number | null;
}) {
  const repairs = normalizeRepairs(raw);
  const now = useServerNow(serverNow, true);
  const mine = extraSlotFor(repairs, meId, now);
  if (!mine) return null;
  // ⏳ nahtlos: beginnt erst, wenn der Durchgangs-Timer abläuft
  if (!mine.started) {
    return (
      <div className="rounded-2xl bg-indigo-50 p-3 text-center text-indigo-950 shadow-sm ring-1 ring-indigo-200">
        <div className="text-xs font-semibold uppercase tracking-wide opacity-80">⏱️ Nachspielzeit · {mine.slot.machineName ?? "dein Flipper"}</div>
        <div className="font-mono text-4xl font-black tabular-nums">{fmtRepairMs(mine.slot.ms)}</div>
        <div className="mt-1 text-xs">
          Wenn der Timer abläuft, spielst du einfach weiter – noch {fmtRepairMs(mine.slot.ms)} länger. Erst danach deinen Score
          eintragen.
        </div>
      </div>
    );
  }
  // ⏸ vom Admin pausiert
  if (mine.paused) {
    return (
      <div className="rounded-2xl bg-amber-100 p-3 text-center text-amber-950 shadow-sm ring-1 ring-amber-300">
        <div className="text-xs font-semibold uppercase tracking-wide opacity-80">⏱️ Nachspielzeit · {mine.slot.machineName ?? "dein Flipper"}</div>
        <div className="font-mono text-4xl font-black tabular-nums">⏸ {fmtRepairMs(mine.leftMs)}</div>
        <div className="mt-1 text-xs">Pause – der Admin hat die Nachspielzeit angehalten. Es geht gleich weiter.</div>
      </div>
    );
  }
  const over = mine.leftMs <= 0;
  return (
    <div
      className={
        "rounded-2xl p-3 text-center shadow-sm " + (over ? "bg-red-600 text-white" : mine.leftMs < 60_000 ? "animate-pulse bg-red-500 text-white" : "bg-indigo-600 text-white")
      }
    >
      <div className="text-xs font-semibold uppercase tracking-wide opacity-80">⏱️ Nachspielzeit · {mine.slot.machineName ?? "dein Flipper"}</div>
      <div className="font-mono text-4xl font-black tabular-nums">{over ? "0:00" : fmtRepairMs(mine.leftMs)}</div>
      <div className="mt-1 text-xs opacity-90">
        {over ? "⏰ Zeit vorbei – trag jetzt deinen Score ein." : "Spiel weiter!"} Es zählt dein höchster Score.
      </div>
    </div>
  );
}
