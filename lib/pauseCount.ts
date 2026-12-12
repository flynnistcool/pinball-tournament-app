// ⏭️ Round the Pinball: verpasste Durchgänge im Leaderboard (Nutzer 2026-12-12)
// Gezählt wird: in wie vielen ABGESCHLOSSENEN Durchgängen ein Spieler einen Platz hatte, aber keinen Score
// oder als "nicht angetreten" markiert war (pausiert / kommt später / Nachzügler). Laufende und künftige Durchgänge zählen nicht.
// Durchgang je Platz wie in der Durchgang-Anzeige (rotationWaveMap / rotationProgress, inkl. nachgelegter Blöcke).

import {
  rotationLevelState,
  rotationProgress,
  rotationSlotIndex,
  rotationWaveMap,
  type RotationBlocks,
  type TurnPlayer,
} from "@/lib/rotationTurn";

function hasScore(v: unknown): boolean {
  return v != null && v !== "" && Number.isFinite(Number(v));
}

/** Spieler-ID → Anzahl abgeschlossener Durchgänge ohne Score (nur Spieler mit > 0) */
export function computePauseCounts(
  matchIds: readonly string[],
  players: readonly TurnPlayer[],
  blocks?: RotationBlocks
): Record<string, number> {
  const ids = matchIds.map(String);
  if (!ids.length) return {};
  const idSet = new Set(ids);
  const rows = players.filter((x) => idSet.has(String(x.match_id)));
  if (!rows.some((x) => !hasScore(x.score))) return {};

  const progress = rotationProgress(ids, rows, undefined, blocks);
  const waveOf = rotationWaveMap(ids, rows, undefined, blocks);
  // abgeschlossen: alles fertig → alle Durchgänge; sonst alle vor dem laufenden
  const isFinished = (w: number) => (progress.done ? w <= progress.total : w < progress.current);

  const withScore = new Map<string, Set<number>>();
  const without = new Map<string, Set<number>>();
  for (const x of rows) {
    const pid = String(x.player_id);
    const w = waveOf.get(String(x.match_id) + "|" + pid);
    if (w == null || !isFinished(w)) continue;
    const target = hasScore(x.score) ? withScore : without;
    let set = target.get(pid);
    if (!set) target.set(pid, (set = new Set()));
    set.add(w);
  }

  const out: Record<string, number> = {};
  without.forEach((waves, pid) => {
    const scored = withScore.get(pid);
    // Durchgang zählt nur, wenn der Spieler darin gar keinen Score hat
    const n = Array.from(waves).filter((w) => !scored?.has(w)).length;
    if (n > 0) out[pid] = n;
  });

  // ⏸️ pausiert / kommt später / Nachzügler: diese Plätze sind "nicht angetreten" (absent) und haben in der
  // Durchgang-Zählung keinen Durchgang (die anderen warten nicht). Jeder solche Platz = 1 verpasster Durchgang,
  // aber erst, wenn die anderen ihn gespielt haben: Stufe vorbei → zählt; laufende Stufe → höchstens so viele,
  // wie in dieser Stufe schon Durchgänge fertig sind; künftige → noch nicht.
  for (const blockIds of splitIds(ids, blocks)) {
    const set = new Set(blockIds);
    const blockRows = rows.filter((x) => set.has(String(x.match_id)));
    if (!blockRows.some((x) => x.absent === true && !hasScore(x.score))) continue;
    const { level, wave } = rotationLevelState(blockIds, blockRows);
    const slot = rotationSlotIndex(blockIds, blockRows);
    const atLevel = new Map<string, number>();
    for (const x of blockRows) {
      if (x.absent !== true || hasScore(x.score)) continue;
      const pid = String(x.player_id);
      const i = slot.get(String(x.match_id) + "|" + pid) ?? -1;
      if (i < 0) continue;
      if (level === -1 || i < level) out[pid] = (out[pid] ?? 0) + 1;
      else if (i === level) atLevel.set(pid, (atLevel.get(pid) ?? 0) + 1);
    }
    atLevel.forEach((n, pid) => {
      const add = Math.min(n, wave);
      if (add > 0) out[pid] = (out[pid] ?? 0) + add;
    });
  }
  return out;
}

/** Match-IDs je Block (wie in rotationTurn: Blöcke nach Kennung sortiert, ohne Angabe = erster Block) */
function splitIds(ids: readonly string[], blocks?: RotationBlocks): string[][] {
  if (!blocks) return [ids.slice()];
  const keys = Array.from(new Set(ids.map((id) => blocks[id] ?? ""))).sort();
  if (keys.length < 2) return [ids.slice()];
  return keys.map((k) => ids.filter((id) => (blocks[id] ?? "") === k));
}

/** Tooltip, z. B. "3 Durchgänge verpasst (kein Score)" */
export function pauseTitle(n: number): string {
  return `${n} ${n === 1 ? "Durchgang" : "Durchgänge"} verpasst (kein Score)`;
}
