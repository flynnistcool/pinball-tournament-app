"use client";

// ⭐ Reiter „Stern“ auf der Übersichtsseite (nur Admins): Daten aus deinem Stern-Insider-Connected-Konto.
// Unter-Reiter werden nach und nach aus der früheren Stern-Statistik-App übernommen.

import { useCallback, useState } from "react";
import SternHighscores from "@/components/stern/SternHighscores";
import SternLeaderboards from "@/components/stern/SternLeaderboards";
import SternStats from "@/components/stern/SternStats";
import SternHistory from "@/components/stern/SternHistory";
import SternAlerts from "@/components/stern/SternAlerts";
import SternPlay from "@/components/stern/SternPlay";
import SternLinks from "@/components/stern/SternLinks";
import SternTournaments from "@/components/stern/SternTournaments";
import SternTv from "@/components/stern/SternTv";

type SubTab = "highscores" | "ranglisten" | "statistiken" | "verlauf" | "technik" | "verknuepfen" | "turniere" | "tv";

const SUB_TABS: { id: SubTab; label: string; ready: boolean }[] = [
  { id: "highscores", label: "🏆 Highscores", ready: true },
  { id: "ranglisten", label: "📋 Ranglisten", ready: true },
  { id: "statistiken", label: "📊 Meine Statistiken", ready: true },
  { id: "verlauf", label: "🕒 Spielverlauf", ready: true },
  { id: "technik", label: "🔧 Technik-Meldungen", ready: true },
  { id: "verknuepfen", label: "🔗 Verknüpfen", ready: true },
  { id: "turniere", label: "🏁 Turniere", ready: true },
  { id: "tv", label: "📺 TV", ready: true },
];

export default function SternTab() {
  const [sub, setSub] = useState<SubTab>("highscores");
  const [reloadKey, setReloadKey] = useState(0);
  const bump = useCallback(() => setReloadKey((k) => k + 1), []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-2">
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto whitespace-nowrap pb-1 md:flex-wrap md:overflow-visible">
        {SUB_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            disabled={!t.ready}
            onClick={() => setSub(t.id)}
            title={t.ready ? undefined : "Kommt bald"}
            className={
              "whitespace-nowrap rounded-full border px-3 py-1.5 text-sm transition " +
              (sub === t.id
                ? "border-black bg-black text-white"
                : t.ready
                ? "border-neutral-200 text-neutral-700 hover:bg-neutral-100"
                : "cursor-not-allowed border-dashed border-neutral-200 text-neutral-400")
            }
          >
            {t.label}
            {t.ready ? "" : " · bald"}
          </button>
        ))}
      </div>
        <div className="shrink-0">
          <SternPlay onChange={bump} />
        </div>
      </div>

      {sub === "highscores" ? <SternHighscores /> : null}
      {sub === "ranglisten" ? <SternLeaderboards /> : null}
      {sub === "statistiken" ? <SternStats /> : null}
      {sub === "verlauf" ? <SternHistory reloadKey={reloadKey} /> : null}
      {sub === "technik" ? <SternAlerts /> : null}
      {sub === "verknuepfen" ? <SternLinks /> : null}
      {sub === "turniere" ? <SternTournaments /> : null}
      {sub === "tv" ? <SternTv /> : null}
    </div>
  );
}
