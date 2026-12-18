// ⭐ Erfahrungspunkte (XP) – Regeln, reine Rechnung (keine Datenbank). Festgelegt mit dem Nutzer am 2026-12-18.
//
// XP aus den TURNIERDATEN (nur beendete Turniere):
//   🎯 je Match / Flipper-Runde / Finale-Spiel: Teilnehmerzahl − Platz + 1 (8 Spieler: 1. = 8 … 8. = 1; 1-gegen-1: 2/1;
//      DYP: Teams zählen, beide Team-Spieler bekommen die XP des Team-Platzes)
//      🤖 Bots/🚫 Platzhalter bekommen nichts, behalten aber ihren Platz; nur 1 Mensch im Match → niemand bekommt XP
//   🚀 Aufholjagd (schlechtester Zwischenplatz ab RtP-Durchgang 3 / sonst Runde 2 → Endplatz, wie im Rückblick): mind. ▲2 (z. B. 5 → 3), auch
//      der Turniersieger; nur wer am meisten Plätze gutmacht (Gleichstand: alle) +30
//   (am 2026-12-18 gestrichen: 🔥 Seriengewinner – der Beste bekäme nur eine Zusatz-Belohnung; 🏆 Turnier-Platz 1–3 und
//    🎖️ Turnierpunkte – jedes Match bringt schon XP nach Platz)
//   📈 Elo-Gewinner des Turniers (größtes Plus > 0; Gleichstand: alle) +20 (2026-12-18 von 30 gesenkt)
//   📈 Elo-Meilenstein: erstmals am Turnierende über 1600 / 1700 / … → je Marke +50
//   🔮 richtiger Tipp +5, Außenseiter-Treffer (Chance beim Tippen unter dem Durchschnitt, wie in der Tipp-Rangliste) +20
// XP aus den Meldungs-Regeln, mit den TURNIERDATEN nachgerechnet (gleiche Rechnung wie der Ticker: lib/feedReplay feedCandidates,
// Stand von damals) – auch für alte Turniere; die Ticker-Meldung selbst bringt dafür KEINE XP (sonst doppelt):
//   🥋 Flawless Victory +100 (2026-12-18 von 200 gesenkt) · 💣 Kantersieg +20 · 📸 Fotofinish +10 · 🌟 Premieren-Sieg +20
//   🎉 Matchsieg-Meilenstein 10./25./50./100./250./500. → +10/+20/+40/+75/+150/+250
// XP aus dem TICKER-VERLAUF (tournament_feed, erst seit 16.11.2026) – lassen sich nicht nachrechnen:
//   🏆 Allzeit- +100 · 🥇 30-Tage- +50 (am 2026-12-18 halbiert) · 💪 persönlicher Highscore +50 (jede Meldung, auch wenn am Abend überboten)
//   🧊 Favoritensturz +30 (Siegchance vor dem Match nur auf dem Admin-Gerät) · 😈 Erzfeind besiegt +20 · 🔮 Orakel des Abends +20
//   👋 Willkommen zurück: mind. 60 Tage UND mind. 6 verpasste echte Turniere an dieser Location → +20 (fest)
//      ⚠️ aus den TURNIERDATEN gerechnet – die Ticker-Meldung „Willkommen zurück“ ist nur Anzeige und bringt NIE extra XP
// Single Play / Arcade / Abenteuer: +2 je Spiel, höchstens 20 XP pro Tag.

export type XpKind =
  | "match"
  | "climb"
  | "eloWinner"
  | "eloMilestone"
  | "tip"
  | "record"
  | "month"
  | "personal"
  | "flawless"
  | "upset"
  | "blowout"
  | "photo"
  | "nemesis"
  | "premiereWin"
  | "winsMilestone"
  | "oracle"
  | "welcomeBack"
  | "solo";

