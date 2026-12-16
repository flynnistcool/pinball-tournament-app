"use client";

// ⭐ Stern → Unter-Reiter „Spielverlauf“ (nur Admins)
// Stern merkt sich je Spiel nur deinen letzten Score. Solange „▶ Spielen“ an ist, schreibt die App jede
// Änderung mit. Daten aus Supabase (keine Stern-Anfrage beim Anschauen).
// Drei Blöcke: ① mit „▶ Spielen“ aufgezeichnet (echter Verlauf), ② ohne „Spielen“ von der stündlichen
// Prüfung zufällig entdeckt, ③ Tagesstand: Sterns aktuelle Liste je Spiel (mind. einmal am Tag frisch).

import { useEffect, useMemo, useRef, useState } from "react";
import type { HistoryEntry } from "@/lib/stern/history";
import { fmtDate, fmtDateTime, fmtNum, fmtTime, Segmented } from "./format";

type HistoryResponse =
  | {
      ok: true;
      entries: HistoryEntry[];
      play: { until: string; active: boolean; away: { titleIds: string[]; location: string } | null } | null;
      status: { lastFastCheck: string | null; lastFullCheck: string | null; lastError: string | null; fastMinutes: number; homeMachines: number };
      daily: { fetchedAt: string; titles: DailyTitle[] } | null;
    }
  | { ok: false; error: string; tablesMissing?: boolean };

type DailyTitle = {
  id: string;
  name: string;
  logo: string | null;
  max_score: number | null;
  avg_score: number | null;
  most_recent_score: number | null;
  most_recent_date: string | null;
  score_percentile: number | null;
};

