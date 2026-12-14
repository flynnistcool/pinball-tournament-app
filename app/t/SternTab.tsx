"use client";

// 🎯 Reiter „Stern“ auf der Übersichtsseite (nur Admins): Daten aus deinem Stern-Insider-Connected-Konto.
// Unter-Reiter werden nach und nach aus der früheren Stern-Statistik-App übernommen.

import { useState } from "react";
import SternHighscores from "@/components/stern/SternHighscores";
import SternLeaderboards from "@/components/stern/SternLeaderboards";

type SubTab = "highscores" | "ranglisten" | "statistiken" | "verlauf" | "technik";

const SUB_TABS: { id: SubTab; label: string; ready: boolean }[] = [
  { id: "highscores", label: "🏆 Highscores", ready: true },
  { id: "ranglisten", label: "📋 Ranglisten", ready: true },
  { id: "statistiken", label: "📊 Meine Statistiken", ready: false },
  { id: "verlauf", label: "🕒 Spielverlauf", ready: false },
  { id: "technik", label: "🔧 Technik-Meldungen", ready: false },
];

export default function SternTab() {
  const [sub, setSub] = useState<SubTab>("highscores");

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 overflow-x-auto whitespace-nowrap pb-1 md:flex-wrap md:overflow-visible">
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

      {sub === "highscores" ? <SternHighscores /> : null}
      {sub === "ranglisten" ? <SternLeaderboards /> : null}
    </div>
  );
}
