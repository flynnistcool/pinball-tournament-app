"use client";

// 📈 Spieler-Statistik → Turniererfolge: aufgeklapptes Turnier zeigt die Bilanz ALLER Spieler dieses Turniers –
// genau wie auf der Turnierseite (ScoreBalanceAdmin, eingebettet). Turnierdaten: /api/tournaments/load

import { useEffect, useState } from "react";
import ScoreBalanceAdmin from "@/components/ScoreBalanceAdmin";

type LoadData = {
  players?: { id: string; name?: string | null; profile_id?: string | null }[];
  machines?: { id: string; name: string | null; icon_emoji?: string | null }[];
  rounds?: { id: string; number: number | null }[];
  matches?: { id: string; round_id: string; machine_id: string | null }[];
  match_players?: { match_id: string; player_id: string; score: number | string | null }[];
};

export default function TournamentBalancePanel({
  code,
  profiles,
}: {
  code: string;
  profiles?: readonly { id: string; is_bot?: boolean | null }[];
}) {
  const [data, setData] = useState<LoadData | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(false);
    fetch(`/api/tournaments/load?code=${encodeURIComponent(code)}&ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!alive) return;
        if (!ok || !j?.tournament) setError(true);
        else setData(j as LoadData);
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [code]);

  if (error) return <div className="text-sm text-neutral-500">Turnier konnte nicht geladen werden.</div>;
  if (!data) return <div className="text-sm text-neutral-500">Lade Bilanz …</div>;
  return (
    <div>
      <div className="mb-2 text-sm font-semibold">📈 Bilanz aller Spieler</div>
      <ScoreBalanceAdmin code={code} data={data} profiles={profiles} embedded />
    </div>
  );
}
