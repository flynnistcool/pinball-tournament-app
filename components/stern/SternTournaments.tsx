"use client";

// ⭐ Stern → Unter-Reiter „Turniere“ (nur Admins)
// Teil 2 der automatischen Turnier-Scores: je Turnier eine Stern-Rangliste mit den verknüpften Flippern anlegen
// und die Scores sehen, die Stern dafür liefert – schon den Spielern (Stern-Name) und Flippern zugeordnet.
// Noch NICHT: Scores automatisch ins Turnier eintragen (Teil 3).

import { useCallback, useEffect, useRef, useState } from "react";
import type { TournamentWithBoard } from "@/lib/stern/tournamentBoards";
import { fmtDate, fmtDateTime, fmtNum, fmtTime } from "./format";

type Resp = { ok: true; tournaments: TournamentWithBoard[] } | { ok: false; error: string; tablesMissing?: boolean };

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

function TournamentCard({ t, onChanged }: { t: TournamentWithBoard; onChanged: () => void }) {
  const [hours, setHours] = useState(12);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const linked = t.machines.filter((m) => m.stern_machine_id);
  const running = t.board && Date.parse(t.board.end_at) > Date.now();

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const j = (await (
        await fetch("/api/stern/tournaments/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tournamentId: t.id, hours }),
        })
      ).json()) as { ok: boolean; error?: string };
      if (!j.ok) setError(j.error || "Hat nicht geklappt");
      onChanged();
    } catch {
      setError("Server nicht erreichbar");
    } finally {
      setBusy(false);
    }
  }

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
        {t.board ? (
          <span className={"rounded-full px-2 py-0.5 text-xs font-semibold " + (running ? "bg-emerald-100 text-emerald-800" : "bg-neutral-100 text-neutral-600")}>
            {running ? "⭐ Stern-Rangliste aktiv" : "⭐ Stern-Rangliste beendet"}
          </span>
        ) : null}
      </header>
      <div className="space-y-3 px-4 py-3 text-sm">
        {!t.board ? (
          t.status === "finished" ? (
            <p className="text-neutral-500">Ohne Stern-Rangliste gespielt.</p>
          ) : !linked.length ? (
            <p className="text-neutral-500">Keiner der Turnier-Flipper ist mit Stern verknüpft (⭐ Stern → 🔗 Verknüpfen).</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-neutral-600">Mit Stern: {linked.map((m) => m.name).join(", ")}</span>
              <div className="flex-1" />
              <label className="text-neutral-600">
                läuft{" "}
                <select value={hours} onChange={(e) => setHours(Number(e.target.value))} className="rounded-lg border px-2 py-1">
                  {[3, 6, 12, 24, 48].map((h) => (
                    <option key={h} value={h}>
                      {h} Std.
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" disabled={busy} onClick={create} className="rounded-full bg-black px-4 py-1.5 font-semibold text-white disabled:opacity-50">
                {busy ? "Lege an …" : "⭐ Stern-Rangliste anlegen"}
              </button>
            </div>
          )
        ) : (
          <>
            <div className="text-xs text-neutral-500">
              „{t.board.name}“ · {fmtDateTime(t.board.start_at)} bis {fmtTime(t.board.end_at)} Uhr · Flipper: {t.board.machines.filter((m) => m.stern_machine_id).map((m) => m.name).join(", ")} ·
              zuletzt von Stern geholt: {t.board.fetched_at ? fmtTime(t.board.fetched_at) : "noch nie"}
            </div>
            {t.matched.length ? (
              <table className="w-full">
                <thead className="text-left text-xs text-neutral-500">
                  <tr>
                    <th className="py-1 font-normal">Gespielt</th>
                    <th className="py-1 font-normal">Spieler</th>
                    <th className="py-1 font-normal">Flipper</th>
                    <th className="py-1 text-right font-normal">Bester Score</th>
                  </tr>
                </thead>
                <tbody>
                  {t.matched.map((m) => (
                    <tr key={`${m.title}-${m.nickname}`} className="border-t">
                      <td className="py-1.5 tabular-nums">{fmtTime(m.when)}</td>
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
                      <td className="py-1.5 text-right font-semibold tabular-nums">{fmtNum(m.score)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-neutral-500">Noch keine Scores. Sie erscheinen etwa 1 Minute nach Spielende – nur von Spielern, die am Flipper bei Stern angemeldet sind.</p>
            )}
          </>
        )}
        {error ? <p className="rounded-lg bg-red-50 p-2 text-red-800">{error}</p> : null}
      </div>
    </section>
  );
}

export default function SternTournaments() {
  const [data, setData] = useState<Resp | null>(null);
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    try {
      setData((await (await fetch("/api/stern/tournaments", { cache: "no-store" })).json()) as Resp);
    } catch {
      setData({ ok: false, error: "Server nicht erreichbar" });
    }
  }, []);

  const fetchScores = useCallback(
    async (force: boolean) => {
      setFetching(true);
      setFetchError(null);
      try {
        const j = (await (
          await fetch("/api/stern/tournaments/fetch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ force }) })
        ).json()) as { ok: boolean; error?: string };
        if (!j.ok) setFetchError(j.error || "Abholen fehlgeschlagen");
        await load();
      } catch {
        setFetchError("Server nicht erreichbar");
      } finally {
        setFetching(false);
      }
    },
    [load]
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Solange eine Turnier-Rangliste läuft und diese Seite offen ist: jede Minute Scores holen
  const anyRunning = Boolean(data?.ok && data.tournaments.some((t) => t.board && Date.parse(t.board.end_at) > Date.now()));
  useEffect(() => {
    if (!anyRunning) return;
    void fetchScores(false);
    timer.current = setInterval(() => void fetchScores(false), FETCH_EVERY_MS);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [anyRunning, fetchScores]);

  if (!data) return <div className="text-neutral-500">Lade Turniere …</div>;
  if (!data.ok) {
    return <div className={"rounded-xl p-3 text-sm " + (data.tablesMissing ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-800")}>{data.error}</div>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">Turniere mit Stern</h2>
          <p className="text-sm text-neutral-500">
            Je Turnier eine Stern-Rangliste mit den verknüpften Flippern. Die Scores von Stern siehst du hier schon dem Spieler zugeordnet – ins Turnier
            eingetragen werden sie noch nicht (kommt als Nächstes).
          </p>
        </div>
        {anyRunning ? (
          <button type="button" disabled={fetching} onClick={() => fetchScores(true)} className="rounded-full border px-3 py-1.5 text-sm hover:bg-neutral-100 disabled:opacity-50">
            {fetching ? "Hole …" : "🔄 Scores jetzt holen"}
          </button>
        ) : null}
      </div>
      {anyRunning ? <p className="text-xs text-neutral-500">Solange diese Seite offen ist, holt die App jede Minute neue Scores von Stern.</p> : null}
      {fetchError ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{fetchError}</div> : null}
      {!data.tournaments.length ? <p className="text-sm text-neutral-500">Keine Turniere in den letzten 14 Tagen.</p> : null}
      {data.tournaments.map((t) => (
        <TournamentCard key={t.id} t={t} onChanged={() => void load()} />
      ))}
    </div>
  );
}
