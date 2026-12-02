"use client";

// 🏆 Best-Score am Infobildschirm: Leiste über der Tabelle –
//   Restzeit · Spiele gesamt · je Flipper: wer spielt gerade, wer ist als Nächstes dran, wie viele warten.
// useBestScoreLive lädt den Stand (öffentlich, /api/public/best-score) alle 5 s.

import { useEffect, useState } from "react";
import { bestScoreEnded, bestScoreSettingsText, playingAt, queueOf, type BsState } from "@/lib/bestScore";

export function useBestScoreLive(code: string, on: boolean): BsState | null {
  const [state, setState] = useState<BsState | null>(null);
  useEffect(() => {
    if (!on || !code) {
      setState(null);
      return;
    }
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch(`/api/public/best-score?code=${encodeURIComponent(code)}&ts=${Date.now()}`, { cache: "no-store" });
        const j = await r.json().catch(() => ({}));
        if (alive && j?.ok) setState(j.state as BsState);
      } catch {
        /* nächster Versuch in 5 s */
      }
    };
    void load();
    const t = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [code, on]);
  return state;
}

export default function BestScoreTvStrip({
  state,
  machines,
  playerName,
}: {
  state: BsState | null;
  /** in Anzeige-Reihenfolge: matchId + Name */
  machines: { matchId: string; name: string }[];
  playerName: (playerId: string) => string;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);
  if (!state) return null;
  const ended = bestScoreEnded(state.settings, now);
  const endMs = state.settings.endAt ? new Date(state.settings.endAt).getTime() - now : null;
  const games = state.games;
  const running = games.filter((g) => g.status === "playing").length;

  return (
    <div className="mb-3 rounded-2xl bg-white/5 p-3 ring-1 ring-white/10">
      <div className="mb-2 flex flex-wrap items-center gap-3 text-white/80">
        <span className="text-lg font-bold text-amber-300">🏆 Best-Score</span>
        {endMs != null ? (
          <span className={"rounded-full px-3 py-0.5 font-semibold " + (ended ? "bg-red-500/20 text-red-300" : endMs < 600000 ? "bg-amber-400/20 text-amber-200" : "bg-white/10")}>
            {ended ? "⏰ Endzeit erreicht – laufende Spiele noch fertig" : `⏳ noch ${Math.floor(endMs / 3600000) > 0 ? `${Math.floor(endMs / 3600000)} h ` : ""}${Math.ceil((endMs % 3600000) / 60000)} min`}
          </span>
        ) : null}
        <span>
          🎮 {games.length} Spiele · ▶️ {running} laufen
        </span>
        <span className="text-sm text-white/50">{bestScoreSettingsText(state.settings)}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {machines.map(({ matchId, name }) => {
          const locked = state.machines.find((m) => m.id === matchId)?.locked === true;
          const p = playingAt(games, matchId);
          const q = queueOf(state.queue, matchId);
          return (
            <div
              key={matchId}
              className={
                "min-w-[10rem] rounded-xl px-3 py-1.5 text-sm ring-1 " +
                (locked ? "bg-white/5 text-white/40 ring-white/10" : p ? "bg-sky-500/20 text-white ring-sky-300/50" : "bg-emerald-500/10 text-white/80 ring-emerald-300/30")
              }
            >
              <div className="truncate font-semibold">{name}</div>
              <div className="truncate text-xs">
                {locked ? "🔧 gesperrt" : p ? `▶️ ${playerName(String(p.player_id))}` : "✅ frei"}
                {!locked && q.length ? ` · ⏭️ ${playerName(String(q[0].player_id))}${q.length > 1 ? ` +${q.length - 1}` : ""}` : ""}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
