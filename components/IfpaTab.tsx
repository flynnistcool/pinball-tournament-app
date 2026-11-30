"use client";
// 🌍 Reiter "IFPA": Vereins-Weltrangliste (+ später Kalender, Serien)

import { useCallback, useEffect, useMemo, useState } from "react";
import type { IfpaSummary } from "@/lib/ifpa";
import { countryDe, Flag } from "@/components/IfpaBadge";
import IfpaRefreshAllButton from "@/components/IfpaRefreshAllButton";
import { IfpaCalendar, IfpaSeriesView } from "@/components/IfpaCalendarSeries";
import IfpaWorldTop from "@/components/IfpaWorldTop";
import IfpaPlayerModal from "@/components/IfpaPlayerModal";

type ClubRow = {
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

/** ▲3 / ▼2 / – : kleiner Rang = besser */
function Trend({ from, to }: { from: number | null | undefined; to: number | null | undefined }) {
  if (!from || !to || from === to) return <span className="text-neutral-300">–</span>;
  const d = from - to;
  return <span className={"font-semibold " + (d > 0 ? "text-emerald-600" : "text-red-600")}>{d > 0 ? `▲${d}` : `▼${-d}`}</span>;
}

function Avatar({ r }: { r: ClubRow }) {
  if (r.avatar_url) return <img src={r.avatar_url} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />;
  return (
    <span
      className={"inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-base " + (r.color ? "" : "bg-neutral-200")}
      style={r.color ? { background: r.color } : undefined}
    >
      {r.icon || <span className="text-[10px] font-bold text-neutral-600">{r.name.slice(0, 2).toUpperCase()}</span>}
    </span>
  );
}

const NEWS_DAYS = 45;

function IfpaClubRanking({ isAdmin }: { isAdmin: boolean }) {
  const [open, setOpen] = useState<ClubRow | null>(null); // 🌍 angeklickter Spieler
  const [rows, setRows] = useState<ClubRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const r = await fetch(`/api/ifpa/club?ts=${Date.now()}`, { cache: "no-store" });
      const j = await r.json();
      if (!j.ok) setErr(j.error ?? "Fehler");
      else setRows(j.players ?? []);
    } catch {
      setErr("Rangliste konnte nicht geladen werden");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const sorted = useMemo(
    () =>
      (rows ?? []).slice().sort((a, b) => {
        const ra = a.ifpa_data?.wpprRank ?? Infinity;
        const rb = b.ifpa_data?.wpprRank ?? Infinity;
        return ra - rb || a.name.localeCompare(b.name, "de");
      }),
    [rows]
  );

  // 📰 Rang-Änderungen der letzten Wochen
  const news = useMemo(() => {
    const since = Date.now() - NEWS_DAYS * 86400000;
    return sorted
      .filter((r) => r.ifpa_data?.change && new Date(r.ifpa_data.change.at).getTime() >= since)
      .sort((a, b) => String(b.ifpa_data?.change?.at).localeCompare(String(a.ifpa_data?.change?.at)));
  }, [sorted]);

  const lastFetch = useMemo(() => {
    const t = (rows ?? []).map((r) => r.ifpa_fetched_at).filter(Boolean).sort().pop();
    return t ? new Date(t).toLocaleString("de-DE") : null;
  }, [rows]);

  if (err) return <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</div>;
  if (!rows) return <div className="text-sm text-neutral-500">🌍 Rangliste wird geladen …</div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-lg font-black">🏆 Unsere Spieler in der Welt</div>
          <div className="text-xs text-neutral-500">
            IFPA-Weltrangliste (WPPR) · {sorted.length} Spieler mit IFPA-Nummer{lastFetch ? ` · Stand ${lastFetch}` : ""}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/public/ifpa"
            target="_blank"
            rel="noreferrer"
            className="rounded-xl border bg-white px-3 py-2 text-sm font-medium hover:bg-neutral-50"
            title="Rangliste als TV-Seite (ohne Login) öffnen"
          >
            📺 TV-Ansicht
          </a>
          {isAdmin ? <IfpaRefreshAllButton onDone={load} /> : null}
        </div>
      </div>

      {news.length ? (
        <div className="rounded-xl border border-sky-200 bg-sky-50 p-3">
          <div className="mb-1 text-sm font-semibold text-sky-900">📰 Neu in den letzten {NEWS_DAYS} Tagen</div>
          <ul className="space-y-0.5 text-sm">
            {news.map((r) => {
              const c = r.ifpa_data!.change!;
              return (
                <li key={r.id}>
                  <b>{r.name}</b>{" "}
                  {c.from && c.to && c.from !== c.to ? (
                    <>
                      <Trend from={c.from} to={c.to} /> auf WPPR #{fmt(c.to)}
                    </>
                  ) : null}
                  {c.countryFrom && c.countryTo && c.countryFrom !== c.countryTo ? (
                    <>
                      {" "}
                      · <Flag code={r.ifpa_data?.countryCode} /> <Trend from={c.countryFrom} to={c.countryTo} /> auf #{fmt(c.countryTo)}
                    </>
                  ) : null}
                  <span className="text-xs text-neutral-500"> · {new Date(c.at).toLocaleDateString("de-DE")}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {sorted.length ? (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Spieler</th>
                <th className="px-3 py-2 text-right">WPPR-Rang</th>
                <th className="px-3 py-2 text-right" title="Veränderung zum Rang vor einem Monat">
                  Monat
                </th>
                <th className="px-3 py-2 text-right">Land</th>
                <th className="px-3 py-2 text-right">Punkte</th>
                <th className="px-3 py-2 text-right">Rating</th>
                <th className="hidden px-3 py-2 text-right sm:table-cell">bester Rang</th>
                <th className="hidden px-3 py-2 text-right sm:table-cell">Turniere</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((r, i) => {
                const d = r.ifpa_data;
                const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : null;
                return (
                  <tr key={r.id} className="cursor-pointer border-t hover:bg-neutral-50" onClick={() => setOpen(r)} title="Profil anzeigen">
                    <td className="px-3 py-2 tabular-nums text-neutral-500">{medal ?? `${i + 1}.`}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <Avatar r={r} />
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{r.name}</div>
                          <a
                            className="text-[11px] text-neutral-400 underline"
                            href={`https://www.ifpapinball.com/players/view.php?p=${r.ifpa_id}`}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                          >
                            IFPA #{r.ifpa_id}
                          </a>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums">{d?.wpprRank ? `#${fmt(d.wpprRank)}` : "–"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      <Trend from={d?.lastMonthRank} to={d?.wpprRank} />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums" title={countryDe(d?.countryCode, d?.country)}>
                      {d?.countryRank ? (
                        <>
                          <Flag code={d.countryCode} /> #{fmt(d.countryRank)}
                        </>
                      ) : (
                        "–"
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmt(d?.wpprPoints, 2)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmt(d?.ratingValue)}</td>
                    <td className="hidden px-3 py-2 text-right tabular-nums sm:table-cell">{d?.highestRank ? `#${fmt(d.highestRank)}` : "–"}</td>
                    <td className="hidden px-3 py-2 text-right tabular-nums sm:table-cell">{fmt(d?.events)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-xl border bg-white p-4 text-sm text-neutral-600">
          Noch kein Spieler mit IFPA-Nummer. Im Reiter <b>Spieler</b> → Spieler öffnen → <b>Profil bearbeiten</b> → „🌍 IFPA-Nummer eintragen“.
        </div>
      )}
      <div className="text-[11px] text-neutral-400">
        „Monat“ = Veränderung zum Rang vor einem Monat (laut IFPA). Werte werden höchstens einmal am Tag je Spieler neu geholt.
      </div>

      {open ? (
        <IfpaPlayerModal
          ifpaId={open.ifpa_id}
          fallbackName={open.name}
          fallbackPhoto={open.avatar_url ?? open.ifpa_data?.photo ?? null}
          onClose={() => setOpen(null)}
        />
      ) : null}

      {/* 🌍 Aktuelle Weltrangliste Top 30 (eigene Spieler mit ⭐) */}
      <div className="pt-2">
        <IfpaWorldTop count={30} ourIds={new Set(sorted.map((r) => Number(r.ifpa_id)))} />
      </div>
    </div>
  );
}

export default function IfpaTab({ isAdmin }: { isAdmin: boolean }) {
  const [sub, setSub] = useState<"ranking" | "calendar" | "series">("ranking");
  const SUBS: { id: typeof sub; label: string; soon?: boolean }[] = [
    { id: "ranking", label: "🏆 Rangliste" },
    { id: "calendar", label: "📅 Kalender" },
    { id: "series", label: "🏅 Serien" },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {SUBS.map((s) => (
          <button
            key={s.id}
            type="button"
            disabled={s.soon}
            onClick={() => setSub(s.id)}
            className={
              "rounded-full border px-3 py-1 text-sm " +
              (sub === s.id ? "bg-black font-semibold text-white" : "bg-white text-neutral-600") +
              (s.soon ? " opacity-50" : "")
            }
            title={s.soon ? "kommt bald" : undefined}
          >
            {s.label}
            {s.soon ? <span className="ml-1 text-[10px]">bald</span> : null}
          </button>
        ))}
      </div>
      {sub === "ranking" ? <IfpaClubRanking isAdmin={isAdmin} /> : null}
      {sub === "calendar" ? <IfpaCalendar isAdmin={isAdmin} /> : null}
      {sub === "series" ? <IfpaSeriesView /> : null}
    </div>
  );
}
