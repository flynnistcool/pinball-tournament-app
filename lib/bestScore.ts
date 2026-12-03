// 🏆 Best-Score (reine Logik, Nutzer 2026-12-02)
//
// Ablauf: Jeder Flipper ist ein Match (eigene Runde, Rundenformat "rotation" → gleiche Punkte wie
// Round the Pinball, lib/points.ts bleibt unberührt). Im Match steht je Spieler sein BESTER Score.
// Alle einzelnen Spiele stehen im Protokoll (Tabelle best_score_games), die Warteschlange in best_score_queue.
// Regeln: 1 Versuch = 1 Spiel · steht jemand an, ist nach dem Spiel der Nächste dran ·
// Versuche je Flipper / gesamt optional begrenzt · nach der Endzeit kein neuer Versuch.

export const BEST_SCORE_FORMAT = "best_score";

export type BestScoreSettings = {
  /** Versuche je Flipper (null = unbegrenzt) */
  attemptsPerMachine: number | null;
  /** Versuche insgesamt (null = unbegrenzt) */
  attemptsTotal: number | null;
  /** Endzeit (ISO), null = keine */
  endAt: string | null;
};

function posIntOrNull(v: unknown, max: number): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.min(n, max);
}

/** Einstellungen aus einer Anfrage prüfen (ungültig → unbegrenzt) */
export function normalizeBestScoreSettings(raw: unknown): BestScoreSettings {
  const r = (raw ?? {}) as Record<string, unknown>;
  let endAt: string | null = null;
  if (typeof r.endAt === "string" && r.endAt.trim()) {
    const d = new Date(r.endAt);
    if (Number.isFinite(d.getTime())) endAt = d.toISOString();
  }
  return {
    attemptsPerMachine: posIntOrNull(r.attemptsPerMachine, 99),
    attemptsTotal: posIntOrNull(r.attemptsTotal, 999),
    endAt,
  };
}

/** Kurztext für Anzeigen, z. B. "4 je Flipper · 20 gesamt · bis 22:00" */
export function bestScoreSettingsText(s: BestScoreSettings, timeZone = "Europe/Berlin"): string {
  const parts: string[] = [];
  parts.push(s.attemptsPerMachine ? `${s.attemptsPerMachine} Versuche je Flipper` : "unbegrenzt je Flipper");
  if (s.attemptsTotal) parts.push(`${s.attemptsTotal} gesamt`);
  if (s.endAt) {
    const t = new Date(s.endAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone });
    parts.push(`bis ${t} Uhr`);
  }
  return parts.join(" · ");
}

/**
 * Plätze aus Scores (höher = besser, gleicher Score = gleicher Platz). Spieler ohne Score bekommen keinen Platz.
 * @returns playerId → Platz (1-basiert)
 */
export function placesFromScores(rows: readonly { player_id: string; score: number | null | undefined }[]): Map<string, number> {
  const scored = rows
    .filter((r) => r.score != null && Number.isFinite(Number(r.score)))
    .map((r) => ({ pid: String(r.player_id), s: Number(r.score) }))
    .sort((a, b) => b.s - a.s);
  const out = new Map<string, number>();
  let place = 0;
  let prev: number | null = null;
  scored.forEach((x, i) => {
    if (prev === null || x.s < prev) place = i + 1;
    prev = x.s;
    out.set(x.pid, place);
  });
  return out;
}

// ── Schritt 2: Spielregeln ─────────────────────────────────────────────────────────────

export type BsGame = {
  id: string;
  match_id: string;
  player_id: string;
  /** 'playing' | 'done' | 'aborted' */
  status: string;
  score: number | null;
  started_at: string;
  finished_at?: string | null;
};
export type BsQueueEntry = { id: string; match_id: string; player_id: string; created_at: string };
export type BsMachine = { id: string; locked: boolean };

export type BsState = {
  settings: BestScoreSettings;
  machines: BsMachine[];
  games: BsGame[];
  queue: BsQueueEntry[];
  finished?: boolean;
};

/** Versuche eines Spielers (laufend + fertig + abgebrochen), optional nur an einem Flipper */
export function attemptsUsed(games: readonly BsGame[], playerId: string, matchId?: string): number {
  return games.filter(
    (g) => String(g.player_id) === String(playerId) && (matchId == null || String(g.match_id) === String(matchId))
  ).length;
}

