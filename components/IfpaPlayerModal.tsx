"use client";
// 🌍 Fenster mit IFPA-Spielerprofil (großes Foto, Werte, Verlauf, Turniere) – z. B. beim Anklicken in der Weltrangliste

import { useEffect, useState } from "react";
import type { IfpaSummary } from "@/lib/ifpa";
import { countryDe, Flag } from "@/components/IfpaBadge";
import { IfpaHistoryChart } from "@/components/IfpaProfileCard";
import IfpaResults from "@/components/IfpaResults";
import { IfpaAchievementList } from "@/components/IfpaAchievements";

const fmt = (n: number | null | undefined, d = 0) =>
  n === null || n === undefined ? "–" : n.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-white p-2.5">
      <div className="text-[11px] text-neutral-500">{label}</div>
      <div className="text-lg font-bold tabular-nums">{value}</div>
      {sub ? <div className="text-[11px] text-neutral-500">{sub}</div> : null}
    </div>
  );
}

export default function IfpaPlayerModal({ ifpaId, fallbackName, fallbackPhoto, onClose }: {
  ifpaId: number;
  fallbackName?: string;
  fallbackPhoto?: string | null;
  onClose: () => void;
}) {
  const [p, setP] = useState<IfpaSummary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<"curve" | "results">("curve");

  useEffect(() => {
    let off = false;
    setP(null);
    setErr(null);
    fetch(`/api/ifpa/player?ifpa=${ifpaId}&ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (off) return;
        if (!j.ok) setErr(j.error ?? "Fehler");
        else setP(j.player);
      })
      .catch(() => !off && setErr("Spieler konnte nicht geladen werden"));
    return () => {
      off = true;
    };
  }, [ifpaId]);

  // Esc schließt
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const photo = p?.photo ?? fallbackPhoto ?? null;
  const name = p?.name ?? fallbackName ?? `IFPA #${ifpaId}`;

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-black/50 p-3 sm:items-center" onClick={onClose}>
      <div className="relative w-full max-w-2xl rounded-2xl bg-neutral-50 p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={onClose} className="absolute right-3 top-3 rounded-full bg-white px-2.5 py-1 text-sm shadow" title="Schließen">
          ✕
        </button>

        <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} alt={name} className="h-40 w-40 shrink-0 rounded-2xl object-cover shadow-md ring-4 ring-white" />
          ) : (
            <div className="flex h-40 w-40 shrink-0 items-center justify-center rounded-2xl bg-neutral-200 text-4xl font-black text-neutral-500">
              {name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1 text-center sm:text-left">
            <div className="text-2xl font-black">{name}</div>
            {p ? (
              <div className="text-sm text-neutral-600">
                <Flag code={p.countryCode} /> {countryDe(p.countryCode, p.country)} · IFPA #{ifpaId}
              </div>
            ) : null}
            {p ? (
              <div className="mt-2 text-3xl font-black text-sky-700">
                WPPR #{fmt(p.wpprRank)}
                {p.lastMonthRank && p.wpprRank && p.lastMonthRank !== p.wpprRank ? (
                  <span className={"ml-2 text-base " + (p.lastMonthRank > p.wpprRank ? "text-emerald-600" : "text-red-600")}>
                    {p.lastMonthRank > p.wpprRank ? `▲${p.lastMonthRank - p.wpprRank}` : `▼${p.wpprRank - p.lastMonthRank}`}
                  </span>
                ) : null}
              </div>
            ) : null}
            <a
              className="mt-2 inline-block text-xs text-neutral-500 underline"
              href={`https://www.ifpapinball.com/players/view.php?p=${ifpaId}`}
              target="_blank"
              rel="noreferrer"
            >
              Auf der IFPA-Seite öffnen ↗
            </a>
          </div>
        </div>

        {err ? <div className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</div> : null}
        {!p && !err ? <div className="mt-3 text-sm text-neutral-500">Profil wird geladen …</div> : null}

        {p ? (
          <>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label="WPPR-Punkte" value={fmt(p.wpprPoints, 2)} />
              <Stat label="Rating" value={fmt(p.ratingValue)} sub={p.ratingRank ? `Rang #${fmt(p.ratingRank)}` : undefined} />
              <Stat
                label={`Rang ${countryDe(p.countryCode, p.country) || "im Land"}`}
                value={p.countryRank ? `#${fmt(p.countryRank)}` : "–"}
              />
              <Stat label="bester Rang" value={p.highestRank ? `#${fmt(p.highestRank)}` : "–"} />
              <Stat label="vor 1 Monat" value={p.lastMonthRank ? `#${fmt(p.lastMonthRank)}` : "–"} />
              <Stat label="vor 1 Jahr" value={p.lastYearRank ? `#${fmt(p.lastYearRank)}` : "–"} />
              <Stat label="IFPA-Turniere" value={fmt(p.events)} />
            </div>

            <div className="mt-3">
              <IfpaAchievementList data={p} />
            </div>

            <div className="mt-4 flex gap-2">
              {(["curve", "results"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={"rounded-full border px-3 py-1 text-sm " + (tab === k ? "bg-black font-semibold text-white" : "bg-white")}
                >
                  {k === "curve" ? "📈 Verlauf" : "🏅 Turniere"}
                </button>
              ))}
            </div>
            <div className="mt-2 rounded-xl border bg-white p-3">
              {tab === "curve" ? <IfpaHistoryChart ifpaId={ifpaId} /> : <IfpaResults url={`/api/ifpa/results?ifpa=${ifpaId}`} />}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