export const XP_KIND_INFO: Record<XpKind, { icon: string; label: string }> = {
  match: { icon: "🎯", label: "Platz je Match/Flipper" },
  climb: { icon: "🚀", label: "Aufholjagd" },
  eloWinner: { icon: "📈", label: "Elo-Gewinner" },
  eloMilestone: { icon: "📈", label: "Elo-Meilenstein" },
  tip: { icon: "🔮", label: "Richtige Tipps" },
  record: { icon: "🏆", label: "Allzeit-Highscore" },
  month: { icon: "🥇", label: "30-Tage-Highscore" },
  personal: { icon: "💪", label: "Persönlicher Highscore" },
  flawless: { icon: "🥋", label: "Flawless Victory" },
  upset: { icon: "🧊", label: "Favoritensturz" },
  blowout: { icon: "💣", label: "Kantersieg" },
  photo: { icon: "📸", label: "Fotofinish" },
  nemesis: { icon: "😈", label: "Erzfeind besiegt" },
  premiereWin: { icon: "🌟", label: "Premieren-Sieg" },
  winsMilestone: { icon: "🎉", label: "Matchsieg-Meilenstein" },
  oracle: { icon: "🔮", label: "Orakel des Abends" },
  welcomeBack: { icon: "👋", label: "Willkommen zurück" },
  solo: { icon: "🕹️", label: "Single Play / Arcade / Abenteuer" },
};

export const XP_CLIMB = 30;
export const XP_CLIMB_MIN = 2;
export const XP_ELO_WINNER = 20;
export const XP_ELO_MILESTONE = 50;
export const XP_ELO_MILESTONE_FROM = 1600;
export const XP_TIP = 5;
/** 🔮 Außenseiter-Treffer: Chance beim Tippen unter dem Durchschnitt (lib/tips underdogHits) */
export const XP_TIP_UNDERDOG = 20;
export const XP_SOLO_GAME = 2;
export const XP_SOLO_DAY_MAX = 20;
export const XP_WELCOME_BACK = 20;
export const XP_WELCOME_MIN_DAYS = 60;
export const XP_WELCOME_MIN_MISSED = 6;

/** Meldungsart im TICKER-VERLAUF → XP-Art + Wert (nur was sich nicht nachrechnen lässt) */
export const XP_FEED: Record<string, { kind: XpKind; xp: number }> = {
  record: { kind: "record", xp: 100 },
  month: { kind: "month", xp: 50 },
  personal: { kind: "personal", xp: 50 },
  upset: { kind: "upset", xp: 30 },
  nemesisBeaten: { kind: "nemesis", xp: 20 },
  // 🔮 Orakel NICHT hier: kommt aus der Tipp-Rangliste (xpOracleWinners) – die Meldung erscheint evtl. erst
  // nach dem Turnierende und hängt am Ticker-Schalter.
};

/** 🔮 Orakel des Abends: wer am Ende die meisten Tipp-Punkte hat (> 0; Gleichstand: alle) – wie lib/tipsFeed tipsOracleItem */
export const XP_ORACLE = 20;
export function xpOracleWinners<T extends { points: number }>(rows: readonly T[], done: boolean): T[] {
  if (!done) return [];
  const best = rows.reduce((mx, r) => Math.max(mx, Number(r.points) || 0), 0);
  return best > 0 ? rows.filter((r) => Number(r.points) === best) : [];
}

/** Meldungsart, die mit den TURNIERDATEN nachgerechnet wird (feedCandidates) → XP-Art + Wert (wins: je Meilenstein) */
export const XP_REPLAY: Record<string, { kind: XpKind; xp: number }> = {
  flawless: { kind: "flawless", xp: 100 },
  blowout: { kind: "blowout", xp: 20 },
  photo: { kind: "photo", xp: 10 },
  premiereWin: { kind: "premiereWin", xp: 20 },
  wins: { kind: "winsMilestone", xp: 0 },
};

/**
 * XP einer Ticker-Meldung (nur Arten aus XP_FEED): wer bekommt sie?
 * 😈 Erzfeind → data.winner · sonst der erste Spieler der Meldung. (🔮 Orakel: xpOracleWinners)
 * Rückgabe: Spieler-IDs (players.id) mit Art + XP.
 */
export function feedRowXp(row: { kind: string; player_ids?: readonly string[] | null; data?: Record<string, unknown> | null }): {
  playerId: string;
  kind: XpKind;
  xp: number;
}[] {
  const rule = XP_FEED[row.kind];
  if (!rule || !rule.xp) return [];
  const ids = (Array.isArray(row.player_ids) ? row.player_ids : []).map(String);
  const d = (row.data ?? {}) as Record<string, unknown>;
  let receivers: string[];
  if (row.kind === "nemesisBeaten") receivers = [String(d.winner ?? ids[0] ?? "")];
  else receivers = ids.slice(0, 1);
  return receivers.filter(Boolean).map((playerId) => ({ playerId, kind: rule.kind, xp: rule.xp }));
}

