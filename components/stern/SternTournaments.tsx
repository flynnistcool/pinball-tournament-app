"use client";

// ⭐ Stern → Unter-Reiter „Turniere“ (nur Admins)
// Die App legt Stern-Ranglisten für Turniere selbst an (neue Liste, sobald Spieler + Flipper sich wiederholen)
// und löscht sie nach dem Turnier bei Stern. Hier sieht man die Listen und ihre Scores – schon Spielern und
// Flippern zugeordnet. Teil 3: „✍️ Fürs Turnier“ – Scores per Klick in leere Turnier-Felder übernehmen.

import { useCallback, useEffect, useRef, useState } from "react";
import type { BoardView, TournamentWithBoards } from "@/lib/stern/tournamentBoards";
import type { DelaySummary } from "@/lib/stern/delayLog";
import type { Suggestion } from "@/lib/stern/tournamentApply";
import { fmtDate, fmtNum, fmtTime } from "./format";

type Resp = { ok: true; tournaments: TournamentWithBoards[]; delay?: DelaySummary } | { ok: false; error: string; tablesMissing?: boolean };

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
  if (String(b.rounds?.[0]?.id || "").startsWith("final:")) return "🏆 Finale-Spiel";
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

const STATUS: Record<Suggestion["status"], { text: string; cls: string }> = {
  new: { text: "neu", cls: "bg-amber-100 text-amber-900" },
  same: { text: "✅ eingetragen", cls: "bg-emerald-100 text-emerald-800" },
  different: { text: "anders eingetragen", cls: "bg-red-100 text-red-800" },
  no_slot: { text: "nicht in dieser Runde", cls: "bg-neutral-100 text-neutral-500" },
  unknown_player: { text: "Stern-Name unbekannt", cls: "bg-neutral-100 text-neutral-500" },
  ambiguous: { text: "nicht eindeutig", cls: "bg-neutral-100 text-neutral-500" },
};

