"use client";
// 📺 IFPA-Vereins-Weltrangliste als TV-Seite (ohne Login): /public/ifpa
// Lädt alle 10 Minuten neu. Daten: /api/public/ifpa?kind=club (zwischengespeicherte Werte, keine IFPA-Abfrage)

import { useEffect, useMemo, useState } from "react";
import type { IfpaSummary } from "@/lib/ifpa";
import { Flag } from "@/components/IfpaBadge";

type Row = {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  avatar_url: string | null;
  ifpa_id: number;
  ifpa_data: IfpaSummary | null;
  ifpa_fetched_at: string | null;
};

const fmt = (n: number | null | undefined, d = 0) =>
  n === null || n === undefined ? "–" : n.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });

function Trend({ from, to }: { from: number | null | undefined; to: number | null | undefined }) {
  if (!from || !to || from === to) return <span className="text-white/25">–</span>;
  const d = from - to;
  return <span className={"font-bold " + (d > 0 ? "text-emerald-300" : "text-rose-300")}>{d > 0 ? `▲${d}` : `▼${-d}`}</span>;
}

export default function IfpaTvPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let off = false;
    const load = () =>
      fetch(`/api/public/ifpa?kind=club&ts=${Date.now()}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((j) => {
          if (off) return;
          if (!j.ok) setErr(j.error ?? "Fehler");
          else {
            setErr(null);
            setRows(j.players ?? []);
          }
        })
        .catch(() => !off && setErr("Rangliste konnte nicht geladen werden"));
    void load();
    const t = setInterval(load, 10 * 60 * 1000);
    return () => {
      off = true;
      clearInterval(t);
    };
  }, []);

  const sorted = useMemo(
    () =>
      (rows ?? [])
        .filter((r) => r.ifpa_data?.wpprRank)
        .sort((a, b) => (a.ifpa_data?.wpprRank ?? 1e9) - (b.ifpa_data?.wpprRank ?? 1e9)),
    [rows]
  );
  const stand = useMemo(() => {
    const t = (rows ?? []).map((r) => r.ifpa_fetched_at).filter(Boolean).sort().pop();
    return t ? new Date(t).toLocaleDateString("de-DE") : null;
  }, [rows]);

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-sky-950 px-4 py-6 text-white sm:px-10">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-4xl font-black sm:text-5xl">🌍 Unsere Spieler in der Welt</div>
            <div className="mt-1 text-lg text-white/60">IFPA-Weltrangliste (WPPR){stand ? ` · Stand ${stand}` : ""}</div>
          </div>
        </div>

        {err ? <div className="rounded-2xl bg-rose-500/20 p-4 text-xl">{err}</div> : null}
        {!rows && !err ? <div className="text-xl text-white/60">lädt …</div> : null}

        <div className="space-y-3">
          {sorted.map((r, i) => {
            const d = r.ifpa_data!;
            const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : null;
            return (
              <div
                key={r.id}
                className={
                  "flex items-center gap-4 rounded-2xl px-5 py-3 ring-1 " +
                  (i === 0 ? "bg-amber-400/15 ring-amber-300/40" : "bg-white/[0.05] ring-white/10")
                }
              >
                <span className="w-14 text-center text-3xl font-black tabular-nums text-white/70">{medal ?? `${i + 1}.`}</span>
                {r.avatar_url ? (
                  <img src={r.avatar_url} alt="" className="h-14 w-14 shrink-0 rounded-full object-cover ring-2 ring-white/20" />
                ) : (
                  <span
                    className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-2xl ring-2 ring-white/20"
                    style={{ background: r.color ?? "rgba(255,255,255,0.1)" }}
                  >
                    {r.icon || r.name.slice(0, 2).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-2xl font-bold sm:text-3xl">{r.name}</div>
                  <div className="text-base text-white/50">
                    {fmt(d.wpprPoints, 2)} Punkte · Rating {fmt(d.ratingValue)} · {fmt(d.events)} Turniere
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-3xl font-black tabular-nums text-sky-200 sm:text-4xl">#{fmt(d.wpprRank)}</div>
                  <div className="text-base tabular-nums">
                    <Trend from={d.lastMonthRank} to={d.wpprRank} />
                    {d.countryRank ? (
                      <span className="ml-3 text-white/70">
                        <Flag code={d.countryCode} /> #{fmt(d.countryRank)}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {rows && !sorted.length ? <div className="text-xl text-white/60">Noch keine Spieler mit IFPA-Rang.</div> : null}
        <div className="mt-6 text-sm text-white/30">▲▼ = Veränderung zum Vormonat · 🇩🇪 = Rang im Land</div>
      </div>
    </main>
  );
}