const WINS_MILESTONE_XP: Record<number, number> = { 10: 10, 25: 20, 50: 40, 100: 75, 250: 150, 500: 250 };
/** 🎉 n. Matchsieg → XP (nur 10./25./50./100./250./500.) */
export function winsMilestoneXp(n: number): number {
  return WINS_MILESTONE_XP[n] ?? 0;
}

export type XpEvent = {
  profileId: string;
  kind: XpKind;
  xp: number;
  /** Turnier (null = Single Play) */
  tournamentId: string | null;
  /** Zeitpunkt (ISO) – für Reihenfolge / Tagesgrenze */
  at: string | null;
  /** kurzer Hinweis, z. B. „Platz 2 von 4“ */
  note?: string;
  /** 👋 Willkommen zurück: Tage seit dem letzten Mal + dort verpasste Turniere */
  meta?: { days: number; missed: number };
};

// ── 🎯 Platz je Match ────────────────────────────────────────────────────────

export type XpMatchEntry = {
  playerId: string;
  /** null = Bot/Platzhalter/ohne Profil (bekommt nichts, zählt aber mit) */
  profileId: string | null;
  position: number | null;
  score: number | null;
  team?: number | null;
  absent?: boolean | null;
};

/**
 * XP eines fertigen Matches je Mensch. Platz = position (fehlt sie bei allen → nach Score).
 * Teilnehmerzahl = Teams (DYP) bzw. Spieler, die gespielt haben. Nur 1 Mensch dabei → leer.
 */
export function matchPlaceXp(entries: readonly XpMatchEntry[]): { profileId: string; playerId: string; xp: number; place: number; of: number }[] {
  const played = entries.filter((e) => !e.absent && (e.position != null || e.score != null));
  if (played.length < 2) return [];
  const humans = played.filter((e) => !!e.profileId);
  if (humans.length < 2) return [];

  let placeOf: (e: XpMatchEntry) => number | null;
  if (played.every((e) => e.position == null)) {
    // nach Score (Wettbewerbs-Platz: 1, 2, 2, 4)
    const scores = played.map((e) => e.score).filter((s): s is number => s != null);
    placeOf = (e) => (e.score == null ? null : 1 + scores.filter((s) => s > (e.score as number)).length);
  } else {
    placeOf = (e) => (e.position == null ? null : Number(e.position));
  }
  const teams = new Set(played.map((e) => (e.team == null ? null : Number(e.team))).filter((x): x is number => x != null));
  const of = teams.size >= 2 ? teams.size : played.length;

  const out: { profileId: string; playerId: string; xp: number; place: number; of: number }[] = [];
  for (const e of humans) {
    const place = placeOf(e);
    if (place == null || !Number.isFinite(place) || place < 1) continue;
    const xp = Math.max(0, of - place + 1);
    if (xp > 0) out.push({ profileId: String(e.profileId), playerId: e.playerId, xp, place, of });
  }
  return out;
}

// ── 📈 Elo-Meilensteine ─────────────────────────────────────────────────────

/** Elo-Stände eines Spielers in zeitlicher Reihenfolge (je beendetem Turnier) */
export type XpEloStep = { tournamentId: string; at: string | null; before: number; end: number };

/** erstmals am Turnierende über einer Hunderter-Marke (ab 1600) → +50 je Marke; Startwert = erste Elo vor dem ersten Turnier */
export function eloMilestoneEvents(profileId: string, steps: readonly XpEloStep[]): XpEvent[] {
  const out: XpEvent[] = [];
  if (!steps.length) return out;
  let reached = Math.floor(steps[0].before / 100) * 100; // was man schon hatte, zählt nicht
  for (const s of steps) {
    const mark = Math.floor(s.end / 100) * 100;
    if (mark <= reached) continue;
    for (let m = Math.max(reached + 100, XP_ELO_MILESTONE_FROM); m <= mark; m += 100) {
      out.push({ profileId, kind: "eloMilestone", xp: XP_ELO_MILESTONE, tournamentId: s.tournamentId, at: s.at, note: `erstmals über ${m}` });
    }
    reached = mark;
  }
  return out;
}

// ── 👋 Willkommen zurück ─────────────────────────────────────────────────────

/** ein beendetes echtes Turnier (mind. 2 Menschen, kein Training/Abenteuer/Arcade) an EINER Location */
export type XpLocationTournament = { id: string; at: string | null; profiles: readonly string[] };

