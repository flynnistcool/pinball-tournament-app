// 🏆 Super-Finale: Wer kommt ins Finale? (reine Logik, Nutzer 2026-12-07)
//
// Reihenfolge wie die Tabelle (/api/stats): Punkte (lib/points.ts matchPoints) → Siege.
// Danach NUR für das Finale: Direktvergleich innerhalb der gleichstehenden Gruppe
// (wie oft lag ein Spieler in gemeinsamen Spielen vor den anderen der Gruppe).
// Ist auch der gleich und geht der Gleichstand über die Finale-Grenze (Platz 4/5),
// entscheidet der Admin (Stechen) – niemals das Alphabet.
// Startpunkte: wie bisher nach Punkten (gleiche Punkte = gleiche Startpunkte).

import { matchPoints } from "@/lib/points";

export type SeedPlayer = { id: string; name: string };
export type SeedRow = {
  player_id: string;
  match_id: string;
  position: number | null;
  format: string | null;
};

export type SeedEntry = {
  id: string;
  name: string;
  points: number;
  wins: number;
  /** Siege im Direktvergleich gegen die gleichstehende Gruppe (null = kein Gleichstand) */
  h2h: number | null;
  /** Competition-Rang nach Punkten (1,1,3 …) → Startpunkte */
  pointsRank: number;
};

export type SeedTie = {
  /** alle Spieler des nicht entscheidbaren Gleichstands an der Grenze */
  candidates: string[];
  /** so viele davon kommen ins Finale */
  slots: number;
};

export type SeedResult = {
  order: SeedEntry[];
  /** sicher im Finale */
  sure: string[];
  tie: SeedTie | null;
  /** Hinweise, z. B. "Gleichstand um Platz 4 – Anna gewinnt den Direktvergleich (5:3)" */
  notes: string[];
};

export function computeFinalSeeding(players: readonly SeedPlayer[], rows: readonly SeedRow[], size = 4): SeedResult {
  const ids = new Set(players.map((p) => p.id));

  // Spieler je Match (alle Zeilen – wie /api/stats)
  const perMatch = new Map<string, SeedRow[]>();
  for (const r of rows) {
    const list = perMatch.get(r.match_id) ?? [];
    list.push(r);
    perMatch.set(r.match_id, list);
  }

  const points = new Map<string, number>();
  const wins = new Map<string, number>();
  for (const r of rows) {
    if (r.position == null || !ids.has(r.player_id)) continue;
    const n = perMatch.get(r.match_id)?.length ?? 0;
    points.set(r.player_id, (points.get(r.player_id) ?? 0) + matchPoints(r.position, n, r.format));
    if (r.position === 1) wins.set(r.player_id, (wins.get(r.player_id) ?? 0) + 1);
  }

  const base = players.map((p) => ({ id: p.id, name: p.name, points: points.get(p.id) ?? 0, wins: wins.get(p.id) ?? 0 }));
  base.sort((a, b) => b.points - a.points || b.wins - a.wins || a.name.localeCompare(b.name, "de"));

  /** Direktvergleich: a lag in gemeinsamen Spielen so oft vor b */
  const ahead = (a: string, b: string) => {
    let n = 0;
    for (const list of perMatch.values()) {
      const pa = list.find((x) => x.player_id === a)?.position;
      const pb = list.find((x) => x.player_id === b)?.position;
      if (pa != null && pb != null && pa < pb) n++;
    }
    return n;
  };

  // Gruppen mit gleichen Punkten + Siegen bilden und per Direktvergleich ordnen
  const order: (Omit<SeedEntry, "pointsRank"> & { block: number })[] = [];
  const notes: string[] = [];
  let block = 0;
  for (let i = 0; i < base.length; ) {
    let j = i + 1;
    while (j < base.length && base[j].points === base[i].points && base[j].wins === base[i].wins) j++;
    const group = base.slice(i, j);
    if (group.length === 1) {
      order.push({ ...group[0], h2h: null, block: block++ });
    } else {
      const score = new Map(group.map((g) => [g.id, group.reduce((s, o) => (o.id === g.id ? s : s + ahead(g.id, o.id)), 0)]));
      const sorted = [...group].sort((a, b) => score.get(b.id)! - score.get(a.id)! || a.name.localeCompare(b.name, "de"));
      let prev: number | null = null;
      for (const g of sorted) {
        const s = score.get(g.id)!;
        if (prev === null || s !== prev) block++;
        prev = s;
        order.push({ ...g, h2h: s, block });
      }
      block++;
      // Hinweis, wenn der Direktvergleich über die Finale-Grenze entschieden hat
      const spansBorder = i < size && j > size;
      if (spansBorder) {
        const inside = sorted.slice(0, size - i);
        const outside = sorted.slice(size - i);
        const resolved = score.get(inside[inside.length - 1].id)! > score.get(outside[0].id)!;
        if (resolved) {
          const detail =
            group.length === 2
              ? `(${score.get(sorted[0].id)}:${score.get(sorted[1].id)})`
              : `(${sorted.map((g) => `${g.name} ${score.get(g.id)}`).join(", ")})`;
          notes.push(
            `Gleichstand um Platz ${size} (gleiche Punkte und Siege): ${inside.map((g) => g.name).join(", ")} ` +
              `${inside.length === 1 ? "gewinnt" : "gewinnen"} den Direktvergleich ${detail}`
          );
        }
      }
    }
    i = j;
  }

  // Competition-Rang nach Punkten (wie bisher für Startpunkte)
  const withRank: SeedEntry[] = order.map((e, idx) => {
    let k = idx;
    while (k > 0 && order[k - 1].points === e.points) k--;
    return { id: e.id, name: e.name, points: e.points, wins: e.wins, h2h: e.h2h, pointsRank: k + 1 };
  });

  // Nicht entscheidbarer Gleichstand über die Grenze?
  let tie: SeedTie | null = null;
  let sure = order.slice(0, size).map((e) => e.id);
  if (order.length > size && order[size - 1].block === order[size].block) {
    const b = order[size - 1].block;
    const candidates = order.filter((e) => e.block === b).map((e) => e.id);
    const slots = order.slice(0, size).filter((e) => e.block === b).length;
    tie = { candidates, slots };
    sure = order.slice(0, size).filter((e) => e.block !== b).map((e) => e.id);
  }

  return { order: withRank, sure, tie, notes };
}
