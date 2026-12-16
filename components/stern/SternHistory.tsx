"use client";

// ⭐ Stern → Unter-Reiter „Spielverlauf“ (nur Admins)
// Stern merkt sich je Spiel nur deinen letzten Score. Solange „▶ Spielen“ an ist, schreibt die App jede
// Änderung mit. Daten aus Supabase (keine Stern-Anfrage beim Anschauen).

import { useEffect, useMemo, useState } from "react";
import type { HistoryEntry } from "@/lib/stern/history";
import { fmtDate, fmtDateTime, fmtNum, fmtTime, Segmented } from "./format";

type HistoryResponse =
  | {
      ok: true;
      entries: HistoryEntry[];
      play: { until: string; active: boolean; away: { titleIds: string[]; location: string } | null } | null;
      status: { lastFastCheck: string | null; lastFullCheck: string | null; lastError: string | null; fastMinutes: number; homeMachines: number };
    }
  | { ok: false; error: string; tablesMissing?: boolean };

const SOURCES: Record<string, string> = {
  "home-trigger": "erkannt über Heim-Gerät",
  "away-mode": "Unterwegs-Modus",
  hourly: "stündliche Prüfung",
  start: "Stand beim ersten Start",
};

/** Kleine Score-Kurve für ein Spiel */
function ScoreChart({ entries }: { entries: HistoryEntry[] }) {
  const points = [...entries].sort((a, b) => Date.parse(a.played_at) - Date.parse(b.played_at));
  if (points.length < 2) return <p className="text-sm text-neutral-500">Für eine Kurve braucht es mindestens zwei Spiele dieses Titels.</p>;
  const w = 700;
  const h = 160;
  const pad = 8;
  const max = Math.max(...points.map((p) => Number(p.score)));
  const coords = points.map((p, i) => [pad + (i / (points.length - 1)) * (w - 2 * pad), h - pad - (Number(p.score) / max) * (h - 2 * pad)]);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-40 w-full rounded-2xl border bg-white" role="img" aria-label="Score-Verlauf">
      <polyline points={coords.map((c) => c.join(",")).join(" ")} fill="none" stroke="#0284c7" strokeWidth="2.5" />
      {coords.map(([x, y], i) => (
        <circle key={points[i].id} cx={x} cy={y} r="4.5" fill={points[i].record ? "#f59e0b" : "#0284c7"}>
          <title>{`${fmtDateTime(points[i].played_at)}: ${fmtNum(Number(points[i].score))}`}</title>
        </circle>
      ))}
    </svg>
  );
}

