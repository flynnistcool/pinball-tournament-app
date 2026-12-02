"use client";

// 🏆 Best-Score: Restzeit-Block für die mitlaufende rechte Spalte im Admin (über dem Leaderboard).
// Zeigt groß "noch 9 min" (unter 10 min gelb, abgelaufen rot), Endzeit, Spiele + laufende Spiele.
// Daten: useBestScoreLive (alle 5 s); die Minuten zählen jede Sekunde mit.

import { useEffect, useState } from "react";
import { useBestScoreLive } from "@/components/BestScoreTvStrip";
import { bestScoreEnded } from "@/lib/bestScore";

function restText(ms: number): string {
  const totalMin = Math.ceil(ms / 60000);
  if (totalMin >= 60) return `${Math.floor(totalMin / 60)} h ${totalMin % 60} min`;
  if (ms < 60000) return `${Math.max(0, Math.ceil(ms / 1000))} s`;
  return `${totalMin} min`;
}

export default function BestScoreTimeCard({ code, finished }: { code: string; finished?: boolean }) {
  const state = useBestScoreLive(code, !finished);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!state || finished) return null;

  const games = state.games.length;
  const running = state.games.filter((g) => g.status === "playing").length;
  const endAt = state.settings.endAt;
  const ended = bestScoreEnded(state.settings, now);
  const ms = endAt ? new Date(endAt).getTime() - now : null;
  const tone = !endAt
    ? "border-neutral-200 bg-neutral-50 text-neutral-800"
    : ended
    ? "border-red-300 bg-red-50 text-red-700"
    : (ms as number) < 10 * 60000
    ? "border-amber-300 bg-amber-50 text-amber-800"
    : "border-emerald-200 bg-emerald-50 text-emerald-800";

  return (
    <div className={`mb-2 rounded-2xl border-2 px-3 py-2 ${tone}`}>
      <div className="text-xs font-semibold uppercase tracking-wide opacity-70">🏆 Best-Score</div>
      <div className="text-2xl font-black tabular-nums leading-tight">
        {!endAt ? "∞ ohne Endzeit" : ended ? "⏰ Zeit um" : `⏳ noch ${restText(ms as number)}`}
      </div>
      <div className="text-xs opacity-80">
        {endAt
          ? ended
            ? "nur noch laufende Spiele fertig spielen"
            : `bis ${new Date(endAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr`
          : "läuft, bis das Turnier beendet wird"}
        {` · 🎮 ${games} ${games === 1 ? "Spiel" : "Spiele"}`}
        {running ? ` · ▶️ ${running} ${running === 1 ? "läuft" : "laufen"}` : ""}
      </div>
    </div>
  );
}
