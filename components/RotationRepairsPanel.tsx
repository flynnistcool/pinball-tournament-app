"use client";
// 🔧 Admin (Round the Pinball): Flipper-Reparaturen (Zeit-Gutschrift) bestätigen/ablehnen/beenden
// und ⏱️ Nachspielzeit starten. Daten kommen mit dem normalen Laden (tournaments/load, kein eigenes Polling);
// nach jedem Knopfdruck kommt der neue Stand direkt aus der Antwort.

import { useEffect, useMemo, useRef, useState } from "react";
import { playRepairAlarm } from "@/lib/repairAlarm";
// @ts-ignore -- @types/react-dom ist im Projekt nicht installiert (createPortal funktioniert trotzdem)
import { createPortal } from "react-dom";
import { useMyProfileId } from "@/components/useMyProfileId";
import {
  extraWindows,
  fmtRepairMs,
  needsExtraStart,
  normalizeRepairs,
  pendingRepairs,
  repairCreditMs,
  type RotationRepairs,
} from "@/lib/rotationRepairs";

type P = { id: string; name: string | null; profile_id?: string | null };

/** 🔧 Reparatur-Alarm (aus den ⚙️ Sound-Einstellungen) */
type AlarmCfg = { on: boolean; vol: number; repeatSec: number };

