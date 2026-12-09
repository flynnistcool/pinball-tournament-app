"use client";
// 🔧 Admin (Round the Pinball): Flipper-Reparaturen (Zeit-Gutschrift) bestätigen/ablehnen/beenden
// und ⏱️ Nachspielzeit starten. Daten kommen mit dem normalen Laden (tournaments/load, kein eigenes Polling);
// nach jedem Knopfdruck kommt der neue Stand direkt aus der Antwort.

import { useEffect, useMemo, useRef, useState } from "react";
// @ts-ignore -- @types/react-dom ist im Projekt nicht installiert (createPortal funktioniert trotzdem)
import { createPortal } from "react-dom";
import { useMyProfileId } from "@/components/useMyProfileId";
import {
  creditTotals,
  fmtRepairMs,
  normalizeRepairs,
  pendingRepairs,
  repairCreditMs,
  type RotationRepairs,
} from "@/lib/rotationRepairs";

type P = { id: string; name: string | null; profile_id?: string | null };

/** 🔔 Alarm-Ton für eine neue Reparatur-Meldung (3 steigende Töne, ohne Datei) */
function playRepairAlarm() {
  try {
    const AC = (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as
      | typeof AudioContext
      | undefined;
    if (!AC) return;
    const ctx = new AC();
    const t0 = ctx.currentTime + 0.02;
    [660, 880, 1100, 660, 880, 1100].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "square";
      o.frequency.value = f;
      const at = t0 + i * 0.18 + (i >= 3 ? 0.25 : 0);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      o.connect(g).connect(ctx.destination);
      o.start(at);
      o.stop(at + 0.17);
    });
    window.setTimeout(() => void ctx.close().catch(() => undefined), 2000);
  } catch {
    /* Ton ist nur Zusatz */
  }
}

