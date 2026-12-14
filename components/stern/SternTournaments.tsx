"use client";

// ⭐ Stern → Unter-Reiter „Turniere“ (nur Admins)
// Die App legt Stern-Ranglisten für Turniere selbst an (neue Liste, sobald Spieler + Flipper sich wiederholen)
// und löscht sie nach dem Turnier bei Stern. Hier sieht man die Listen und ihre Scores – schon Spielern und
// Flippern zugeordnet. Noch NICHT: Scores ins Turnier eintragen (Teil 3).

import { useCallback, useEffect, useRef, useState } from "react";
import type { BoardView, TournamentWithBoards } from "@/lib/stern/tournamentBoards";
import { fmtDate, fmtNum, fmtTime } from "./format";

type Resp = { ok: true; tournaments: TournamentWithBoards[] } | { ok: false; error: string; tablesMissing?: boolean };

const FORMATS: Record<string, string> = {
  rotation: "Round the Pinball",
  best_score: "Best-Score",
  matchplay: "Matchplay",
  swiss: "Swiss",
  round_robin: "Jeder gegen jeden",
  dyp_round_robin: "DYP",
  elimination: "K.-o.",
  timeplay: "Timeplay",
};
const FETCH_EVERY_MS = 60 * 1000;

function roundsLabel(b: BoardView): string {
  const n = (b.rounds || []).map((r) => r.number).sort((x, y) => x - y);
  if (!n.length) return b.segment ? "" : "von Hand angelegt";
  return n.length === 1 ? `Runde ${n[0]}` : `Runden ${n[0]}–${n[n.length - 1]}`;
}

