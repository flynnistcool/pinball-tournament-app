// 📈 Bilanz im laufenden Turnier: Finale-Scores dazunehmen (reine Logik).
// Die Finale-Spiele stehen in eigenen Tabellen (final_*). Für die Bilanz-Rechnung (lib/scoreBalance.ts) werden
// die Spiele MIT Scores als zusätzliche „Runde Finale“ + Matches + Ergebnisse angehängt – die Rechnung bleibt gleich.

import type { StageView } from "@/lib/finaleFeed";

export const FINALE_BALANCE_ROUND = "finale";
/** sortiert die Finale-Spiele in der Bilanz nach oben (neuer als jede Vorrunde) */
const FINALE_ROUND_NO = 9999;

type Machine = { id: string; name: string | null };
type Extras = {
  rounds: { id: string; number: number | null; label: string }[];
  matches: { id: string; round_id: string; machine_id: string | null }[];
  match_players: { match_id: string; player_id: string; score: number | null }[];
};

export function finaleBalanceExtras(stage: StageView | null | undefined, machines: readonly Machine[]): Extras {
  const out: Extras = { rounds: [], matches: [], match_players: [] };
  if (!stage) return out;
  const idByName = new Map(machines.map((m) => [String(m.name ?? "").trim().toLowerCase(), String(m.id)]));
  const idOf = (name: string | null | undefined) => (name ? idByName.get(name.trim().toLowerCase()) ?? null : null);
  const add = (gameId: string, machineId: string | null, scores: Record<string, number | null | undefined>) => {
    const entries = Object.entries(scores).filter(([, v]) => typeof v === "number" && v > 0) as [string, number][];
    if (!machineId || !entries.length) return;
    const mid = `finale:${gameId}`;
    out.matches.push({ id: mid, round_id: FINALE_BALANCE_ROUND, machine_id: machineId });
    for (const [pid, score] of entries) out.match_players.push({ match_id: mid, player_id: pid, score });
  };

  for (const f of stage.fields) {
    if (f.ko) {
      for (const m of f.ko.matches) for (const g of m.games) if (g.scores) add(g.id, idOf(g.machine_name), g.scores);
    } else if (f.race) {
      for (const g of f.race.games) if (g.scores) add(g.id, idOf(g.machine_name), g.scores);
    } else {
      for (const d of f.duels) {
        if (!d.winner || d.walkover) continue;
        add(d.id, d.machine_id ?? idOf(d.machine_name), { [d.a.id]: d.score_a, [d.b.id]: d.score_b });
      }
    }
  }
  if (out.matches.length) out.rounds.push({ id: FINALE_BALANCE_ROUND, number: FINALE_ROUND_NO, label: "Finale" });
  return out;
}
