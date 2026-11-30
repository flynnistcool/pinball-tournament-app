"use client";
// 🌍 IFPA-Werte auf der öffentlichen Profilseite /p/[id] (nur anzeigen, ohne Login)

import { useState } from "react";
import type { IfpaSummary } from "@/lib/ifpa";
import { countryDe, Flag } from "@/components/IfpaBadge";
import { IfpaAchievementList } from "@/components/IfpaAchievements";
import IfpaResults from "@/components/IfpaResults";

const fmt = (n: number | null | undefined, d = 0) =>
  n === null || n === undefined ? "–" : n.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });

export default function IfpaPublicCard({
  profileId,
  ifpaId,
  data,
  fetchedAt,
}: {
  profileId: string;
  ifpaId: number | null;
  data: IfpaSummary | null;
  fetchedAt: string | null;
}) {
  const [showRes, setShowRes] = useState(false);
  if (!ifpaId || !data) return null;
  return (
    <div className="space-y-3 rounded-2xl border bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-sm text-neutral-500">🌍 IFPA-Weltrangliste</div>
          <div className="text-2xl font-black">WPPR #{fmt(data.wpprRank)}</div>
          <div className="text-sm">
            {fmt(data.wpprPoints, 2)} Punkte · Rating <b>{fmt(data.ratingValue)}</b>
            {data.ratingRank ? <span className="text-neutral-500"> (#{fmt(data.ratingRank)})</span> : null}
          </div>
          {data.countryRank ? (
            <div className="text-sm">
              <Flag code={data.countryCode} /> <b>#{fmt(data.countryRank)}</b> in {countryDe(data.countryCode, data.country)}
            </div>
          ) : null}
          <div className="text-xs text-neutral-500">
            bester Rang #{fmt(data.highestRank)} · {fmt(data.events)} Turniere
            {fetchedAt ? ` · Stand ${new Date(fetchedAt).toLocaleDateString("de-DE")}` : ""}
          </div>
        </div>
        <a
          className="rounded-xl border px-3 py-2 text-sm"
          href={`https://www.ifpapinball.com/players/view.php?p=${ifpaId}`}
          target="_blank"
          rel="noreferrer"
        >
          IFPA-Seite ↗
        </a>
      </div>
      <IfpaAchievementList data={data} />
      <button type="button" className="text-sm underline" onClick={() => setShowRes((v) => !v)}>
        🏅 IFPA-Turniere {showRes ? "zuklappen" : "anzeigen"}
      </button>
      {showRes ? <IfpaResults url={`/api/public/ifpa?kind=results&profile=${encodeURIComponent(profileId)}`} /> : null}
    </div>
  );
}