export default function SternHistory({ reloadKey }: { reloadKey: number }) {
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [game, setGame] = useState("");
  const [where, setWhere] = useState<"all" | "home" | "away">("all");

  useEffect(() => {
    let active = true;
    const load = () =>
      fetch("/api/stern/history", { cache: "no-store" })
        .then((r) => r.json())
        .then((j: HistoryResponse) => active && setData(j))
        .catch(() => active && setData({ ok: false, error: "Server nicht erreichbar" }));
    void load();
    const t = setInterval(load, 30 * 1000); // nur Datenbank, keine Stern-Anfrage
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [reloadKey]);

  const all = useMemo(() => (data?.ok ? data.entries : []), [data]);
  const entries = useMemo(
    () => all.filter((e) => (!game || e.title_id === game) && (where === "all" || (!e.imported && e.where_played === where))),
    [all, game, where]
  );
  const days = useMemo(() => {
    const groups = new Map<string, HistoryEntry[]>();
    for (const e of entries) {
      const k = fmtDate(e.played_at);
      groups.set(k, [...(groups.get(k) || []), e]);
    }
    return [...groups.entries()];
  }, [entries]);

  if (!data) return <div className="text-neutral-500">Lade Spielverlauf …</div>;
  if (!data.ok) {
    return <div className={"rounded-xl p-3 text-sm " + (data.tablesMissing ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-800")}>{data.error}</div>;
  }

  const status = data.status;
  const real = all.filter((e) => !e.imported);
  const gamesInHistory = [...new Map(all.map((e) => [e.title_id, e.game])).entries()].sort((a, b) => a[1].localeCompare(b[1], "de"));
  const play = data.play?.active ? data.play : null;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Spielverlauf</h2>
        <p className="text-sm text-neutral-500">Stern merkt sich pro Spiel nur deinen letzten Score. Hier steht jede Änderung, solange „▶ Spielen“ an ist.</p>
      </div>

      {play ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <div className="font-semibold">Aufzeichnung läuft</div>
          {play.away ? `Unterwegs${play.away.location ? ` · ${play.away.location}` : ""}` : "Zu Hause"} · bis {fmtTime(play.until)} Uhr · Prüfung alle{" "}
          {status.fastMinutes} Min., solange diese Seite offen ist. Beenden über den Knopf oben – dabei wird ein letztes Mal geprüft.
        </div>
      ) : (
        <div className="rounded-2xl border bg-neutral-50 p-4 text-sm text-neutral-700">
          <div className="font-semibold">Aufzeichnung ist aus</div>
          Die App fragt gerade nicht von selbst bei Stern nach. Drück oben auf „▶ Spielen“, bevor du loslegst – dann landen deine Spiele hier.
        </div>
      )}

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          [fmtNum(real.length), "aufgezeichnete Spiele"],
          [fmtNum(real.filter((e) => e.record).length), "davon neue Rekorde"],
          [fmtTime(status.lastFastCheck), `letzte Prüfung (alle ${status.fastMinutes} Min., ${status.homeMachines} Heim-Geräte)`],
          [fmtTime(status.lastFullCheck), "letzte stündliche Prüfung aller Spiele"],
        ].map(([v, l]) => (
          <div key={l} className="rounded-2xl border bg-white p-3 shadow-sm">
            <div className="text-xl font-bold">{v}</div>
            <div className="text-xs text-neutral-500">{l}</div>
          </div>
        ))}
      </section>
      {status.lastError ? <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800">Letzter Fehler: {status.lastError}</p> : null}

      <div className="flex flex-wrap items-center gap-3">
        <label className="text-sm text-neutral-600">
          Spiel{" "}
          <select value={game} onChange={(e) => setGame(e.target.value)} className="rounded-lg border px-2 py-1">
            <option value="">Alle Spiele</option>
            {gamesInHistory.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <Segmented value={where} onChange={setWhere} options={[["all", "Überall"], ["home", "Zu Hause"], ["away", "Unterwegs"]]} />
      </div>

      {game ? <ScoreChart entries={entries} /> : null}

      {!days.length ? (
        <p className="text-sm text-neutral-500">
          Noch keine Einträge. Schalte oben „▶ Spielen“ ein und spiel angemeldet – deine Spiele erscheinen dann hier (zu Hause nach spätestens{" "}
          {status.fastMinutes} Minuten).
        </p>
      ) : (
        days.map(([day, list]) => (
          <section key={day} className="rounded-2xl border bg-white shadow-sm">
            <h3 className="border-b px-4 py-2 font-semibold">{day}</h3>
            {/* Feste Spaltenbreiten, damit alle Tageskästen gleich ausgerichtet sind */}
            <table className="w-full table-fixed text-sm">
              <colgroup>
                <col className="w-16 sm:w-20" />
                <col />
                <col className="w-36 sm:w-44" />
                <col className="w-24 sm:w-32" />
                <col className="hidden w-40 md:table-column" />
              </colgroup>
              <tbody>
                {list.map((e) => (
                  <tr key={e.id} className={"border-b last:border-0 " + (e.imported ? "text-neutral-400" : "")}>
                    <td className="px-4 py-2 tabular-nums">{fmtTime(e.played_at)}</td>
                    <td className="break-words py-2 pr-2 font-medium">{e.game}</td>
                    <td className="py-2 pr-2 text-right tabular-nums">
                      {fmtNum(Number(e.score))}
                      {e.record ? <span className="ml-1 rounded bg-amber-400 px-1 text-[11px] font-bold text-amber-950">Rekord!</span> : null}
                    </td>
                    <td className="py-2 pr-2">
                      {e.imported ? (
                        <span className="rounded bg-neutral-100 px-1.5 text-xs">Ort unbekannt</span>
                      ) : (
                        <span className={"rounded px-1.5 text-xs " + (e.where_played === "home" ? "bg-emerald-50 text-emerald-700" : "bg-sky-50 text-sky-700")}>
                          {e.where_played === "home" ? "Zu Hause" : e.location || "Unterwegs"}
                        </span>
                      )}
                      {e.edition ? <span className="ml-1 text-xs text-neutral-500">{e.edition}</span> : null}
                    </td>
                    <td className="hidden py-2 pr-4 text-xs text-neutral-500 md:table-cell">{SOURCES[e.source] || e.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))
      )}
      {all.some((e) => e.imported) ? (
        <p className="text-xs text-neutral-500">
          Grau: Stand beim ersten Start der Aufzeichnung (letzter Score je Spiel). Ob diese Spiele zu Hause oder unterwegs waren, lässt sich nachträglich
          nicht sicher sagen.
        </p>
      ) : null}
    </div>
  );
}