const SOURCES: Record<string, string> = {
  "home-trigger": "erkannt über Heim-Gerät",
  "away-mode": "Unterwegs-Modus",
  "play-hourly": "stündliche Prüfung",
  hourly: "stündliche Prüfung",
  start: "Stand beim ersten Start",
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Ort-Schild: zu Hause (grün), unterwegs (blau) oder unbekannt (grau) */
function Place({ e }: { e: HistoryEntry }) {
  if (e.where_played === "home") return <span className="rounded bg-emerald-50 px-1.5 text-xs text-emerald-700">Zu Hause</span>;
  if (e.where_played === "unknown" || e.source === "hourly") return <span className="rounded bg-neutral-100 px-1.5 text-xs text-neutral-500">Ort unbekannt</span>;
  return <span className="rounded bg-sky-50 px-1.5 text-xs text-sky-700">{e.location || "Unterwegs"}</span>;
}

/** Einträge nach Tag gruppiert, mit festen Spaltenbreiten (alle Tageskästen gleich ausgerichtet) */
function DayTables({ entries }: { entries: HistoryEntry[] }) {
  const days = useMemo(() => {
    const groups = new Map<string, HistoryEntry[]>();
    for (const e of entries) {
      const k = fmtDate(e.played_at);
      groups.set(k, [...(groups.get(k) || []), e]);
    }
    return [...groups.entries()];
  }, [entries]);
  return (
    <div className="space-y-3">
      {days.map(([day, list]) => (
        <section key={day} className="rounded-2xl border bg-white shadow-sm">
          <h4 className="border-b px-4 py-2 font-semibold">{day}</h4>
          <table className="w-full table-fixed text-sm">
            <colgroup>
              <col className="w-16 sm:w-20" />
              <col />
              <col className="w-36 sm:w-44" />
              <col className="w-28 sm:w-36" />
              <col className="hidden w-40 md:table-column" />
            </colgroup>
            <tbody>
              {list.map((e) => (
                <tr key={e.id} className="border-b last:border-0">
                  <td className="px-4 py-2 tabular-nums">{fmtTime(e.played_at)}</td>
                  <td className="break-words py-2 pr-2 font-medium">{e.game}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">
                    {fmtNum(Number(e.score))}
                    {e.record ? <span className="ml-1 rounded bg-amber-400 px-1 text-[11px] font-bold text-amber-950">Rekord!</span> : null}
                  </td>
                  <td className="py-2 pr-2">
                    <Place e={e} />
                    {e.edition ? <span className="ml-1 text-xs text-neutral-500">{e.edition}</span> : null}
                  </td>
                  <td className="hidden py-2 pr-4 text-xs text-neutral-500 md:table-cell">{SOURCES[e.source] || e.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}

/** ③ Tagesstand: Sterns aktuelle Liste je Spiel */
function DailyList({ daily }: { daily: { fetchedAt: string; titles: DailyTitle[] } | null }) {
  if (!daily || !daily.titles.length) return <p className="text-sm text-neutral-500">Noch kein Stand von Stern geladen.</p>;
  return (
    <section className="rounded-2xl border bg-white shadow-sm">
      <table className="w-full table-fixed text-sm">
        <colgroup>
          <col />
          <col className="w-24 sm:w-28" />
          <col className="w-28" />
          <col className="hidden w-32 md:table-column" />
          <col className="hidden w-28 lg:table-column" />
          <col className="w-16 sm:w-20" />
        </colgroup>
        <thead className="border-b text-left text-xs text-neutral-500">
          <tr>
            <th className="px-4 py-2 font-normal">Spiel</th>
            <th className="py-2 pr-2 font-normal">zuletzt gespielt</th>
            <th className="py-2 pr-2 text-right font-normal">letzter Score</th>
            <th className="hidden py-2 pr-2 text-right font-normal md:table-cell">Bestwert</th>
            <th className="hidden py-2 pr-2 text-right font-normal lg:table-cell">Ø</th>
            <th className="py-2 pr-4 text-right font-normal">Rang</th>
          </tr>
        </thead>
        <tbody>
          {daily.titles.map((t) => (
            <tr key={t.id} className="border-b last:border-0">
              <td className="break-words px-4 py-2 font-medium">{t.name}</td>
              <td className="py-2 pr-2 tabular-nums text-neutral-600">
                {fmtDate(t.most_recent_date)} <span className="block text-xs text-neutral-400">{fmtTime(t.most_recent_date)} Uhr</span>
              </td>
              <td className="py-2 pr-2 text-right tabular-nums">
                {fmtNum(t.most_recent_score)}
                {t.max_score !== null && t.most_recent_score !== null && t.most_recent_score >= t.max_score ? (
                  <span className="ml-1 rounded bg-amber-400 px-1 text-[11px] font-bold text-amber-950">Rekord!</span>
                ) : null}
              </td>
              <td className="hidden py-2 pr-2 text-right tabular-nums md:table-cell">{fmtNum(t.max_score)}</td>
              <td className="hidden py-2 pr-2 text-right tabular-nums text-neutral-600 lg:table-cell">{fmtNum(t.avg_score)}</td>
              <td className="py-2 pr-4 text-right text-xs font-semibold">
                {t.score_percentile !== null ? `Top ${Math.max(1, 100 - t.score_percentile)} %` : "–"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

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
  const [dailyBusy, setDailyBusy] = useState(false);
  const [reloadDaily, setReloadDaily] = useState(0);
  const dailyTried = useRef(false);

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
  }, [reloadKey, reloadDaily]);

  // 📋 Tagesstand mindestens einmal am Tag frisch: ist er älter als 24 Std., einmal „Meine Statistiken“ abgleichen
  const dailyAt = data?.ok ? data.daily?.fetchedAt || null : undefined;
  useEffect(() => {
    if (dailyAt === undefined || dailyTried.current) return;
    if (dailyAt && Date.now() - Date.parse(dailyAt) < DAY_MS) return;
    dailyTried.current = true;
    setDailyBusy(true);
    void (async () => {
      try {
        for (let step = 0; step < 15; step++) {
          const res = await fetch("/api/stern/stats/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
          const j = (await res.json()) as { ok: boolean; sync?: { remaining: number } };
          if (!j.ok || !j.sync?.remaining) break;
        }
      } catch {
        /* nächster Versuch beim nächsten Öffnen */
      }
      setDailyBusy(false);
      setReloadDaily((n) => n + 1);
    })();
  }, [dailyAt]);

  const all = useMemo(() => (data?.ok ? data.entries : []), [data]);
  // ① echter Verlauf: nur Funde während „Spielen“; ② zufällig entdeckt: stündliche Prüfung ohne „Spielen“
  const tracked = useMemo(() => all.filter((e) => !e.imported && e.source !== "hourly"), [all]);
  const found = useMemo(() => all.filter((e) => !e.imported && e.source === "hourly"), [all]);
  const entries = useMemo(
    () => tracked.filter((e) => (!game || e.title_id === game) && (where === "all" || e.where_played === where)),
    [tracked, game, where]
  );

  if (!data) return <div className="text-neutral-500">Lade Spielverlauf …</div>;
  if (!data.ok) {
    return <div className={"rounded-xl p-3 text-sm " + (data.tablesMissing ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-800")}>{data.error}</div>;
  }

  const status = data.status;
  const real = tracked;
  const gamesInHistory = [...new Map(tracked.map((e) => [e.title_id, e.game])).entries()].sort((a, b) => a[1].localeCompare(b[1], "de"));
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

      <h3 className="pt-2 text-base font-semibold">▶ Mit Start-Knopf aufgezeichnet</h3>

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

      {!entries.length ? (
        <p className="text-sm text-neutral-500">
          {tracked.length
            ? "Keine Einträge für diese Auswahl."
            : `Noch keine Einträge. Schalte oben „▶ Spielen“ ein und spiel angemeldet – deine Spiele erscheinen dann hier (zu Hause nach spätestens ${status.fastMinutes} Minuten).`}
        </p>
      ) : (
        <DayTables entries={entries} />
      )}

      <div className="pt-4">
        <h3 className="text-base font-semibold">🕐 Zufällig entdeckt</h3>
        <p className="text-sm text-neutral-500">
          Ohne „▶ Spielen“ gefunden – von der stündlichen Aktualisierung (z. B. wenn „Meine Statistiken“ oder die TV-Statistik offen ist). Wo gespielt
          wurde, weiß die App hier nicht. Zählt nicht zum Spielverlauf oben.
        </p>
      </div>
      {found.length ? <DayTables entries={found} /> : <p className="text-sm text-neutral-500">Bisher nichts.</p>}

      <div className="pt-4">
        <h3 className="text-base font-semibold">📋 Tagesstand von Stern</h3>
        <p className="text-sm text-neutral-500">
          Was Stern gerade über dich weiß: je Spiel dein letztes Spiel, Bestwert, Durchschnitt und Rang. Wird mindestens einmal am Tag frisch geholt.{" "}
          {dailyBusy ? "Hole gerade den neuen Stand von Stern …" : data.daily ? `Stand: ${fmtDateTime(data.daily.fetchedAt)}` : null}
        </p>
      </div>
      <DailyList daily={data.daily} />
    </div>
  );
}