export default function RotationRepairsPanel({
  code,
  raw,
  serverNow,
  players,
  onChanged,
  bare = false,
  alarm,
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
  /** 🔧 Reparatur-Alarm: an/aus, Lautstärke, Wiederholung */
  alarm?: AlarmCfg;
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
  const windows = extraWindows(repairs, now); // ⏱️ festgelegte Nachspielzeiten
  const counting = repairs.items.some((it) => it.active && it.since != null) || windows.length > 0;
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

  const hasAny = repairs.items.length > 0 || windows.length > 0;
  const extraRunning = windows.some((w) => !w.paused && now >= w.startAt && now < w.endsAt);
  // ⚠️ offene Meldungen = nur solche, deren Flipper noch steht; hat der Spieler schon "läuft wieder" gedrückt
  //    (Meldung aus älterer Version noch "pending"), wird sie unten automatisch bestätigt
  const pending = pendingRepairs(repairs).filter((it) => it.active);
  const fixedPendingSig = pendingRepairs(repairs)
    .filter((it) => !it.active)
    .map((it) => it.id)
    .join(",");

  const alarmRef = useRef<AlarmCfg>({ on: true, vol: 0.8, repeatSec: 30 });
  alarmRef.current = alarm ?? { on: true, vol: 0.8, repeatSec: 30 };
  // 🔁 solange eine Meldung offen ist: Ton alle X Sekunden wiederholen
  const hasPending = pending.length > 0;
  const repeatSec = alarm?.repeatSec ?? 30;
  useEffect(() => {
    if (!hasPending || !repeatSec) return;
    const id = window.setInterval(() => {
      if (alarmRef.current.on) playRepairAlarm(alarmRef.current.vol);
    }, repeatSec * 1000);
    return () => window.clearInterval(id);
  }, [hasPending, repeatSec]);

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
    if (fresh.length && alarmRef.current.on) playRepairAlarm(alarmRef.current.vol);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSig]);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // 🔧 "Reparatur läuft"-Fenster: nach Bestätigen im Meldungs-Fenster – bis alles vorbei ist oder "Meldung ausblenden"
  const [follow, setFollow] = useState(false);
  const activeItems = repairs.items.filter((it) => it.active && it.status !== "rejected");
  const openWindows = windows.filter((w) => w.paused || w.endsAt > now);
  const followOpen = follow && !pending.length && (activeItems.length > 0 || openWindows.length > 0);
  useEffect(() => {
    if (follow && !pending.length && !activeItems.length && !openWindows.length) setFollow(false);
  }, [follow, pending.length, activeItems.length, openWindows.length]);
  // nur noch Nachspielzeit (keine Reparatur läuft mehr) → nach 5 s von selbst ausblenden
  const onlyExtra = followOpen && activeItems.length === 0;
  useEffect(() => {
    if (!onlyExtra) return;
    const id = window.setTimeout(() => setFollow(false), 5000);
    return () => window.clearTimeout(id);
  }, [onlyExtra]);

  // ▶ schon behobene, aber noch offene Meldungen → einmal automatisch bestätigen (Nachspielzeit steht dann fest)
  const autoConfirmedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!fixedPendingSig) return;
    for (const id of fixedPendingSig.split(",")) {
      if (autoConfirmedRef.current.has(id)) continue;
      autoConfirmedRef.current.add(id);
      void act("confirm", { id });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixedPendingSig]);

  async function act(action: string, extra: Record<string, unknown> = {}): Promise<boolean> {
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
        return false;
      }
      setRepairs(normalizeRepairs(j.repairs));
      setNote(j.note ? String(j.note) : null);
      if (Number.isFinite(Number(j.server_now))) setOffset(Number(j.server_now) - Date.now());
      onChanged?.();
      return true;
    } catch {
      setErr("Keine Verbindung");
      return false;
    } finally {
      setBusy(false);
    }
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
        pending.length || extraRunning ? (
          <div className="text-sm font-bold text-neutral-800">
            {pending.length ? `⚠️ ${pending.length} Meldung${pending.length > 1 ? "en" : ""}` : ""}
            {pending.length && extraRunning ? " · " : ""}
            {extraRunning ? "⏱️ Nachspielzeit läuft" : ""}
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
          {extraRunning ? " · ⏱️ Nachspielzeit" : ""}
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
          {players.length ? (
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
            const isOpen = (it: (typeof all)[number]) => it.active || it.status === "pending" || needsExtraStart(it, now);
            const openItems = all.filter(isOpen);
            const doneItems = all.filter((it) => !isOpen(it));
            const renderItem = (it: (typeof all)[number]) => (
              <div key={it.id} className={"rounded-lg p-2 " + (bare ? "bg-neutral-50" : "border bg-white")}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-bold">{nameOf(it.playerId)}</span>
                  <span className="text-xs text-neutral-500">
                    {it.machineName ?? "Flipper"}
                    {it.linkedTo ? " · 👑 repariert" : ""}
                    {it.selfFixed ? " · ▶ selbst behoben" : ""}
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
                      {adminId && adminId !== it.playerId && it.active ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void act("confirm_self", { id: it.id })}
                          className="rounded-lg bg-emerald-700 px-2 py-0.5 text-xs font-bold text-white disabled:opacity-40"
                          title={`bestätigen – und ${nameOf(adminId)} repariert selbst (eigene Uhr)`}
                        >
                          ✅ + 🔧 Admin repariert mit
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
            // ⏱️ wartende Nachspielzeiten: gleicher Spieler + Flipper → EINE Karte (Zeiten zusammengezählt)
            const waiting = openItems.filter((it) => !it.active && it.status !== "pending");
            const groups = new Map<string, (typeof all)[number][]>();
            for (const it of waiting) {
              const k = `${it.playerId}:${it.matchId}`;
              groups.set(k, [...(groups.get(k) ?? []), it]);
            }
            const groupList = Array.from(groups.values());
            const allWaitingIds = waiting.map((it) => it.id);
            return (
              <>
                {openItems.filter((it) => !waiting.includes(it)).map(renderItem)}
                {groupList.length > 1 ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void act("extra_start", { ids: allWaitingIds })}
                    className="w-full rounded-lg bg-indigo-600 px-2 py-1.5 text-sm font-black text-white disabled:opacity-40"
                    title="Alle wartenden Nachspielzeiten gleichzeitig starten"
                  >
                    ⏱️ Alle {groupList.length} Nachspielzeiten starten
                  </button>
                ) : null}
                {groupList.map((g) => {
                  const first = g[0];
                  const total = g.reduce((sum, it) => sum + repairCreditMs(it, now), 0);
                  const ids = g.map((it) => it.id);
                  return (
                    <div key={`g:${first.playerId}:${first.matchId}`} className={"rounded-lg p-2 " + (bare ? "bg-indigo-50/60" : "border border-indigo-200 bg-white")}>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-bold">{nameOf(first.playerId)}</span>
                        <span className="text-xs text-neutral-500">{first.machineName ?? "Flipper"}</span>
                        <span className="ml-auto font-mono text-sm font-black tabular-nums">{fmtRepairMs(total)}</span>
                      </div>
                      {g.length > 1 ? (
                        <div className="text-[11px] text-neutral-500">
                          {g.map((it) => `${fmtRepairMs(repairCreditMs(it, now))}${it.linkedTo ? " 👑 repariert" : ""}`).join(" + ")}
                        </div>
                      ) : null}
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void act("extra_start", { ids })}
                          className="rounded-lg bg-indigo-600 px-2 py-0.5 text-xs font-bold text-white disabled:opacity-40"
                        >
                          ⏱️ Nachspielzeit starten
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (window.confirm(`Gutschrift von ${nameOf(first.playerId)} (${fmtRepairMs(total)}) verwerfen? Es gibt dann keine Nachspielzeit dafür.`))
                              void act("extra_discard", { ids });
                          }}
                          className="rounded-lg bg-neutral-200 px-2 py-0.5 text-xs font-bold text-neutral-700 disabled:opacity-40"
                          title="Gutschrift verwerfen (keine Nachspielzeit)"
                        >
                          🗑 verwerfen
                        </button>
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
                              onClick={() => void act("adjust", { id: first.id, ids, delta_ms: ms })}
                              className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-200 disabled:opacity-40"
                            >
                              {label}
                            </button>
                          ))}
                        </span>
                      </div>
                    </div>
                  );
                })}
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

          {/* ⏱️ Nachspielzeit (je Spieler, nahtlos ab Timer-Ende oder sofort nach später Reparatur) */}
          {windows.length ? (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-2">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-indigo-900">⏱️ Nachspielzeit{repairs.extraPausedAt != null ? " · ⏸ pausiert" : ""}</span>
                {repairs.extraPausedAt != null ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void act("extra_resume")}
                    className="rounded-lg bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white disabled:opacity-40"
                  >
                    ▶ weiter
                  </button>
                ) : extraRunning ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void act("extra_pause")}
                    className="rounded-lg bg-amber-500 px-2 py-0.5 text-xs font-bold text-white disabled:opacity-40"
                    title="Alle laufenden Nachspielzeiten anhalten"
                  >
                    ⏸ Pause
                  </button>
                ) : null}
              </div>
              {windows.map((w) => {
                const started = now >= w.startAt;
                const left = Math.max(0, Math.min(w.ms, w.endsAt - now));
                return (
                  <div key={w.key} className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate">
                      <b>{nameOf(w.playerId)}</b> <span className="text-xs text-neutral-500">{w.machineName ?? ""}</span>
                    </span>
                    <span
                      className={
                        "shrink-0 font-mono tabular-nums " +
                        (!started ? "text-indigo-700" : left === 0 ? "text-red-600" : left < 60_000 ? "font-black text-red-600" : "font-black")
                      }
                    >
                      {w.paused ? `⏸ ${fmtRepairMs(left)}` : !started ? `ab Timer-Ende · ${fmtRepairMs(w.ms)}` : left === 0 ? "⏰ vorbei" : fmtRepairMs(left)}
                    </span>
                  </div>
                );
              })}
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
                    {!it.active ? (
                      <div className="mt-1 text-sm font-semibold text-sky-700">▶ Der Spieler hat den Flipper schon wieder zum Laufen gebracht.</div>
                    ) : null}
                    <div className="mt-3 grid gap-2 sm:grid-cols-3">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void act("confirm", { id: it.id }).then((ok) => ok && setFollow(true))}
                        className="rounded-xl bg-emerald-600 px-3 py-3 text-base font-black text-white disabled:opacity-40"
                      >
                        ✅ bestätigen
                      </button>
                      {adminId && adminId !== it.playerId && it.active ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void act("confirm_self", { id: it.id }).then((ok) => ok && setFollow(true))}
                          className="rounded-xl bg-emerald-800 px-3 py-3 text-base font-black text-white disabled:opacity-40"
                          title={`${nameOf(adminId)} repariert selbst (eigene Uhr)`}
                        >
                          ✅ + 🔧 Admin repariert mit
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

      {/* 🔧 Reparatur läuft: Uhren + Nachspielzeiten groß – schließt von selbst, wenn alles vorbei ist */}
      {mounted && followOpen
        ? createPortal(
            <div className="fixed inset-0 z-[2147483000] flex items-center justify-center bg-black/70 p-4">
              <div className="w-full max-w-xl space-y-3 rounded-3xl border-4 border-sky-400 bg-white p-5 shadow-2xl">
                <div className="flex items-center gap-3">
                  <div className="text-5xl">🔧</div>
                  <div>
                    <div className="text-2xl font-black text-neutral-900">
                      {activeItems.length ? "Reparatur läuft" : "⏱️ Nachspielzeit"}
                    </div>
                    <div className="text-sm text-neutral-600">
                      {activeItems.length
                        ? "Die Zeit läuft mit – wenn der Flipper wieder geht: „Flipper läuft wieder“ drücken."
                        : "Die gutgeschriebene Zeit wird nachgespielt."}
                    </div>
                  </div>
                </div>
                {err ? <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div> : null}
                {activeItems.map((it) => (
                  <div key={it.id} className="rounded-2xl bg-sky-50 p-4 ring-1 ring-sky-300">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="text-xl font-black">
                        {nameOf(it.playerId)}{" "}
                        <span className="font-semibold text-neutral-600">
                          · {it.machineName ?? "Flipper"}
                          {it.linkedTo ? " · 👑 repariert" : ""}
                        </span>
                      </div>
                      <div className="font-mono text-2xl font-black tabular-nums">🔧 {fmtRepairMs(repairCreditMs(it, now))}</div>
                    </div>
                    {it.since == null ? <div className="mt-1 text-xs text-neutral-500">Uhr steht (Timer läuft nicht)</div> : null}
                    {it.linkedTo ? null : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void act("stop", { id: it.id })}
                        className="mt-3 w-full rounded-xl bg-sky-600 px-3 py-3 text-base font-black text-white disabled:opacity-40"
                      >
                        ▶ Flipper läuft wieder
                      </button>
                    )}
                  </div>
                ))}
                {openWindows.length ? (
                  <div className="rounded-2xl bg-indigo-50 p-4 ring-1 ring-indigo-200">
                    <div className="mb-1 text-sm font-bold text-indigo-900">
                      ⏱️ Nachspielzeit{repairs.extraPausedAt != null ? " · ⏸ pausiert" : ""}
                    </div>
                    {openWindows.map((w) => {
                      const started = now >= w.startAt;
                      const left = Math.max(0, Math.min(w.ms, w.endsAt - now));
                      return (
                        <div key={w.key} className="flex items-center justify-between gap-2 text-lg">
                          <span className="truncate">
                            <b>{nameOf(w.playerId)}</b> <span className="text-sm text-neutral-500">{w.machineName ?? ""}</span>
                          </span>
                          <span
                            className={
                              "shrink-0 font-mono font-black tabular-nums " +
                              (!started ? "text-indigo-700" : left < 60_000 ? "text-red-600" : "text-neutral-900")
                            }
                          >
                            {w.paused ? `⏸ ${fmtRepairMs(left)}` : !started ? `ab Timer-Ende · ${fmtRepairMs(w.ms)}` : fmtRepairMs(left)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() => setFollow(false)}
                  className="w-full rounded-xl bg-neutral-200 px-3 py-3 text-base font-black text-neutral-800"
                >
                  Meldung ausblenden
                </button>
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
