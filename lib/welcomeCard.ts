// 📱 Begrüßungskarte beim Turnierstart (Nutzer 2026-12-18) – reine Rechnung, keine DB.
// Bausteine (nur, wenn zutreffend): Begrüßung bzw. 👋 Willkommen zurück · 🔥 Teilnahme-Serie · 🏁 letztes Turnier
// (Platz + Höhepunkt) · 📋 Leaderboard vom letzten Mal (nur heute Anwesende) + Spruch · 🌟 neue Flipper ·
// ❤️ Lieblingsflipper · 😈 Erzfeind da (am Handy aus den Duell-Daten) · ⭐ XP bis zur nächsten Stufe · 🔮 Tipps.
// „Letztes Turnier“ = das letzte an DIESER Location, bei dem man dabei war.

export type WelcomeCard = {
  name: string;
  /** 👋 Rückkehrer (gleiche Regel wie die XP: mind. 60 Tage UND 6 Turniere verpasst) */
  returner: { days: number; missed: number; xp: number } | null;
  /** noch nie ein Turnier an dieser Location gespielt */
  firstHere: boolean;
  /** Turniere in Folge an dieser Location INKL. heute (ab 2 anzeigen) */
  streak: number;
  last: {
    name: string;
    code: string | null;
    at: string | null;
    place: number | null;
    of: number;
    highlight: string | null;
  } | null;
  /** Endstand des letzten Turniers – nur mit heute Anwesenden */
  lastBoard: { rows: { name: string; place: number; me: boolean }[]; line: string } | null;
  /** Flipper von heute, an denen man hier noch nie gespielt hat */
  newMachines: string[];
  /** bester Flipper von heute (mind. WELCOME_FAV_MIN_PLAYS Spiele) */
  favorite: { name: string; avgPlace: number; plays: number } | null;
  /** XP gesamt (Rang rechnet die Anzeige mit dem globalen Thema) */
  xp: number | null;
  theme: string | null;
  /** 🔮 letztes Turnier mit eigenen Tipps (null = nie getippt) */
  tips: { hits: number; decided: number; name: string } | null;
  /** ⭐ nach dem Stern-Namen fragen (Location hat Stern-Flipper, Spieler hat noch keinen Stern-Namen) */
  sternAsk?: boolean;
  /** 🎉 Jubiläum: heute das n. Turnier (nur bei runden Zahlen, gezählt über alle Locations) */
  jubilee?: number | null;
  /** 🏆 Rekord-Jagd an einem Flipper von heute */
  recordHunt?: RecordHunt | null;
  /** 📈 Platz nach Elo unter den heutigen Menschen (ab 2, Nutzer 2026-12-18) */
  eloField?: { rank: number; of: number; elo?: number } | null;
  /** 📲 Spielerprofil noch mit keinem App-Login verknüpft → Einladung zum Registrieren */
  appInvite?: boolean;
};

export type RecordHunt =
  | { kind: "holder"; machines: string[] }
  | { kind: "close"; machine: string; gap: number; pct: number; mine: number };

/** 🎉 runde Turnier-Zahlen: 10, 25, 50, 75, 100, danach jede 50 */
export function isJubilee(n: number): boolean {
  if (!Number.isFinite(n) || n < 10) return false;
  if ([10, 25, 50, 75].includes(n)) return true;
  return n >= 100 && n % 50 === 0;
}

/** Ab diesem Anteil am Allzeit-Highscore gilt „knapp dran“ */
export const RECORD_HUNT_MIN_PCT = 0.6;

/**
 * 🏆 Rekord-Jagd: hält man auf Flippern von heute den Allzeit-Highscore → „verteidige ihn“ (bis 2 Namen);
 * sonst der Flipper, an dem der eigene Bestwert am nächsten am Rekord ist (mind. 60 %).
 * machines: Flipper von heute (Name wie heute geschrieben + machineKey), records: machineKey → Rekord,
 * best: machineKey → eigener Bestwert.
 */
export function recordHunt(
  machines: readonly { name: string; key: string }[],
  records: Readonly<Record<string, { score: number } | undefined>>,
  best: Readonly<Record<string, number | undefined>>
): RecordHunt | null {
  const held: string[] = [];
  let close: { machine: string; gap: number; pct: number; mine: number } | null = null;
  const seen = new Set<string>();
  for (const m of machines) {
    if (!m.key || seen.has(m.key)) continue;
    seen.add(m.key);
    const rec = Number(records[m.key]?.score ?? 0);
    const mine = Number(best[m.key] ?? 0);
    if (!(rec > 0) || !(mine > 0)) continue;
    if (mine >= rec) {
      held.push(m.name);
      continue;
    }
    const pct = mine / rec;
    if (pct >= RECORD_HUNT_MIN_PCT && (!close || pct > close.pct)) close = { machine: m.name, gap: rec - mine, pct, mine };
  }
  if (held.length) return { kind: "holder", machines: held.slice(0, 2) };
  return close ? { kind: "close", ...close } : null;
}