export default function RotationRepairsPanel({
  code,
  raw,
  serverNow,
  players,
  onChanged,
  bare = false,
}: {
  /** im schwebenden Fenster: ohne eigenen Rahmen/Überschrift, immer offen (Titel steht im Fenster) */
  bare?: boolean;
  code: string;
  /** tournaments.rotation_repairs (roh) */
  raw: unknown;
  /** Server-Zeit beim Laden (Uhr-Abgleich) */
  serverNow?: number | null;
  players: P[];
  onChanged?: () => void;
}) {
  const [repairs, setRepairs] = useState<RotationRepairs>(() => normalizeRepairs(raw));
  const [offset, setOffset] = useState(() => (Number.isFinite(Number(serverNow)) ? Number(serverNow) - Date.now() : 0));
  const rawSig = JSON.stringify(raw ?? null);
  useEffect(() => {
    setRepairs(normalizeRepairs(raw));
    if (Number.isFinite(Number(serverNow))) setOffset(Number(serverNow) - Date.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawSig, serverNow]);

  const [open, setOpen] = useState<boolean | null>(null); // null = automatisch (offen, sobald es etwas gibt)
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const now = Date.now() + offset;
  const counting = repairs.items.some((it) => it.active && it.since != null) || !!repairs.extra;
  useEffect(() => {
    if (!counting) return;
    const id = window.setInterval(() => setTick((x) => x + 1), 1000);
    return () => window.clearInterval(id);
  }, [counting]);

  const nameOf = useMemo(() => {
    const m = new Map(players.map((p) => [String(p.id), String(p.name ?? "?")]));
    return (id: string) => m.get(String(id)) ?? "?";
  }, [players]);

  // 👑 Admin-Spieler: automatisch der Spieler, dessen Profil mit diesem Login verknüpft ist
  //    (Benutzer & Rechte). Nur setzen, solange noch keiner festgelegt ist – Hand-Auswahl bleibt.
  const myProfileId = useMyProfileId();
  const autoAdminTried = useRef(false);
  useEffect(() => {
    if (autoAdminTried.current || !myProfileId || repairs.adminPlayerId) return;
    const mine = players.find((p) => p.profile_id && String(p.profile_id) === String(myProfileId));
    if (!mine) return;
    autoAdminTried.current = true;
    void act("set_admin", { player_id: mine.id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myProfileId, repairs.adminPlayerId, players]);
  const adminId = repairs.adminPlayerId;
  const [startWithAdmin, setStartWithAdmin] = useState(true); // 👑 beim Start am PC: ich repariere (Standard an)
  const [headStart, setHeadStart] = useState(0); // ⏪ "Flipper steht schon seit …" beim Start am PC

  const hasAny = repairs.items.length > 0 || !!repairs.extra;
  const pending = pendingRepairs(repairs);

  // 🔔 neue Meldung → Ton (einmal je Meldung; beim ersten Laden der Seite still, Overlay kommt trotzdem)
  const heardRef = useRef<Set<string> | null>(null);
  const pendingSig = pending.map((it) => it.id).join(",");
  useEffect(() => {
    const ids = pending.map((it) => it.id);
    if (heardRef.current === null) {
      heardRef.current = new Set(ids);
      return;
    }
    const fresh = ids.filter((id) => !heardRef.current!.has(id));
    ids.forEach((id) => heardRef.current!.add(id));
    if (fresh.length) playRepairAlarm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSig]);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const totals = creditTotals(repairs, now);

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/tournaments/rotation-repairs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, action, ...extra }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.ok) {
        setErr(String(j?.error ?? "Hat nicht geklappt"));
        return;
      }
      setRepairs(normalizeRepairs(j.repairs));
      setNote(j.note ? String(j.note) : null);
      if (Number.isFinite(Number(j.server_now))) setOffset(Number(j.server_now) - Date.now());
      onChanged?.();
    } catch {
      setErr("Keine Verbindung");
    } finally {
      setBusy(false);
    }
  }

  function startExtra() {
    if (pending.length) {
      const ok = window.confirm(
        `Noch ${pending.length} offene Meldung(en) – die zählen nur, wenn du sie vorher bestätigst.\n\nTrotzdem jetzt die Nachspielzeit starten?`
      );
      if (!ok) return;
    }
    void act("extra_start");
  }

  const statusChip = (s: string) =>
    s === "confirmed" ? (
      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">✅ bestätigt</span>
    ) : s === "rejected" ? (
      <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-[11px] font-bold text-neutral-600">❌ abgelehnt</span>
    ) : (
      <span className="animate-pulse rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">⏳ prüfen</span>
    );

  const show = bare ? true : open ?? hasAny;

  return (
    <div
      className={
        bare
          ? "rounded-xl " + (pending.length ? "bg-amber-50 p-2" : "")
          : "mt-3 rounded-xl border p-2 " + (pending.length ? "border-amber-300 bg-amber-50" : "border-neutral-200 bg-white")
      }
    >
      {bare ? (
        pending.length || repairs.extra ? (
          <div className="text-sm font-bold text-neutral-800">
            {pending.length ? `⚠️ ${pending.length} Meldung${pending.length > 1 ? "en" : ""}` : ""}
            {pending.length && repairs.extra ? " · " : ""}
            {repairs.extra ? "⏱️ Nachspielzeit" : ""}
          </div>
        ) : null
      ) : (
      <button
        type="button"
        onClick={() => setOpen(!show)}
        className="flex w-full items-center justify-between gap-2 text-left text-sm font-bold text-neutral-800"
      >
        <span>
          🔧 Reparaturen{pending.length ? ` · ⚠️ ${pending.length} Meldung${pending.length > 1 ? "en" : ""}` : ""}
          {repairs.extra ? " · ⏱️ Nachspielzeit" : ""}
        </span>
        <span className="text-xs text-neutral-400">{show ? "▲" : "▼"}</span>
      </button>
      )}

      {show ? (
        <div className="mt-2 space-y-2 text-sm">
          {err ? <div className="rounded-lg bg-red-50 px-2 py-1 text-xs text-red-700">{err}</div> : null}
          {note ? <div className="rounded-lg bg-amber-50 px-2 py-1 text-xs text-amber-800">{note}</div> : null}

          {/* 👑 wer ist der Admin (repariert selbst → bekommt auch Zeit) */}
          <label className="flex items-center gap-1.5 text-xs text-neutral-600">
            <span className="shrink-0">👑 Admin-Spieler</span>
            <select
              value={adminId ?? ""}
              disabled={busy}
              onChange={(e) => void act("set_admin", { player_id: e.target.value })}
              className="min-w-0 flex-1 rounded-lg border px-2 py-1 text-xs"
              title="Dieser Spieler bestätigt Meldungen am Handy und bekommt beim Reparieren selbst Zeit gutgeschrieben"
            >
              <option value="">— keiner —</option>
              {players
                .slice()
                .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? ""), "de"))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name ?? "?"}
                  </option>
                ))}
            </select>
          </label>

          {/* Reparatur selbst starten (z. B. wenn niemand gemeldet hat oder du selbst reparierst) */}
          {!repairs.extra ? (
            <div className="space-y-1">
            <div className="flex gap-1.5">
              <select
                value={pick}
                onChange={(e) => setPick(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border px-2 py-1 text-sm"
              >
                <option value="">Spieler wählen …</option>
                {players
                  .slice()
                  .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? ""), "de"))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name ?? "?"}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                disabled={!pick || busy}
                onClick={() =>
                  void act("start", {
                    player_id: pick,
                    with_admin: !!adminId && pick !== adminId && startWithAdmin,
                    head_start_ms: headStart,
                  }).then(() => {
                    setPick("");
                    setHeadStart(0);
                  })
                }
                className="shrink-0 rounded-lg bg-neutral-900 px-2.5 py-1 text-xs font-bold text-white disabled:opacity-40"
                title="Reparatur am Flipper, an dem der Spieler gerade dran ist (gleich bestätigt)"
              >
                🔧 starten
              </button>
            </div>
            {pick ? (
              <div className="flex flex-wrap items-center gap-1 text-xs text-neutral-600">
                <span>⏪ Flipper steht schon seit</span>
                {[0, 30_000, 60_000, 120_000].map((ms) => (
                  <button
                    key={ms}
                    type="button"
                    onClick={() => setHeadStart(ms)}
                    className={
                      "rounded-md px-1.5 py-0.5 font-semibold " +
                      (headStart === ms ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200")
                    }
                  >
                    {ms === 0 ? "jetzt" : ms < 60_000 ? `${ms / 1000} s` : `${ms / 60_000} min`}
                  </button>
                ))}
              </div>
            ) : null}
            {adminId && pick && pick !== adminId ? (
              <label className="flex items-center gap-1.5 text-xs text-neutral-600">
                <input type="checkbox" checked={startWithAdmin} onChange={(e) => setStartWithAdmin(e.target.checked)} />
                👑 ich repariere ({nameOf(adminId)} bekommt auch Zeit)
              </label>
            ) : null}
            </div>
          ) : null}

          {/* Meldungen / laufende Reparaturen – Erledigtes (abgelehnt / beendet) unten zugeklappt */}
          {(() => {
            const all = repairs.items.slice().reverse();
            const isOpen = (it: (typeof all)[number]) => it.active || it.status === "pending";
            const openItems = all.filter(isOpen);
            const doneItems = all.filter((it) => !isOpen(it));
            const renderItem = (it: (typeof all)[number]) => (
              <div key={it.id} className={"rounded-lg p-2 " + (bare ? "bg-neutral-50" : "border bg-white")}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-bold">{nameOf(it.playerId)}</span>
                  <span className="text-xs text-neutral-500">
                    {it.machineName ?? "Flipper"}
                    {it.linkedTo ? " · 👑 repariert" : ""}
                  </span>
                  <span className="ml-auto font-mono text-sm tabular-nums">
                    {it.active ? "🔧 " : ""}
                    {fmtRepairMs(repairCreditMs(it, now))}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {statusChip(it.status)}
                  {it.active && it.since == null ? (
                    <span className="text-[11px] text-neutral-500">Uhr steht (Timer läuft nicht)</span>
                  ) : null}
                  {it.status === "pending" ? (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void act("confirm", { id: it.id })}
                        className="rounded-lg bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white disabled:opacity-40"
                      >
                        ✅ bestätigen
                      </button>
                      {adminId && adminId !== it.playerId ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void act("confirm_self", { id: it.id })}
                          className="rounded-lg bg-emerald-700 px-2 py-0.5 text-xs font-bold text-white disabled:opacity-40"
                          title={`bestätigen – und ${nameOf(adminId)} repariert selbst (eigene Uhr)`}
                        >
                          ✅ + 🔧 ich repariere
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void act("reject", { id: it.id })}
                        className="rounded-lg bg-neutral-200 px-2 py-0.5 text-xs font-bold text-neutral-700 disabled:opacity-40"
                      >
                        ❌ ablehnen
                      </button>
                    </>
                  ) : null}
                  {it.active &&
                  it.status === "confirmed" &&
                  adminId &&
                  adminId !== it.playerId &&
                  !it.linkedTo &&
                  !repairs.items.some((x) => x.active && x.playerId === adminId) ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void act("join_admin", { id: it.id })}
                      className="rounded-lg bg-emerald-700 px-2 py-0.5 text-xs font-bold text-white disabled:opacity-40"
                      title={`${nameOf(adminId)} repariert mit – eigene Uhr, endet zusammen mit dieser Reparatur`}
                    >
                      👑 ich repariere mit
                    </button>
                  ) : null}
                  {it.status !== "rejected" ? (
                    <span className="ml-auto flex items-center gap-0.5" title="Zeit von Hand korrigieren">
                      {[
                        [-30_000, "−30 s"],
                        [30_000, "+30 s"],
                        [60_000, "+1 min"],
                      ].map(([ms, label]) => (
                        <button
                          key={String(ms)}
                          type="button"
                          disabled={busy}
                          onClick={() => void act("adjust", { id: it.id, delta_ms: ms })}
                          className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-200 disabled:opacity-40"
                        >
                          {label}
                        </button>
                      ))}
                    </span>
                  ) : null}
                  {it.active ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void act("stop", { id: it.id })}
                      className="rounded-lg bg-sky-600 px-2 py-0.5 text-xs font-bold text-white disabled:opacity-40"
                    >
                      ▶ Flipper läuft wieder
                    </button>
                  ) : null}
                </div>
              </div>
            );
            return (
              <>
                {openItems.map(renderItem)}
                {doneItems.length ? (
                  <details className="rounded-lg">
                    <summary className="cursor-pointer select-none px-1 py-0.5 text-xs font-semibold text-neutral-500">
                      ✔ Erledigt ({doneItems.length})
                    </summary>
                    <div className="mt-1.5 space-y-1.5 opacity-50">{doneItems.map(renderItem)}</div>
                  </details>
                ) : null}
              </>
            );
          })()}

          {/* ⏱️ Nachspielzeit */}
          {repairs.extra ? (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-2">
              <div className="mb-1 text-xs font-bold text-indigo-900">⏱️ Nachspielzeit läuft</div>
              {repairs.extra.slots.map((s) => {
                const left = Math.max(0, repairs.extra!.startedAt + s.ms - now);
                return (
                  <div key={`${s.playerId}:${s.matchId}`} className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate">
                      <b>{nameOf(s.playerId)}</b> <span className="text-xs text-neutral-500">{s.machineName ?? ""}</span>
                    </span>
                    <span className={"font-mono tabular-nums " + (left === 0 ? "text-red-600" : "")}>
                      {left === 0 ? "⏰ vorbei" : fmtRepairMs(left)}
                    </span>
                  </div>
                );
              })}
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Nachspielzeit beenden? Danach kann dort am Handy nichts mehr eingetragen werden.")) void act("extra_end");
                }}
                className="mt-2 w-full rounded-lg bg-neutral-200 px-2 py-1 text-xs font-bold text-neutral-700 disabled:opacity-40"
              >
                ⏹ Nachspielzeit beenden
              </button>
            </div>
          ) : totals.length ? (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-2">
              <div className="mb-1 text-xs font-bold text-indigo-900">Gutschrift für die Nachspielzeit</div>
              {totals.map((s) => (
                <div key={`${s.playerId}:${s.matchId}`} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">
                    <b>{nameOf(s.playerId)}</b> <span className="text-xs text-neutral-500">{s.machineName ?? ""}</span>
                  </span>
                  <span className="font-mono tabular-nums">{fmtRepairMs(s.ms)}</span>
                </div>
              ))}
              <button
                type="button"
                disabled={busy}
                onClick={startExtra}
                className="mt-2 w-full rounded-lg bg-indigo-600 px-2 py-1.5 text-sm font-black text-white disabled:opacity-40"
                title="Erst nach dem letzten Durchgang starten"
              >
                ⏱️ Nachspielzeit starten
              </button>
              <div className="mt-1 text-[11px] text-indigo-900/70">Erst nach dem letzten Durchgang starten – alle spielen gleichzeitig.</div>
            </div>
          ) : !hasAny ? (
            <div className="text-xs text-neutral-500">
              Ist ein Flipper kaputt, bekommt der Spieler die verlorene Zeit gutgeschrieben und spielt sie am Ende nach. Spieler können
              es auch am Handy melden („🔧 Flipper defekt“).
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 🚨 Reparatur-Meldung: großes Overlay über allem – bleibt, bis bestätigt oder abgelehnt */}
      {mounted && pending.length
        ? createPortal(
            <div className="fixed inset-0 z-[2147483000] flex items-center justify-center bg-black/70 p-4">
              <div className="w-full max-w-xl space-y-3 rounded-3xl border-4 border-amber-400 bg-white p-5 shadow-2xl">
                <div className="flex items-center gap-3">
                  <div className="animate-bounce text-5xl">🔧</div>
                  <div>
                    <div className="text-2xl font-black text-neutral-900">Flipper-Problem gemeldet!</div>
                    <div className="text-sm text-neutral-600">Bitte prüfen – die Zeit des Spielers läuft schon mit.</div>
                  </div>
                </div>
                {err ? <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div> : null}
                {pending.map((it) => (
                  <div key={it.id} className="rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-300">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="text-xl font-black">
                        {nameOf(it.playerId)} <span className="font-semibold text-neutral-600">· {it.machineName ?? "Flipper"}</span>
                      </div>
                      <div className="font-mono text-2xl font-black tabular-nums">{fmtRepairMs(repairCreditMs(it, now))}</div>
                    </div>
                    <div className="mt-3 grid gap-2 sm:grid-cols-3">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void act("confirm", { id: it.id })}
                        className="rounded-xl bg-emerald-600 px-3 py-3 text-base font-black text-white disabled:opacity-40"
                      >
                        ✅ bestätigen
                      </button>
                      {adminId && adminId !== it.playerId ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void act("confirm_self", { id: it.id })}
                          className="rounded-xl bg-emerald-800 px-3 py-3 text-base font-black text-white disabled:opacity-40"
                          title={`${nameOf(adminId)} repariert selbst (eigene Uhr)`}
                        >
                          ✅ + 🔧 ich repariere
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void act("reject", { id: it.id })}
                        className="rounded-xl bg-neutral-200 px-3 py-3 text-base font-black text-neutral-800 disabled:opacity-40"
                      >
                        ❌ ablehnen
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