function BoardBlock({ b }: { b: BoardView }) {
  const state = b.stern_deleted_at
    ? { text: "bei Stern gelöscht", cls: "bg-neutral-100 text-neutral-500" }
    : b.closed_at
      ? { text: "abgeschlossen", cls: "bg-neutral-100 text-neutral-600" }
      : { text: "läuft", cls: "bg-emerald-100 text-emerald-800" };
  return (
    <div className="rounded-xl border">
      <div className="flex flex-wrap items-center gap-2 border-b bg-neutral-50 px-3 py-2 text-sm">
        <span className="font-semibold">{b.segment ? `Liste ${b.segment}` : "Test-Liste"}</span>
        <span className="text-neutral-500">{roundsLabel(b)}</span>
        <div className="flex-1" />
        <span className="text-xs text-neutral-500">ab {fmtTime(b.start_at)} Uhr{b.fetched_at ? ` · geholt ${fmtTime(b.fetched_at)}` : ""}</span>
        <span className={"rounded-full px-2 py-0.5 text-xs font-semibold " + state.cls}>{state.text}</span>
      </div>
      {b.matched.length ? (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-neutral-500">
            <tr>
              <th className="px-3 py-1 font-normal">Gespielt</th>
              <th className="py-1 font-normal">Spieler</th>
              <th className="py-1 font-normal">Flipper</th>
              <th className="px-3 py-1 text-right font-normal">Bester Score</th>
            </tr>
          </thead>
          <tbody>
            {b.matched.map((m) => (
              <tr key={`${m.title}-${m.nickname}`} className="border-t">
                <td className="px-3 py-1.5 tabular-nums">{fmtTime(m.when)}</td>
                <td className="py-1.5">
                  {m.profileName ? (
                    <span className="font-medium">{m.profileName}</span>
                  ) : (
                    <span className="text-amber-700" title="Kein Spieler hat diesen Stern-Namen – unter 🔗 Verknüpfen eintragen">
                      ❓ {m.nickname}
                    </span>
                  )}
                  {m.playerCount && m.playerCount > 1 ? <span className="ml-1 text-xs text-neutral-400">({m.playerCount} Spieler)</span> : null}
                </td>
                <td className="py-1.5">{m.machineName || m.title}</td>
                <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{fmtNum(m.score)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="px-3 py-2 text-sm text-neutral-500">Noch keine Scores.</p>
      )}
    </div>
  );
}

function TournamentCard({ t, onSync, syncing }: { t: TournamentWithBoards; onSync: (id: string) => void; syncing: boolean }) {
  const linked = t.machines.filter((m) => m.stern_machine_id);
  return (
    <section className="rounded-2xl border bg-white shadow-sm">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{t.name}</div>
          <div className="text-xs text-neutral-500">
            {FORMATS[t.format || ""] || t.format || "–"} · {fmtDate(t.created_at)} · {t.status === "finished" ? "beendet" : "läuft"}
            {t.machines.length ? ` · ${linked.length}/${t.machines.length} Flipper mit Stern` : ""}
          </div>
        </div>
        {t.status !== "finished" && linked.length ? (
          <button type="button" disabled={syncing} onClick={() => onSync(t.id)} className="rounded-full border px-3 py-1 text-sm hover:bg-neutral-100 disabled:opacity-50">
            {syncing ? "…" : "🔄 Abgleichen"}
          </button>
        ) : null}
      </header>
      <div className="space-y-3 px-4 py-3 text-sm">
        {!t.boards.length ? (
          <p className="text-neutral-500">
            {t.status === "finished"
              ? "Ohne Stern-Rangliste gespielt."
              : !linked.length
                ? "Keiner der Turnier-Flipper ist mit Stern verknüpft (⭐ Stern → 🔗 Verknüpfen)."
                : "Die Stern-Rangliste entsteht automatisch, sobald die erste Runde angelegt ist."}
          </p>
        ) : (
          t.boards.map((b) => <BoardBlock key={b.id} b={b} />)
        )}
      </div>
    </section>
  );
}

export default function SternTournaments() {
  const [data, setData] = useState<Resp | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    try {
      setData((await (await fetch("/api/stern/tournaments", { cache: "no-store" })).json()) as Resp);
    } catch {
      setData({ ok: false, error: "Server nicht erreichbar" });
    }
  }, []);

  const post = useCallback(
    async (url: string, body: object, key: string) => {
      setBusy(key);
      setError(null);
      try {
        const j = (await (await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json()) as {
          ok: boolean;
          error?: string;
          changed?: string[];
          result?: { changed?: string[] };
        };
        if (!j.ok) setError(j.error || "Abgleich fehlgeschlagen");
        const changed = j.changed || j.result?.changed || [];
        if (changed.length) setNotice(changed.join(" · "));
        await load();
      } catch {
        setError("Server nicht erreichbar");
      } finally {
        setBusy(null);
      }
    },
    [load]
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Solange ein Turnier mit Stern-Flippern läuft und diese Seite offen ist: jede Minute abgleichen + Scores holen
  const anyRunning = Boolean(
    data?.ok && data.tournaments.some((t) => (t.status !== "finished" && t.machines.some((m) => m.stern_machine_id)) || t.boards.some((b) => !b.stern_deleted_at))
  );
  useEffect(() => {
    if (!anyRunning) return;
    const tick = () => void post("/api/stern/tournaments/fetch", { force: false }, "tick");
    tick();
    timer.current = setInterval(tick, FETCH_EVERY_MS);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [anyRunning, post]);

  if (!data) return <div className="text-neutral-500">Lade Turniere …</div>;
  if (!data.ok) {
    return <div className={"rounded-xl p-3 text-sm " + (data.tablesMissing ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-800")}>{data.error}</div>;
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Turniere mit Stern</h2>
        <p className="text-sm text-neutral-500">
          Die App legt die Stern-Ranglisten selbst an: eine neue Liste, sobald ein Spieler einen Flipper zum zweiten Mal bekommt. Nach dem Turnier
          werden sie bei Stern gelöscht – die Scores bleiben hier. Ins Turnier eingetragen werden sie noch nicht (kommt als Nächstes).
        </p>
      </div>
      {anyRunning ? <p className="text-xs text-neutral-500">Solange diese Seite offen ist, gleicht die App jede Minute mit Stern ab.</p> : null}
      {notice ? <div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div> : null}
      {error ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</div> : null}
      {!data.tournaments.length ? <p className="text-sm text-neutral-500">Keine Turniere in den letzten 14 Tagen.</p> : null}
      {data.tournaments.map((t) => (
        <TournamentCard key={t.id} t={t} syncing={busy === t.id} onSync={(id) => void post("/api/stern/tournaments/sync", { tournamentId: id }, id)} />
      ))}
    </div>
  );
}
