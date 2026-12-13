// 📍 "Wo stehe ich?" am Handy – reine Logik (Daten aus /api/public/tournament, speichert nichts).
// Stand am ENDE des letzten komplett fertigen Durchgangs (Round the Pinball) bzw. der letzten fertigen Runde
// (Matchplay & Co.) – springt also nicht bei jedem eingetragenen Score. Erst ab Durchgang/Runde 2 (= wenn
// Durchgang/Runde 1 komplett fertig ist). Gleiche Punkte-Rechnung wie die ▲▼-Pfeile (lib/rankChange.ts).

import { matchPoints } from "@/lib/points";
import { liveLeaderboard, type MmData } from "@/lib/myMatch";
import { pointsHistory } from "@/lib/rankChange";
import { rotationBlocksFrom, rotationProgress, rotationWaveMap } from "@/lib/rotationTurn";

/** Round the Pinball: ab so vielen komplett fertigen Durchgängen erscheint die Info (Matchplay & Co.: ab 1 fertigen Runde) */
export const ROTATION_MIN_DONE = 3;

export type StandingInfo = {
  rotation: boolean;
  /** so viele Durchgänge/Runden sind komplett fertig (≥ 1) */
  done: number;
  /** Durchgänge gesamt (nur Round the Pinball) */
  total: number | null;
  place: number;
  points: number;
  /** nächster Platz vor mir (alle mit genau diesen Punkten) */
  ahead: { names: string[]; gap: number } | null;
  /** nächster Platz hinter mir */
  behind: { names: string[]; gap: number } | null;
  /** gleich viele Punkte wie ich */
  tied: string[];
  /** Round the Pinball: meine noch offenen Flipper + höchstens noch mögliche Punkte */
  remaining: number | null;
  maxPossible: number | null;
};

export function standingInfo(data: MmData, meId: string): StandingInfo | null {
  if (String(data.tournament?.status ?? "") === "finished") return null;
  const rotation = String(data.tournament?.format ?? "").toLowerCase() === "rotation";
  const rounds = data.rounds ?? [];
  const matches = data.matches ?? [];
  const mps = data.match_players ?? [];
  if (!matches.length || !mps.length) return null;

  // Wie viele Durchgänge / Runden sind komplett fertig?
  let done = 0;
  let total: number | null = null;
  let waveOf: Map<string, number> | null = null;
  if (rotation) {
    const ids = matches.map((m) => String(m.id));
    const blocks = rotationBlocksFrom(rounds, matches);
    const prog = rotationProgress(ids, mps, undefined, blocks);
    total = prog.total;
    done = prog.done ? prog.total : Math.max(0, prog.current - 1);
    waveOf = rotationWaveMap(ids, mps, undefined, blocks);
  } else {
    const sorted = rounds.slice().sort((a, b) => Number(a.number ?? 0) - Number(b.number ?? 0));
    for (const r of sorted) {
      const ms = matches.filter((m) => String(m.round_id) === String(r.id));
      const ok =
        ms.length > 0 &&
        ms.every((m) => {
          const list = mps.filter((mp) => String(mp.match_id) === String(m.id));
          return list.length > 0 && list.every((x) => x.position != null);
        });
      if (!ok) break;
      done++;
    }
  }
  // Round the Pinball: anfangs stehen fast alle gleich (jeder hat erst an wenigen Flippern gespielt)
  // → erst zeigen, wenn ROTATION_MIN_DONE Durchgänge komplett fertig sind (Nutzer 2026-12-13)
  if (done < (rotation ? ROTATION_MIN_DONE : 1)) return null;

  const hist = pointsHistory({ rotation, rounds, matches, match_players: mps });
  const pts = hist[done - 1];
  if (!pts) return null;

  // Plätze unter allen, die im Leaderboard einen Platz haben (ohne Platzhalter)
  const rows = liveLeaderboard(data).rows.filter((r) => !r.placeholder);
  const me = rows.find((r) => r.id === String(meId));
  if (!me) return null;
  const val = (id: string) => Number(pts[id] ?? 0);
  const my = val(me.id);
  const place = 1 + rows.filter((r) => val(r.id) > my).length;
  const higher = rows.filter((r) => val(r.id) > my).map((r) => val(r.id));
  const lower = rows.filter((r) => val(r.id) < my).map((r) => val(r.id));
  const aheadVal = higher.length ? Math.min(...higher) : null;
  const behindVal = lower.length ? Math.max(...lower) : null;
  const namesWith = (v: number) => rows.filter((r) => r.id !== me.id && val(r.id) === v).map((r) => r.name);

  // Round the Pinball: was ist für mich noch drin?
  let remaining: number | null = null;
  let maxPossible: number | null = null;
  if (rotation && waveOf) {
    const sizeOf = new Map<string, number>();
    for (const mp of mps) sizeOf.set(String(mp.match_id), (sizeOf.get(String(mp.match_id)) ?? 0) + 1);
    remaining = 0;
    maxPossible = 0;
    for (const mp of mps) {
      if (String(mp.player_id) !== me.id || mp.absent) continue;
      const w = waveOf.get(String(mp.match_id) + "|" + String(mp.player_id));
      if (w == null || w <= done) continue; // gehört zu einem schon fertigen Durchgang
      remaining++;
      maxPossible += matchPoints(1, sizeOf.get(String(mp.match_id)) ?? 0, "rotation");
    }
  }

  return {
    rotation,
    done,
    total,
    place,
    points: my,
    ahead: aheadVal != null ? { names: namesWith(aheadVal), gap: aheadVal - my } : null,
    behind: behindVal != null ? { names: namesWith(behindVal), gap: my - behindVal } : null,
    tied: namesWith(my),
    remaining,
    maxPossible,
  };
}

/** "Flo" / "Flo & Andre" / "Flo, Andre & 2 weitere" */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names[0]}, ${names[1]} & ${names.length - 2} weitere`;
}
