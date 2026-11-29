"use client";

// 📈 Spieler-Statistik: Bilanz der letzten 10 Spiele (unter der Überblickskarte).
// Gleiche Rechnung und Optik wie die Bilanz im Turnier – je Spiel Score / Ø / Bestwert
// (Stand vor dem jeweiligen Turnier, gleiche Location + Flipper). Daten: /api/players/score-balance

import { useEffect, useState } from "react";
import { MatchBlock, pctTxt } from "@/components/ScoreBalanceAdmin";
import { formatLabel } from "@/lib/formatLabel";
import type { BalanceRow, BalanceSummary } from "@/lib/scoreBalance";

type Group = {
  tournamentId: string;
  tournamentName: string | null;
  createdAt: string | null;
  format?: string | null;
  playMinutes?: number | null;
  rows: BalanceRow[];
};

const fmtDate = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" });
};

export default function PlayerScoreBalanceCard({ profileId }: { profileId: string }) {
  const [data, setData] = useState<{ groups: Group[]; summary: BalanceSummary | null } | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(false);
    fetch(`/api/players/score-balance?profileId=${encodeURIComponent(profileId)}&ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        if (!j?.ok) setError(true);
        else setData({ groups: j.groups ?? [], summary: j.summary ?? null });
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [profileId]);

  const s = data?.summary ?? null;

  return (
    <div className="rounded-2xl border bg-white p-4 shadow-sm">
      <div className="flex items-baseline justify-between gap-2">
        <div>
          <div className="font-semibold">📈 Bilanz – letzte 10 Spiele</div>
          <div className="text-xs text-neutral-500">
            Score im Vergleich zum eigenen Ø und Bestwert an Flipper + Location (Stand vor dem jeweiligen Turnier)
          </div>
        </div>
        {s ? (
          <div
            className={
              "shrink-0 text-lg font-black tabular-nums " +
              (s.meanPct == null ? "text-neutral-400" : s.meanPct >= 0 ? "text-emerald-600" : "text-red-500")
            }
            title="mittlere Abweichung vom eigenen Ø (nur Scores mit Vergleichswert)"
          >
            {s.meanPct == null ? "–" : pctTxt(s.meanPct)}
          </div>
        ) : null}
      </div>

      {error ? (
        <div className="mt-2 text-sm text-neutral-500">Bilanz konnte nicht geladen werden.</div>
      ) : !data ? (
        <div className="mt-2 text-sm text-neutral-500">Lade …</div>
      ) : !data.groups.length ? (
        <div className="mt-2 text-sm text-neutral-500">Noch keine Scores aus Turnieren mit Location (ohne Timeplay/DYP).</div>
      ) : (
        <>
          {s ? (
            <div className="mt-1 text-xs text-neutral-500">
              {s.aboveAvg} von {s.withAvg} über Ø
              {s.newBests ? ` · 💪 ${s.newBests} neue${s.newBests === 1 ? "r" : ""} Bestwert${s.newBests === 1 ? "" : "e"}` : ""}
            </div>
          ) : null}
          <div className="mt-2 grid gap-x-6 gap-y-2 lg:grid-cols-2">
            {data.groups.map((g) => (
              <div key={g.tournamentId} className="flex flex-col gap-1.5 lg:col-span-2">
                <div className="mt-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
                  <span className="truncate">{g.tournamentName || "Turnier"}</span>
                  {/* Modus + ⏱️ Spielzeit (Round the Pinball) – Ø/Bestwert gelten für diese Spielzeit (≈ = umgerechnet) */}
                  {g.format ? (
                    <span className="shrink-0 normal-case tracking-normal text-neutral-500">
                      {formatLabel(g.format)}
                      {g.playMinutes ? ` · ${g.playMinutes} min` : ""}
                    </span>
                  ) : null}
                  <span className="shrink-0">{fmtDate(g.createdAt)}</span>
                  <span className="h-px flex-1 bg-neutral-200" />
                </div>
                <div className="grid gap-x-6 gap-y-1.5 lg:grid-cols-2">
                  {g.rows.map((r) => (
                    <MatchBlock key={r.matchId} r={r} scoreLabel="Score" />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
