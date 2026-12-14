// 📊 Gemeinsame Regeln für "Scores statt Elo" (Siegchance im Match + Chancen im Leaderboard) – reine Logik.
//
// Grundidee (Nutzer 2026-12-14): Die Elo ist nur ein Notbehelf, solange es keine passenden Scores gibt.
// Je mehr Scores (eigener Ø am Flipper aus früheren Turnieren + heutige Scores), desto weniger zählt die Elo:
//   0 Spiele → Elo 100 % · 2 → ~67 % · 5 → ~44 % · 10 → ~29 % · ab 16 → 20 % (Minimum, Zufall bleibt Zufall)

import { machineKey, personalKey } from "@/lib/recordWatch";

/** ab so vielen Spielen zählen die Scores so viel wie die Elo */
export const DATA_K = 4;
/** höchstens so viel zählen die Scores – die Elo behält immer mindestens 20 % */
export const DATA_MAX = 0.8;
/** Ausreißer: ein Score / Ø-Verhältnis zählt höchstens wie "3× besser" bzw. "⅓" */
export const SCORE_CAP = Math.log(3);

/** Anteil der Scores (0..0,8) bei n Spielen */
export function dataWeight(n: number): number {
  if (!(n > 0)) return 0;
  return Math.min(DATA_MAX, n / (n + DATA_K));
}

const clipLog = (x: number) => Math.max(-SCORE_CAP, Math.min(SCORE_CAP, x));

export type TodayForm = {
  /** Ø von log(eigener Score) − Ø log(Scores der anderen am selben Flipper), gedeckelt; 0 = genau Schnitt */
  form: number;
  /** so viele heutige Vergleiche */
  n: number;
  /** je Flipper (Match): Abstand zum Schnitt der anderen (log, gedeckelt) */
  items: { matchId: string; v: number }[];
};

/**
 * Heutige Form je Spieler (players.id) aus allen eingetragenen Scores des Turniers:
 * An jedem Flipper mit mindestens 2 Scores wird verglichen, wie weit jemand über/unter den anderen lag.
 */
export function todayFormByPlayer(
  matchPlayers: readonly { match_id: unknown; player_id: unknown; score?: unknown; absent?: unknown }[]
): Record<string, TodayForm> {
  const byMatch = new Map<string, { id: string; l: number }[]>();
  for (const mp of matchPlayers ?? []) {
    if (mp?.absent === true) continue;
    const s = mp?.score == null || mp.score === "" ? NaN : Number(mp.score);
    if (!Number.isFinite(s) || s <= 0) continue;
    const k = String(mp.match_id);
    const arr = byMatch.get(k) ?? [];
    arr.push({ id: String(mp.player_id), l: Math.log(s) });
    byMatch.set(k, arr);
  }
  const acc: Record<string, { sum: number; n: number; items: { matchId: string; v: number }[] }> = {};
  for (const [matchId, list] of byMatch) {
    if (list.length < 2) continue;
    const total = list.reduce((s, x) => s + x.l, 0);
    for (const x of list) {
      const others = (total - x.l) / (list.length - 1);
      const a = acc[x.id] ?? (acc[x.id] = { sum: 0, n: 0, items: [] });
      const v = clipLog(x.l - others);
      a.sum += v;
      a.n += 1;
      a.items.push({ matchId, v });
    }
  }
  const out: Record<string, TodayForm> = {};
  for (const [id, a] of Object.entries(acc)) out[id] = { form: a.sum / a.n, n: a.n, items: a.items };
  return out;
}

/**
 * 📊 Zusatzfelder für die Siegchance (lib/favorite.ts FavoriteCandidate): Ø hier + Form heute.
 * undefined = Ø-Daten noch nicht geladen → alte Rechnung (damit nichts mit halben Daten eingefroren wird).
 */
export function favScoreFields(p: {
  /** Antwort von /api/public/machine-records?cutoff=start (useBalanceRefs) */
  refs: { enabled: boolean; personalAvg: Record<string, { avg: number; n: number }> } | null;
  /** Ø-Daten geladen ODER Laden fehlgeschlagen (dann ohne Ø weiter) */
  ready: boolean;
  profileId: string | null | undefined;
  machineName: string | null | undefined;
  today?: TodayForm | null;
  /** Flippername je Match (für die Liste "welche Flipper heute") */
  machineNameOf?: (matchId: string) => string | null | undefined;
}): { avg: number | null; avgCount: number; form: number | null; formCount: number; formDetail: string | null } | undefined {
  if (!p.ready || !p.machineName) return undefined;
  const a = p.refs?.enabled && p.profileId ? p.refs.personalAvg[personalKey(p.profileId, machineKey(p.machineName))] : null;
  const f = p.today;
  return {
    ...(a && a.n > 0 && a.avg > 0 ? { avg: a.avg, avgCount: a.n } : { avg: null, avgCount: 0 }),
    ...(f && f.n > 0
      ? {
          form: f.form,
          formCount: f.n,
          formDetail: f.items
            .map((it) => {
              const v = Math.round((Math.exp(it.v) - 1) * 100);
              return `${p.machineNameOf?.(it.matchId) ?? "?"} ${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v)} %`;
            })
            .join(", "),
        }
      : { form: null, formCount: 0, formDetail: null }),
  };
}