/** Laufendes Spiel an einem Flipper (oder null) */
export function playingAt(games: readonly BsGame[], matchId: string): BsGame | null {
  return games.find((g) => g.status === "playing" && String(g.match_id) === String(matchId)) ?? null;
}

/** Laufendes Spiel eines Spielers (oder null) */
export function playingOf(games: readonly BsGame[], playerId: string): BsGame | null {
  return games.find((g) => g.status === "playing" && String(g.player_id) === String(playerId)) ?? null;
}

/** Warteschlange eines Flippers in Reihenfolge */
export function queueOf(queue: readonly BsQueueEntry[], matchId: string): BsQueueEntry[] {
  return queue
    .filter((q) => String(q.match_id) === String(matchId))
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id)));
}

/** Restzeit als Text: "1 h 5 min", "9 min" – in der letzten Minute in Sekunden ("42 s") */
export function bestScoreRestText(ms: number): string {
  if (ms < 60000) return `${Math.max(0, Math.ceil(ms / 1000))} s`;
  const totalMin = Math.ceil(ms / 60000);
  if (totalMin >= 60) return `${Math.floor(totalMin / 60)} h ${totalMin % 60} min`;
  return `${totalMin} min`;
}

/** Endzeit erreicht? */
export function bestScoreEnded(settings: BestScoreSettings, now: number = Date.now()): boolean {
  return !!settings.endAt && new Date(settings.endAt).getTime() <= now;
}

/** Bleiben dem Spieler an diesem Flipper noch Versuche? (Grund, falls nicht) */
export function attemptsLeftReason(state: BsState, playerId: string, matchId: string): string | null {
  const { attemptsPerMachine, attemptsTotal } = state.settings;
  if (attemptsPerMachine != null && attemptsUsed(state.games, playerId, matchId) >= attemptsPerMachine) {
    return `alle ${attemptsPerMachine} Versuche an diesem Flipper verbraucht`;
  }
  if (attemptsTotal != null && attemptsUsed(state.games, playerId) >= attemptsTotal) {
    return `alle ${attemptsTotal} Versuche insgesamt verbraucht`;
  }
  return null;
}

/** Darf der Spieler JETZT an diesem Flipper ein Spiel starten? null = ja, sonst Grund */
export function canStartReason(state: BsState, playerId: string, matchId: string, now: number = Date.now()): string | null {
  if (state.finished) return "Turnier ist beendet";
  if (bestScoreEnded(state.settings, now)) return "Endzeit erreicht – kein neuer Versuch mehr";
  const m = state.machines.find((x) => String(x.id) === String(matchId));
  if (!m) return "Flipper gehört nicht zum Turnier";
  if (m.locked) return "Flipper ist gesperrt";
  const busy = playingAt(state.games, matchId);
  if (busy) return String(busy.player_id) === String(playerId) ? "spielt hier schon" : "Flipper ist gerade belegt";
  if (playingOf(state.games, playerId)) return "spielt gerade an einem anderen Flipper";
  const left = attemptsLeftReason(state, playerId, matchId);
  if (left) return left;
  // Warteschlange: wer vorne steht, ist dran
  const q = queueOf(state.queue, matchId);
  if (q.length && String(q[0].player_id) !== String(playerId)) return "jemand steht vorher an";
  return null;
}

/** Darf der Spieler sich an diesem Flipper anstellen? null = ja, sonst Grund */
export function canQueueReason(state: BsState, playerId: string, matchId: string, now: number = Date.now()): string | null {
  if (state.finished) return "Turnier ist beendet";
  if (bestScoreEnded(state.settings, now)) return "Endzeit erreicht – kein neuer Versuch mehr";
  const m = state.machines.find((x) => String(x.id) === String(matchId));
  if (!m) return "Flipper gehört nicht zum Turnier";
  if (m.locked) return "Flipper ist gesperrt";
  if (queueOf(state.queue, matchId).some((q) => String(q.player_id) === String(playerId))) return "steht hier schon an";
  const left = attemptsLeftReason(state, playerId, matchId);
  if (left) return left;
  return null;
}

/** Bester Score je Spieler an einem Flipper aus dem Protokoll (nur fertige Spiele) */
export function bestFromGames(games: readonly BsGame[], matchId: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const g of games) {
    if (String(g.match_id) !== String(matchId) || g.status !== "done" || g.score == null) continue;
    const s = Number(g.score);
    if (!Number.isFinite(s)) continue;
    const pid = String(g.player_id);
    if (!out.has(pid) || s > (out.get(pid) as number)) out.set(pid, s);
  }
  return out;
}