/** 📈 Knapp vor der nächsten Hunderter-Marke? (Nutzer 2026-12-18: „kurz vor der 1600“) – höchstens ELO_MARK_GAP entfernt */
export const ELO_MARK_GAP = 20;
export function eloNextMark(elo: number | null | undefined, maxGap = ELO_MARK_GAP): { mark: number; gap: number } | null {
  if (elo == null || !Number.isFinite(elo)) return null;
  const e = Math.round(elo);
  const mark = Math.floor(e / 100) * 100 + 100;
  const gap = mark - e;
  return gap >= 1 && gap <= maxGap ? { mark, gap } : null;
}

/** 📈 Platz nach Elo unter den heutigen Menschen (Gleichstand = gleicher Platz); null unter 2 Spielern mit Elo */
export function eloFieldRank(ratings: ReadonlyMap<string, number>, me: string): { rank: number; of: number; elo: number } | null {
  const mine = ratings.get(me);
  if (mine == null || !Number.isFinite(mine) || ratings.size < 2) return null;
  let higher = 0;
  for (const r of Array.from(ratings.values())) if (r > mine) higher++;
  return { rank: higher + 1, of: ratings.size, elo: Math.round(mine) };
}

export const WELCOME_FAV_MIN_PLAYS = 3;

/** 🔥 Serie: heute + direkt davor ohne Lücke an dieser Location (Liste älteste zuerst, aktuelles Turnier am Ende) */
export function participationStreak(
  list: readonly { profiles: readonly string[]; current: boolean }[],
  profileId: string
): { streak: number; firstHere: boolean; lastIndex: number | null } {
  const before = list.filter((x) => !x.current);
  let lastIndex: number | null = null;
  for (let i = before.length - 1; i >= 0; i--)
    if (before[i].profiles.includes(profileId)) {
      lastIndex = i;
      break;
    }
  let streak = 1;
  for (let i = before.length - 1; i >= 0 && before[i].profiles.includes(profileId); i--) streak++;
  return { streak, firstHere: lastIndex == null, lastIndex };
}

/**
 * 📋 Endstand vom letzten Mal, nur mit heute Anwesenden (Platz = damaliger Gesamtplatz) + Spruch:
 * vorn → Titelverteidiger · sonst → „heute holst du dir X“ (der direkt vor einem).
 */
export function lastTimeBoard(
  results: readonly { profileId: string; place: number }[],
  presentToday: ReadonlyMap<string, string>,
  me: string
): WelcomeCard["lastBoard"] {
  const rows = results
    .filter((r) => presentToday.has(r.profileId) && r.place > 0)
    .sort((a, b) => a.place - b.place)
    .map((r) => ({ name: presentToday.get(r.profileId) as string, place: r.place, me: r.profileId === me, profileId: r.profileId }));
  const i = rows.findIndex((r) => r.me);
  if (rows.length < 2 || i < 0) return null;
  let line: string;
  if (i === 0) line = rows[0].place === 1 ? "👑 Du bist Titelverteidiger – zeig's ihnen nochmal!" : "👑 Von denen heute warst du vorn – verteidige das!";
  else {
    const ahead = rows[i - 1];
    line = ahead.place === rows[i].place ? `🤝 Mit ${ahead.name} warst du gleichauf – heute entscheidet es sich!` : `💪 Heute holst du dir ${ahead.name}!`;
  }
  return { rows: rows.map(({ name, place, me: m }) => ({ name, place, me: m })), line };
}

/**
 * ❤️ Lieblingsflipper: unter den Flippern von heute der mit der besten relativen Platzierung
 * (1 = immer gewonnen, 0 = immer Letzter), mind. WELCOME_FAV_MIN_PLAYS Spiele.
 */
export function favoriteMachine(
  plays: readonly { machine: string; key: string; place: number; of: number }[],
  todayKeys: ReadonlySet<string>
): WelcomeCard["favorite"] {
  const by = new Map<string, { name: string; rel: number; place: number; n: number }>();
  for (const p of plays) {
    if (!todayKeys.has(p.key) || p.of < 2 || p.place < 1) continue;
    const e = by.get(p.key) ?? { name: p.machine, rel: 0, place: 0, n: 0 };
    e.rel += (p.of - p.place) / (p.of - 1);
    e.place += p.place;
    e.n += 1;
    by.set(p.key, e);
  }
  let best: { name: string; score: number; avgPlace: number; plays: number } | null = null;
  for (const e of Array.from(by.values())) {
    if (e.n < WELCOME_FAV_MIN_PLAYS) continue;
    const score = e.rel / e.n;
    if (!best || score > best.score || (score === best.score && e.n > best.plays))
      best = { name: e.name, score, avgPlace: Math.round((e.place / e.n) * 10) / 10, plays: e.n };
  }
  return best ? { name: best.name, avgPlace: best.avgPlace, plays: best.plays } : null;
}

/** Höhepunkt eines Turniers aus den eigenen Ticker-Meldungen (wichtigste zuerst) */
export const WELCOME_HIGHLIGHT_ORDER = [
  "record",
  "flawless",
  "month",
  "upset",
  "nemesisBeaten",
  "personal",
  "blowout",
  "premiereWin",
  "wins",
  "eloMark",
  "photo",
] as const;
export function pickHighlight(rows: readonly { kind: string; icon: string | null; title: string | null }[]): string | null {
  for (const k of WELCOME_HIGHLIGHT_ORDER) {
    const r = rows.find((x) => x.kind === k);
    if (r) return `${r.icon ?? ""} ${r.title ?? ""}`.trim();
  }
  return null;
}