/**
 * Turniere einer Location (beliebige Reihenfolge): wer nach mind. 60 Tagen UND mind. 6 Turnieren dort ohne ihn
 * wieder mitspielt, bekommt +20 (beim Turnier der Rückkehr). Das erste Turnier überhaupt zählt nicht.
 */
export function welcomeBackEvents(list: readonly XpLocationTournament[]): XpEvent[] {
  const sorted = list.slice().sort((a, b) => String(a.at ?? "").localeCompare(String(b.at ?? "")));
  const last = new Map<string, number>(); // Profil → Index der letzten Teilnahme
  const out: XpEvent[] = [];
  sorted.forEach((t, i) => {
    for (const prof of Array.from(new Set(t.profiles))) {
      const prev = last.get(prof);
      if (prev != null) {
        const missed = i - prev - 1;
        const a = new Date(String(sorted[prev].at ?? "")).getTime();
        const b = new Date(String(t.at ?? "")).getTime();
        const days = Number.isFinite(a) && Number.isFinite(b) ? Math.floor((b - a) / 86_400_000) : 0;
        if (missed >= XP_WELCOME_MIN_MISSED && days >= XP_WELCOME_MIN_DAYS) {
          out.push({ profileId: prof, kind: "welcomeBack", xp: XP_WELCOME_BACK, tournamentId: t.id, at: t.at, note: `nach ${days} Tagen, ${missed} Turniere verpasst`, meta: { days, missed } });
        }
      }
      last.set(prof, i);
    }
  });
  return out;
}

// ── 🕹️ Single Play / Arcade / Abenteuer: +2 je Spiel, max 20 pro Tag ──────────

export type XpSoloGame = { profileId: string; at: string | null; tournamentId: string | null };

const dayKey = (at: string | null) => {
  if (!at) return "?";
  const d = new Date(at);
  if (!Number.isFinite(d.getTime())) return "?";
  return d.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
};

export function soloEvents(games: readonly XpSoloGame[]): XpEvent[] {
  const perDay = new Map<string, number>();
  const out: XpEvent[] = [];
  const sorted = games.slice().sort((a, b) => String(a.at ?? "").localeCompare(String(b.at ?? "")));
  for (const g of sorted) {
    const k = `${g.profileId}|${dayKey(g.at)}`;
    const have = perDay.get(k) ?? 0;
    if (have >= XP_SOLO_DAY_MAX) continue;
    const xp = Math.min(XP_SOLO_GAME, XP_SOLO_DAY_MAX - have);
    perDay.set(k, have + xp);
    out.push({ profileId: g.profileId, kind: "solo", xp, tournamentId: g.tournamentId, at: g.at });
  }
  return out;
}

// ── Summen ──────────────────────────────────────────────────────────────────

export type XpTotal = { profileId: string; total: number; byKind: Partial<Record<XpKind, number>>; count: Partial<Record<XpKind, number>> };

export function sumXp(events: readonly XpEvent[]): XpTotal[] {
  const by = new Map<string, XpTotal>();
  for (const e of events) {
    if (!e.xp) continue;
    const t = by.get(e.profileId) ?? { profileId: e.profileId, total: 0, byKind: {}, count: {} };
    t.total += e.xp;
    t.byKind[e.kind] = (t.byKind[e.kind] ?? 0) + e.xp;
    t.count[e.kind] = (t.count[e.kind] ?? 0) + 1;
    by.set(e.profileId, t);
  }
  return Array.from(by.values()).sort((a, b) => b.total - a.total);
}

/**
 * 🚀 Aufholjagd: aus den Plätze-Gewinnen aller Spieler (lib/tournamentRecap climbGains) die mit dem größten Gewinn,
 * mind. XP_CLIMB_MIN Plätze (der Turniersieger zählt mit). Gleichstand: alle.
 */
export function climbXpWinners<T extends { id: string; gain: number }>(list: readonly T[]): T[] {
  const cand = list.filter((c) => c.gain >= XP_CLIMB_MIN);
  const best = cand.reduce((mx, c) => Math.max(mx, c.gain), 0);
  return best > 0 ? cand.filter((c) => c.gain === best) : [];
}

/** 🔮 Tipp-XP eines Abends: Außenseiter-Treffer +20, alle anderen Treffer +5 (Außenseiter sind in `hits` enthalten) */
export function tipXp(hits: number, underdogHits: number): number {
  const u = Math.max(0, Math.min(underdogHits, hits));
  return (hits - u) * XP_TIP + u * XP_TIP_UNDERDOG;
}