function Suggestions({ t, onApply, busy }: { t: TournamentWithBoards; onApply: (items: Suggestion[]) => void; busy: boolean }) {
  if (t.format === "best_score") {
    return <p className="rounded-lg bg-neutral-50 p-2 text-neutral-500">Best-Score: Stern-Scores werden hier noch nicht ins Turnier übernommen.</p>;
  }
  if (!t.suggestions.length) return null;
  const fresh = t.suggestions.filter((s) => s.status === "new");
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/40">
      <div className="flex flex-wrap items-center gap-2 border-b border-amber-200 px-3 py-2">
        <span className="font-semibold">✍️ Fürs Turnier</span>
        <span className="text-xs text-neutral-500">
          Stern-Werte stehen auch neben dem Score-Feld im Turnier und am Handy. Nur leere Felder werden befüllt.
        </span>
        <div className="flex-1" />
        {fresh.length > 1 ? (
          <button type="button" disabled={busy} onClick={() => onApply(fresh)} className="rounded-full bg-black px-3 py-1 text-sm font-semibold text-white disabled:opacity-50">
            Alle {fresh.length} übernehmen
          </button>
        ) : null}
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-neutral-500">
          <tr>
            <th className="px-3 py-1 font-normal">Runde</th>
            <th className="py-1 font-normal">Flipper</th>
            <th className="py-1 font-normal">Spieler</th>
            <th className="py-1 text-right font-normal">Stern</th>
            <th className="py-1 text-right font-normal">Im Turnier</th>
            <th className="px-3 py-1" />
          </tr>
        </thead>
        <tbody>
          {t.suggestions.map((s, i) => (
            <tr key={`${s.segment}-${s.matchId ?? s.playerName}-${s.machineName}-${i}`} className="border-t border-amber-100">
              <td className="px-3 py-1.5 tabular-nums">{s.roundNumber ?? "–"}</td>
              <td className="py-1.5">{s.machineName}</td>
              <td className="py-1.5">{s.playerName}</td>
              <td className="py-1.5 text-right font-semibold tabular-nums">{fmtNum(s.sternScore)}</td>
              <td className="py-1.5 text-right tabular-nums">{s.currentScore === null ? "–" : fmtNum(s.currentScore)}</td>
              <td className="px-3 py-1.5 text-right">
                {s.status === "new" ? (
                  <button type="button" disabled={busy} onClick={() => onApply([s])} className="rounded-full border border-black px-2 py-0.5 text-xs font-semibold hover:bg-black hover:text-white disabled:opacity-50">
                    ✔ Übernehmen
                  </button>
                ) : (
                  <span className={"whitespace-nowrap rounded-full px-2 py-0.5 text-xs " + STATUS[s.status].cls}>{STATUS[s.status].text}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TournamentCard({
  t,
  onSync,
  onApply,
  onEnable,
  syncing,
}: {
  t: TournamentWithBoards;
  onSync: (id: string) => void;
  onApply: (t: TournamentWithBoards, items: Suggestion[]) => void;
  onEnable: (t: TournamentWithBoards, on: boolean) => void;
  syncing: boolean;
}) {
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
          <label
            className={"flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-sm " + (t.sternOn ? "" : "border-neutral-300 bg-neutral-100 text-neutral-500")}
            title="Aus: keine Stern-Listen für dieses Turnier (laufende werden abgeschlossen und bei Stern gelöscht)"
          >
            <input type="checkbox" checked={t.sternOn} disabled={syncing} onChange={(e) => onEnable(t, e.target.checked)} />
            ⭐ Stern an
          </label>
        ) : null}
        {t.status !== "finished" && linked.length && t.sternOn ? (
          <button type="button" disabled={syncing} onClick={() => onSync(t.id)} className="rounded-full border px-3 py-1 text-sm hover:bg-neutral-100 disabled:opacity-50">
            {syncing ? "…" : "🔄 Abgleichen"}
          </button>
        ) : null}
      </header>
      <div className="space-y-3 px-4 py-3 text-sm">
        {!t.sternOn && t.status !== "finished" ? (
          <p className="rounded-lg bg-neutral-100 p-2 text-neutral-600">
            ⭐ Stern ist für dieses Turnier ausgeschaltet – es werden keine Stern-Listen angelegt. Bereits Eingetragenes bleibt.
          </p>
        ) : null}
        {t.sternOn && t.pause && t.status !== "finished" && linked.length ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-sky-50 p-2 text-sky-900">
            <span className="font-semibold">⏸ Stern-Pause</span>
            <span className="min-w-0 flex-1 text-sm">
              {t.pause === "idle"
                ? "12 Stunden ohne Aktivität."
                : "Ein anderes Turnier ist gerade das Stern-Turnier (oder hier ist noch nichts passiert)."}{" "}
              Geht von selbst weiter, sobald hier eine Runde angelegt, der Timer gestartet oder ein Ergebnis gespeichert wird. Bei
              Matchplay vor dem Weiterspielen bitte fortsetzen.
            </span>
            <button
              type="button"
              disabled={syncing}
              onClick={() => onEnable(t, true)}
              className="rounded-full bg-sky-700 px-3 py-1 text-sm font-semibold text-white disabled:opacity-50"
            >
              ▶ Stern fortsetzen
            </button>
          </div>
        ) : null}
        {!t.boards.length ? (
          !t.sternOn && t.status !== "finished" ? null : (
          <p className="text-neutral-500">
            {t.status === "finished"
              ? "Ohne Stern-Rangliste gespielt."
              : !linked.length
                ? "Keiner der Turnier-Flipper ist mit Stern verknüpft (⭐ Stern → 🔗 Verknüpfen)."
                : "Die Stern-Rangliste entsteht automatisch, sobald die erste Runde angelegt ist."}
          </p>
          )
        ) : (
          <>
            <Suggestions t={t} busy={syncing} onApply={(items) => onApply(t, items)} />
            {t.boards.map((b) => (
              <BoardBlock key={b.id} b={b} />
            ))}
          </>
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
          applied?: number;
          positions?: number;
          skipped?: string[];
        };
        if (!j.ok) setError(j.error || "Abgleich fehlgeschlagen");
        const changed = j.changed || j.result?.changed || [];
        if (changed.length) setNotice(changed.join(" · "));
        if (typeof j.applied === "number") {
          setNotice(
            `${j.applied} Score${j.applied === 1 ? "" : "s"} ins Turnier übernommen` +
              (j.positions ? ` · Plätze in ${j.positions} Spiel${j.positions === 1 ? "" : "en"} gesetzt` : "") +
              (j.skipped?.length ? ` · übersprungen: ${j.skipped.join(", ")}` : "")
          );
        }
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
          werden sie bei Stern gelöscht – die Scores bleiben hier. Unter „✍️ Fürs Turnier“ übernimmst du sie mit einem Klick an den richtigen Platz.
        </p>
      </div>
      {anyRunning ? <p className="text-xs text-neutral-500">Solange diese Seite offen ist, gleicht die App jede Minute mit Stern ab.</p> : null}
      {notice ? <div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div> : null}
      {error ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</div> : null}
      {data.delay ? <DelayBox d={data.delay} /> : null}
      {!data.tournaments.length ? <p className="text-sm text-neutral-500">Keine Turniere in den letzten 14 Tagen.</p> : null}
      {data.tournaments.map((t) => (
        <TournamentCard
          key={t.id}
          t={t}
          syncing={busy === t.id}
          onSync={(id) => void post("/api/stern/tournaments/sync", { tournamentId: id }, id)}
          onEnable={(tt, on) => void post("/api/stern/tournaments/enable", { tournamentId: tt.id, on }, tt.id)}
          onApply={(tt, items) =>
            void post(
              "/api/stern/tournaments/apply",
              { tournamentId: tt.id, items: items.map((s) => ({ matchId: s.matchId, playerId: s.playerId, score: s.sternScore })) },
              tt.id
            )
          }
        />
      ))}
    </div>
  );
}

// ⏱ Messung: wie lange bis ein Spiel in der Stern-Liste steht (lib/stern/delayLog.ts)
const dur = (sec: number) => (sec < 90 ? `${sec} s` : `${Math.floor(sec / 60)} min ${String(sec % 60).padStart(2, "0")} s`);
const hm = (iso: string) => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

function DelayBox({ d }: { d: NonNullable<DelaySummary> }) {
  return (
    <details className="rounded-xl border bg-white p-3 text-sm">
      <summary className="cursor-pointer">
        <b>⏱ Wie schnell ist Stern?</b> <span className="text-neutral-600">typisch {dur(d.typicalSec)} · 9 von 10 unter {dur(d.slowSec)} · längste mind. {dur(d.maxSec)}</span>{" "}
        <span className="text-xs text-neutral-400">({d.count} Scores gemessen)</span>
      </summary>
      <p className="mt-2 text-xs text-neutral-500">
        Zeit vom Spielende bis der Score bei Stern in der Liste stand. Genau auf „zwischen … und …“, weil die App nur beim Abholen nachsieht – mit
        „⭐ prüfen“ wird es genauer.
      </p>
      <table className="mt-2 w-full text-xs">
        <thead className="text-left text-neutral-500">
          <tr>
            <th className="py-1 pr-2 font-normal">Spielende</th>
            <th className="py-1 pr-2 font-normal">Flipper</th>
            <th className="py-1 font-normal">bei Stern nach</th>
          </tr>
        </thead>
        <tbody>
          {d.recent.map((e, i) => (
            <tr key={i} className="border-t">
              <td className="py-1 pr-2 tabular-nums">{hm(e.when)}</td>
              <td className="py-1 pr-2">{e.title}</td>
              <td className="py-1 tabular-nums">
                zwischen {dur(e.minSec)} und {dur(e.maxSec)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
