// 📟 LED-Display am Flipper (Adafruit Matrix Portal, 64×32) – was soll gerade angezeigt werden? Reine Logik.
//
// Jedes Display kennt nur seinen Flipper-Namen (+ Location) und fragt /api/public/display.
// Der Server entscheidet hier die Situation, das Display zeigt nur zwei Zeilen an:
//   oben = Lauftext, unten = kurzer Wert (Score / Name).
//
// Situationen (zunächst nur Round the Pinball – andere Formate zeigen den Allzeit-Highscore):
//   alltime  – kein laufendes Turnier (bzw. anderes Format / Flipper nicht im Turnier) → Allzeit-Highscore
//   lobby    – Turnier angelegt, noch keine Runden → "ROUND THE PINBALL – GLEICH GEHT'S LOS" + Turniername
//   turn     – Timer NICHT gestartet, an diesem Flipper ist jemand dran (blau) → Spruch + Name
//   highscore– Start gedrückt (Countdown), Timer läuft oder pausiert (oder niemand dran) → Turnier-Highscore
//
//   blockdone– alle Durchgänge fertig (Turnier läuft noch) → Highscores dieses Flippers je Block
//   final    – Turnier gerade beendet (≤ 10 Min. nach "Turnier beenden", kein neues angelegt) → Siegerliste
//
// Die eingebaute Display-Schrift kennt nur ASCII → Umlaute werden zu AE/OE/UE, Emojis fallen weg.

import { matchPoints } from "@/lib/points";

export type DisplayRecord = { score: number; holder: string | null };

export type DisplayTimer = {
  state?: string | null;
  endAt?: number | null;
  /** nur bei "prestart": wann der Timer losgeht (Server-Uhr) */
  startAt?: number | null;
  remainingMs?: number | null;
  at?: number | null;
} | null;

/** Timer fürs Display: Phase + Sekunden bis Start/Ende (relativ – das Display zählt mit eigener Uhr weiter) */
export type DisplayTimerInfo = {
  phase: "off" | "prestart" | "running" | "paused";
  /** Sekunden bis LOS (nur prestart) */
  toStart: number | null;
  /** Sekunden Restzeit in der Pause (nur paused) */
  left?: number | null;
  /** 📟 ganze Spielzeit eines Durchgangs in Sekunden (für den Zeit-Balken; setzt die Route) */
  total?: number | null;
  /** Sekunden bis Schluss (nur running) */
  toEnd: number | null;
};

export type DisplayInput = {
  flipper: string;
  /** laufendes Turnier (null = keins) */
  tournament: { name: string | null; format: string | null } | null;
  /** Flipper ist im laufenden Turnier (aktiv) */
  inTournament: boolean;
  /** Turnier hat schon Runden */
  hasRounds: boolean;
  timer: DisplayTimer;
  /** Name des Spielers, der an diesem Flipper gerade dran ist (blau) */
  activePlayer: string | null;
  /** bester Score an diesem Flipper im laufenden Turnier */
  tournamentBest: DisplayRecord | null;
  /** Allzeit-Highscore des Flippers an der Location (beendete Turniere) */
  allTime: DisplayRecord | null;
  now: number;
  /** 🧱 alle Durchgänge fertig (Turnier läuft noch): Highscores dieses Flippers je Block */
  blocksDone?: BlockHighscore[] | null;
  /** 🏁 gerade beendetes Turnier (Round the Pinball): Name + Platzierungen */
  final?: { name: string | null; ranking: RankingEntry[] } | null;
};

/** 📟 app_settings-Schlüssel: zuletzt am Admin-iPad geöffnetes laufendes Turnier (je Location, null = allgemein) */
export function displayTournamentKey(locationId: string | null): string {
  return locationId ? `display_tournament:${locationId}` : "display_tournament";
}

/** so viele zuletzt geöffnete Turniere merken (je Location) */
export const DISPLAY_PIN_MAX = 6;

/** gemerkte Turniere aus app_settings.value (neuestes vorne; ältere Einträge hatten nur { code }) */
export function displayPinList(value: unknown): { code: string; at: string | null }[] {
  const v = (value ?? {}) as { code?: unknown; at?: unknown; list?: unknown };
  const raw = Array.isArray(v.list) ? v.list : v.code ? [{ code: v.code, at: v.at }] : [];
  const out: { code: string; at: string | null }[] = [];
  for (const e of raw as { code?: unknown; at?: unknown }[]) {
    const code = String(e?.code ?? "").trim().toUpperCase();
    if (code && !out.some((x) => x.code === code)) out.push({ code, at: e?.at ? String(e.at) : null });
  }
  return out;
}

export type DisplayMode =
  | "alltime"
  | "lobby"
  | "turn"
  | "highscore"
  | "blockdone"
  | "final"
  // Matchplay / Swiss / Round Robin
  | "mplay"
  | "mwin"
  | "slides"
  // 📟 Info-Display (kein Flipper, lib/infoDisplay.ts)
  | "info";

/** 🎯 Formate mit Runden + Paarungen (je Flipper ein Match pro Runde) */
export const MATCH_DISPLAY_FORMATS = new Set(["matchplay", "swiss", "round_robin"]);

const FORMAT_LABEL: Record<string, string> = {
  matchplay: "MATCHPLAY",
  swiss: "SWISS",
  round_robin: "ROUND ROBIN",
  rotation: "ROUND THE PINBALL",
};

/** Aufbauende Worte vor dem Spiel – je Spieler, Flipper und Runde ein anderer */
export const MATCH_SAYINGS = [
  "VIEL ERFOLG",
  "DU SCHAFFST DAS",
  "ZEIG WAS DU KANNST",
  "VOLLE KONZENTRATION",
  "JETZT GILT'S",
  "HOL DIR DEN SIEG",
  "RUHIG BLEIBEN",
  "GUTE KUGELN",
  "LASS ES KRACHEN",
  "DEIN MOMENT",
  "AUF GEHT'S",
  "GIB ALLES",
];

/** Ein Bildschirm der Wechselanzeige (Rahmen; oben Text, unten Zahl/Name).
 *  lines/lineColors: 📟 dreizeilig in kleiner Schrift (neues Gerät) – top/bottom bleiben für ältere Geräte */
export type DisplaySlide = { top: string; bottom: string; lines?: string[]; lineColors?: number[] };

/** Match dieses Flippers in der aktuellen Runde */
export type DisplayMatch = {
  matchId: string;
  round: number;
  /** Spieler in Startreihenfolge (Display-Text) */
  players: string[];
  /** wer gerade spielt (erster in der Startreihenfolge ohne Score/Platz) */
  active: string | null;
  /** persönlicher Bestwert des Spielenden an diesem Flipper (Location, alle Turniere inkl. diesem) */
  activeBest: number | null;
  finished: boolean;
  /** Sieger (bei Gleichstand "A & B") + sein Score */
  winner: { name: string; score: number | null } | null;
};

export type MatchDisplayInput = {
  flipper: string;
  format: string;
  tournamentName: string | null;
  hasRounds: boolean;
  /** Match an diesem Flipper in der aktuellen Runde (null = Flipper diese Runde frei) */
  match: DisplayMatch | null;
  /** aktuelle Runde komplett fertig → Sieger + Tabelle */
  roundDone: boolean;
  /** alle Sieger der aktuellen Runde (Display-Text) */
  roundWinners?: string[];
  roundNo: number;
  /** Tabelle (Platz, Name, Punkte) – Top 3 werden gezeigt */
  standings: RankingEntry[];
  /** bester Score an diesem Flipper im Turnier */
  tournamentBest: DisplayRecord | null;
  allTime: DisplayRecord | null;
};

/**
 * 🎉 Rekorde im Match an diesem Flipper (einmal einblenden):
 *  - höchster Score im Match > Allzeit-Rekord der Location → "alltime"
 *  - sonst > bisheriger Turnier-Highscore am Flipper (ohne dieses Match) → "tbest"
 *    (beim allerersten Score im Turnier gibt es nichts zu brechen → kein Ereignis)
 *  - jeder andere: > eigener bisheriger Bestwert an diesem Flipper → "personal"
 */
export function matchRecordEvents(input: {
  matchId: string;
  entries: { playerId: string; name: string; score: number | null; priorPersonal: number | null }[];
  priorTournamentBest: number | null;
  allTime: number | null;
}): DisplayEvent[] {
  const scored = input.entries
    .filter((e): e is typeof e & { score: number } => e.score != null && e.score > 0)
    .sort((a, b) => b.score - a.score);
  const out: DisplayEvent[] = [];
  scored.forEach((e, i) => {
    const key = (kind: string) => `${input.matchId}|${e.playerId}|${kind}|${e.score}`;
    if (i === 0 && input.allTime != null && e.score > input.allTime) {
      out.push({ key: key("alltime"), kind: "alltime", name: e.name, score: e.score });
    } else if (i === 0 && input.priorTournamentBest != null && e.score > input.priorTournamentBest) {
      out.push({ key: key("tbest"), kind: "tbest", name: e.name, score: e.score });
    } else if (e.priorPersonal != null && e.score > e.priorPersonal) {
      out.push({ key: key("personal"), kind: "personal", name: e.name, score: e.score });
    }
  });
  return out;
}

export function matchSayingFor(flipper: string, player: string, round: number): string {
  return MATCH_SAYINGS[hash(`${flipper.toLowerCase()}|${player.toLowerCase()}|${round}`) % MATCH_SAYINGS.length];
}

/**
 * Matchplay / Swiss / Round Robin: was zeigt das Display an diesem Flipper? (Paarung im Fokus, keine Scores –
 * Scores nur bei Rekorden, siehe matchRecordEvents)
 *   lobby  – noch keine Runde
 *   slides – Runde komplett fertig: alle Sieger der Runde + Tabelle Top 3 (Wechselanzeige mit Rahmen)
 *   mplay  – Match hier noch ohne Plätze: oben "RUNDE 3", unten läuft die Paarung "GERALD - ANDRE"
 *   mwin   – Match hier fertig (andere spielen noch): "SIEGER RUNDE 3" + Name
 *   highscore/alltime – Flipper diese Runde frei
 */
export function matchDisplay(input: MatchDisplayInput): DisplayOutput & { slides?: DisplaySlide[] } {
  const label = FORMAT_LABEL[input.format] ?? "TURNIER";
  if (!input.hasRounds) {
    return {
      mode: "lobby",
      top: `${label} - GLEICH GEHT'S LOS`,
      bottom: displayText(input.tournamentName) || "TURNIER",
      topColor: PINK,
      bottomColor: GREEN,
    };
  }
  const m = input.match;
  const flipperName = displayText(input.flipper) || "FLIPPER";
  // 📟 Wechsel (Nutzer 2026-11-28), je 10 s: SIEGER (an diesem Flipper) / LEADERBOARD (läuft ganz durch)
  const resultCycle = (round: number): DisplayCycleBlock[] => {
    const out: DisplayCycleBlock[] = [];
    if (m?.finished && m.winner) {
      out.push({ lines: ["SIEGER", `RUNDE ${round}`, m.winner.name], lineColors: [YELLOW, ORANGE, GOLD], sec: 10 });
    }
    if (input.standings.length) {
      out.push({
        lines: ["LEADERBOARD", `RUNDE ${round}`, input.standings.map((e) => `${e.place}. ${e.name} ${e.points}`).join(" - ")],
        lineColors: [ORANGE, WHITE, BLUE],
        sec: 10,
        waitScroll: true,
      });
    }
    return out;
  };
  // Runde komplett fertig: alle Sieger der Runde, dann Tabelle Top 3 (Wechselanzeige mit Rahmen)
  if (input.roundDone && input.standings.length) {
    const slides: DisplaySlide[] = [];
    const winners = input.roundWinners?.length ? input.roundWinners : m?.winner ? [m.winner.name] : [];
    if (winners.length) slides.push({ top: `SIEGER RUNDE ${input.roundNo}`, bottom: winners.join(" - ") });
    slides.push({ top: `TABELLE NACH RUNDE ${input.roundNo}`, bottom: "" });
    const top3 = input.standings.slice(0, 3);
    // 📟 dreizeilig: alle drei Plätze auf einem Bild (ältere Geräte: Lauftext oben)
    slides.push({
      top: top3.map((e) => `${e.place}. ${e.name} ${e.points}`).join(" - "),
      bottom: "",
      lines: top3.map((e) => `${e.place}. ${e.name} ${e.points}`),
      lineColors: top3.map((e) => PLACE_COLOR[e.place] ?? WHITE),
    });
    const cyc = resultCycle(input.roundNo);
    return {
      mode: "slides",
      top: slides[0].top,
      bottom: slides[0].bottom,
      topColor: ORANGE,
      bottomColor: BLUE,
      slides,
      ...(cyc.length ? { cycle: cyc } : {}),
    };
  }
  // Runde erzeugt, Match hier noch ohne Plätze: oben fest "RUNDE 3", unten läuft die Paarung
  if (m && !m.finished) {
    // 📟 dreizeilig (Nutzer 2026-11-28): Flippername / RUNDE x / alle Spieler (läuft, wenn zu lang)
    const lines = [flipperName, `RUNDE ${m.round}`, m.players.join(" - ")];
    return {
      mode: "mplay",
      top: `RUNDE ${m.round}`,
      bottom: m.players.join(" - "),
      topColor: ORANGE,
      bottomColor: GREEN,
      topStatic: true,
      bottomScroll: true,
      lines,
      lineColors: [ORANGE, WHITE, GREEN],
    };
  }
  // Match hier fertig (andere spielen noch): Sieger (Scores stehen nicht im Fokus)
  if (m && m.finished && m.winner) {
    return {
      mode: "mwin",
      top: `SIEGER RUNDE ${m.round}`,
      bottom: m.winner.name,
      topColor: YELLOW,
      bottomColor: YELLOW,
      topStatic: true,
      bottomScroll: true,
      cycle: resultCycle(m.round),
    };
  }
  // Flipper diese Runde frei → Turnier-Highscore (sonst Allzeit)
  if (input.tournamentBest) {
    const holder = displayText(input.tournamentBest.holder);
    return {
      mode: "highscore",
      top: `FREI - TURNIER HIGHSCORE${holder ? `  ${holder}` : ""}`,
      bottom: displayScore(input.tournamentBest.score),
      topColor: ORANGE,
      bottomColor: BLUE,
      ...(holder ? threeLines("TURNIER HS", holder, displayScore(input.tournamentBest.score), ORANGE) : {}),
    };
  }
  return allTimeView(input.flipper, input.allTime);
}

/** 🧱 Block fertig: bester Score an diesem Flipper je Block */
export type BlockHighscore = { block: number; name: string; score: number };
/** 🏁 Turnier beendet: Platzierung (Punkte wie TV/Leaderboard) */
export type RankingEntry = { place: number; name: string; points: number };

/**
 * Platzierungen eines Turniers: Punkte je gesetzter Position (lib/points.ts matchPoints, wie TV/Statistik),
 * gleiche Punkte = gleicher Platz (1, 1, 3 …). Namen schon fürs Display umgeschrieben.
 */
export function tournamentRanking(
  players: readonly { id: string; name: string | null }[],
  rounds: readonly { id: string; format?: string | null }[],
  matches: readonly { id: string; round_id: string }[],
  mps: readonly { match_id: string; player_id: string; position: number | null }[]
): RankingEntry[] {
  const fmtOfRound = new Map(rounds.map((r) => [String(r.id), r.format ?? null]));
  const roundOfMatch = new Map(matches.map((m) => [String(m.id), String(m.round_id)]));
  const sizeOf = new Map<string, number>();
  for (const mp of mps) sizeOf.set(String(mp.match_id), (sizeOf.get(String(mp.match_id)) ?? 0) + 1);
  const pts = new Map<string, number>();
  for (const mp of mps) {
    if (mp.position == null) continue;
    const fmt = fmtOfRound.get(roundOfMatch.get(String(mp.match_id)) ?? "") ?? null;
    const p = matchPoints(Number(mp.position), sizeOf.get(String(mp.match_id)) ?? 0, fmt);
    pts.set(String(mp.player_id), (pts.get(String(mp.player_id)) ?? 0) + p);
  }
  const list = players
    .map((p) => ({ name: displayText(p.name) || "?", points: pts.get(String(p.id)) ?? 0 }))
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  const out: RankingEntry[] = [];
  list.forEach((e, i) => {
    const prev = out[i - 1];
    out.push({ ...e, place: prev && prev.points === e.points ? prev.place : i + 1 });
  });
  return out;
}

export type DisplayOutput = {
  mode: DisplayMode;
  top: string;
  bottom: string;
  /** Farben als Zahl (0xRRGGBB) – direkt in CircuitPython nutzbar */
  topColor: number;
  bottomColor: number;
  /** obere Zeile fest (nicht laufend) */
  topStatic?: boolean;
  /** untere Zeile läuft durch, wenn sie nicht passt (z. B. Paarung) */
  bottomScroll?: boolean;
  /** 📟 dreizeilig (kleine 5×7-Schrift; eine reine Score-Zeile unten zeigt das Gerät in großen Ziffern).
   *  Nur in ruhigen Momenten – top/bottom bleiben für ältere Geräte */
  lines?: string[];
  lineColors?: number[];
  /** 📟 Wechselanzeige (neues Gerät): Blöcke nacheinander – Text-Block 20 s, Maskottchen-Block bis die Animation durch ist.
   *  Hat Vorrang vor lines. (Nutzer 2026-11-28: Ruhe-Anzeige + RtP-Flipper ohne Spieler im Durchgang) */
  cycle?: DisplayCycleBlock[];
  /** 📟 Round the Pinball, Timer gestartet: lines = [Highscore-Halter, Score], Zeile 3 zeichnet das Gerät
   *  selbst (Restzeit + Balken, Farbe wird bei wenig Zeit gelb/rot) */
  timerLine?: boolean;
};

export type DisplayCycleBlock =
  | {
      lines: string[];
      lineColors: number[];
      /** so lange stehen lassen (Sekunden; Standard am Gerät 20) */
      sec?: number;
      /** erst weiter, wenn jede zu lange Zeile einmal ganz durchgelaufen ist */
      waitScroll?: boolean;
      /** mit Lauflicht-Rahmen */
      frame?: boolean;
    }
  | { mascot: true };

/** 📟 drei Zeilen: Titel / Name / Score */
function threeLines(title: string, name: string, score: string, titleColor: number): { lines: string[]; lineColors: number[] } {
  return { lines: [title, name, score], lineColors: [titleColor, WHITE, BLUE] };
}

/** 🎉 Rekord im laufenden Match (Display blendet ihn einmal ein) */
export type DisplayEvent = {
  key: string;
  kind: "alltime" | "tbest" | "personal";
  name: string;
  score: number;
};

const ORANGE = 0xff6600;
const BLUE = 0x0088ff;
const GREEN = 0x00cc44;
const YELLOW = 0xffcc00;
const PINK = 0xff3399;
const GRAY = 0x666666;
const WHITE = 0xffffff;
const GOLD = 0xffb000;
/** Platzfarben fürs Podest (Gold, Silber, Bronze – wie am Gerät) */
const PLACE_COLOR: Record<number, number> = { 1: GOLD, 2: 0xb0c4de, 3: 0xcd6a20 };

/** Sprüche vor dem Spielen – je Flipper (und Spieler) ein anderer */
export const TURN_SAYINGS = [
  "VIEL ERFOLG",
  "ZEIG'S IHNEN",
  "AUF GEHT'S",
  "HOL DIR DEN HIGHSCORE",
  "KEINE TILTS",
  "VOLLE KONZENTRATION",
  "MACH DAS DING",
  "GUTE KUGELN",
];

/** Text für die eingebaute ASCII-Schrift: Umlaute umschreiben, alles andere Nicht-ASCII weg, GROSS */
export function displayText(s: string | null | undefined): string {
  return String(s ?? "")
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/Ä/g, "Ae")
    .replace(/Ö/g, "Oe")
    .replace(/Ü/g, "Ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

/** 12345670 → "12.345.670" */
export function displayScore(n: number): string {
  const v = Math.round(Math.max(0, n));
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** FNV-1a – fester "Zufall", damit jeder Flipper seinen eigenen Spruch hat (und er nicht bei jeder Abfrage wechselt) */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export function sayingFor(flipper: string, player: string): string {
  return TURN_SAYINGS[hash(`${flipper.toLowerCase()}|${player.toLowerCase()}`) % TURN_SAYINGS.length];
}

/**
 * Durchgang "läuft" fürs Display: schon ab dem Druck auf Start (15-s-Countdown "prestart"),
 * während des Timers und auch in der Pause → Highscore zeigen (der neue Spieler kann ihn in Ruhe ansehen).
 */
export function timerRunning(timer: DisplayTimer, now: number): boolean {
  if (!timer) return false;
  if (timer.state === "prestart" || timer.state === "paused") return true;
  if (timer.state !== "running") return false;
  const end = Number(timer.endAt);
  return Number.isFinite(end) && end > now;
}

const round1 = (ms: number) => Math.round(ms / 100) / 10;

export function displayTimerInfo(timer: DisplayTimer, now: number): DisplayTimerInfo {
  const off: DisplayTimerInfo = { phase: "off", toStart: null, toEnd: null };
  if (!timer) return off;
  if (timer.state === "paused") {
    const left = Number(timer.remainingMs);
    return { phase: "paused", toStart: null, toEnd: null, left: Number.isFinite(left) ? round1(Math.max(0, left)) : null };
  }
  if (timer.state === "prestart") {
    // ältere Einträge ohne startAt: at + remainingMs
    const start = Number.isFinite(Number(timer.startAt)) && timer.startAt != null
      ? Number(timer.startAt)
      : Number(timer.at) + Number(timer.remainingMs);
    if (!Number.isFinite(start)) return { phase: "prestart", toStart: null, toEnd: null };
    return { phase: "prestart", toStart: round1(Math.max(0, start - now)), toEnd: null };
  }
  if (timer.state === "running") {
    const end = Number(timer.endAt);
    if (!Number.isFinite(end) || end <= now) return off;
    return { phase: "running", toStart: null, toEnd: round1(end - now) };
  }
  return off;
}

/** 📟 Block: Flippername / Allzeit-Rekordhalter / Score (ohne Rekord: "NOCH KEIN HIGHSCORE") */
function allTimeBlock(flipper: string, allTime: DisplayRecord | null): DisplayCycleBlock {
  const name = displayText(flipper) || "FLIPPER";
  if (!allTime) return { lines: [name, "NOCH KEIN", "HIGHSCORE"], lineColors: [ORANGE, GRAY, GRAY] };
  const holder = displayText(allTime.holder);
  return { lines: [name, holder ? `REKORD ${holder}` : "REKORD", displayScore(allTime.score)], lineColors: [ORANGE, GOLD, BLUE] };
}

function allTimeView(flipper: string, allTime: DisplayRecord | null): DisplayOutput {
  if (!allTime) {
    return {
      mode: "alltime",
      top: displayText(flipper) || "FLIPPER",
      bottom: "NOCH FREI",
      topColor: ORANGE,
      bottomColor: GRAY,
      cycle: [{ mascot: true }, allTimeBlock(flipper, null)],
    };
  }
  const holder = displayText(allTime.holder);
  return {
    mode: "alltime",
    top: `ALLZEIT HIGHSCORE${holder ? `  ${holder}` : ""}`,
    bottom: displayScore(allTime.score),
    topColor: YELLOW,
    bottomColor: BLUE,
    cycle: [{ mascot: true }, allTimeBlock(flipper, allTime)],
  };
}

export function flipperDisplay(input: DisplayInput): DisplayOutput {
  const { tournament } = input;
  // 🏁 Turnier beendet → Siegerliste (das Gerät spielt sie animiert ab; top/bottom = einfache Anzeige)
  if (input.final && input.final.ranking.length) {
    const w = input.final.ranking[0];
    return {
      mode: "final",
      top: `TURNIER BEENDET - SIEGER ${w.name}`,
      bottom: String(w.points),
      topColor: YELLOW,
      bottomColor: YELLOW,
    };
  }
  // 🧱 alle Durchgänge fertig → Highscores je Block (das Gerät wechselt alle 5 s)
  if (input.blocksDone && input.blocksDone.length && tournament?.format === "rotation") {
    const b = input.blocksDone[input.blocksDone.length - 1];
    return {
      mode: "blockdone",
      top: `BLOCK ${b.block} HIGHSCORE  ${b.name}`,
      bottom: displayScore(b.score),
      topColor: ORANGE,
      bottomColor: BLUE,
    };
  }
  // zunächst nur Round the Pinball – alles andere: Allzeit-Highscore
  if (!tournament || tournament.format !== "rotation" || !input.inTournament) {
    return allTimeView(input.flipper, input.allTime);
  }

  if (!input.hasRounds) {
    return {
      mode: "lobby",
      top: "ROUND THE PINBALL - GLEICH GEHT'S LOS",
      bottom: displayText(tournament.name) || "TURNIER",
      topColor: PINK,
      bottomColor: GREEN,
    };
  }

  const flipperName = displayText(input.flipper) || "FLIPPER";

  // 🔵 neuer Durchgang, Timer läuft noch nicht → Flippername / ALS NAECHSTES / Spieler
  if (!timerRunning(input.timer, input.now) && input.activePlayer) {
    const name = displayText(input.activePlayer);
    return {
      mode: "turn",
      top: `${sayingFor(input.flipper, input.activePlayer)}  ${name}!`,
      bottom: name,
      topColor: GREEN,
      bottomColor: BLUE,
      lines: [flipperName, "ALS NAECHSTES", name],
      lineColors: [ORANGE, WHITE, BLUE],
    };
  }

  // 📟 niemand an diesem Flipper in diesem Durchgang → Wechsel: "wird gerade nicht gespielt" / Maskottchen / Allzeit
  //    (ältere Geräte: top/bottom = Turnier-Highscore wie bisher)
  const idleCycle: DisplayCycleBlock[] | undefined = input.activePlayer
    ? undefined
    : [
        { lines: [flipperName, "WIRD GERADE", "NICHT GESPIELT"], lineColors: [ORANGE, GRAY, GRAY] },
        { mascot: true },
        allTimeBlock(input.flipper, input.allTime),
      ];

  // ⏱️ Timer läuft → Highscore-Halter / Score / (Gerät: Restzeit + Balken)
  if (input.tournamentBest) {
    const holder = displayText(input.tournamentBest.holder);
    return {
      mode: "highscore",
      top: `HIGHSCORE${holder ? `  ${holder}` : ""}`,
      bottom: displayScore(input.tournamentBest.score),
      topColor: ORANGE,
      bottomColor: BLUE,
      ...(idleCycle
        ? { cycle: idleCycle }
        : {
            lines: [holder ? `HS ${holder}` : "HIGHSCORE", displayScore(input.tournamentBest.score)],
            lineColors: [GOLD, BLUE],
            timerLine: true,
          }),
    };
  }
  const at = input.allTime;
  return {
    mode: "highscore",
    top: at
      ? `NOCH KEIN HIGHSCORE - ALLZEIT${displayText(at.holder) ? `  ${displayText(at.holder)}` : ""}`
      : "NOCH KEIN HIGHSCORE",
    bottom: at ? displayScore(at.score) : "---",
    topColor: ORANGE,
    bottomColor: GRAY,
    ...(idleCycle
      ? { cycle: idleCycle }
      : { lines: ["SETZ DEN HIGHSCORE!", "---"], lineColors: [YELLOW, GRAY], timerLine: true }),
  };
}

// ── 🏆 Best-Score (Nutzer 2026-12-02) ────────────────────────────────────────────────────
// Nur vorhandene Anzeigearten (lobby / mplay / highscore + Wechselanzeige "cycle") → kein neuer Gerätecode nötig.
// Ältere Geräte nehmen top/bottom, neuere lines bzw. cycle.

export type BestScoreDisplayInput = {
  flipper: string;
  tournamentName: string | null;
  /** Flipper-Matches erzeugt? */
  started: boolean;
  locked: boolean;
  /** läuft hier gerade ein Spiel? */
  playing: { name: string; attempt: number; maxAttempts: number | null } | null;
  /** Warteschlange (Namen in Reihenfolge) */
  queue: string[];
  /** bester Score des Turniers an diesem Flipper */
  best: { name: string; score: number } | null;
  /** Restzeit in ms (null = keine Endzeit) */
  endMs: number | null;
};

function bsTimeText(ms: number): string {
  const min = Math.ceil(ms / 60000);
  return min >= 60 ? `NOCH ${Math.floor(min / 60)} STD ${min % 60} MIN` : `NOCH ${min} MIN`;
}

export function bestScoreDisplay(input: BestScoreDisplayInput): DisplayOutput {
  const flipperName = displayText(input.flipper) || "FLIPPER";
  if (!input.started) {
    return {
      mode: "lobby",
      top: "BEST-SCORE - GLEICH GEHT'S LOS",
      bottom: displayText(input.tournamentName) || "TURNIER",
      topColor: PINK,
      bottomColor: GREEN,
    };
  }
  const ended = input.endMs != null && input.endMs <= 0;
  const bestBlock: DisplayCycleBlock | null = input.best
    ? { lines: ["HIGHSCORE", displayText(input.best.name), displayScore(input.best.score)], lineColors: [ORANGE, WHITE, BLUE], sec: 8 }
    : null;
  const timeBlock: DisplayCycleBlock | null =
    input.endMs != null && !ended && input.endMs < 30 * 60000
      ? { lines: ["BEST-SCORE", "ENDE IN", bsTimeText(input.endMs).replace("NOCH ", "")], lineColors: [PINK, WHITE, input.endMs < 10 * 60000 ? YELLOW : GREEN], sec: 6 }
      : null;
  const q = input.queue.map((n) => displayText(n)).filter(Boolean);

  // 🔧 gesperrt
  if (input.locked && !input.playing) {
    return {
      mode: "mplay",
      top: `${flipperName} GESPERRT`,
      bottom: input.best ? displayScore(input.best.score) : "",
      topColor: GRAY,
      bottomColor: GRAY,
      topStatic: true,
      lines: [flipperName, "GESPERRT", input.best ? displayScore(input.best.score) : ""],
      lineColors: [GRAY, GRAY, GRAY],
    };
  }

  // ▶️ hier läuft ein Spiel
  if (input.playing) {
    const name = displayText(input.playing.name) || "?";
    const tryText = `VERSUCH ${input.playing.attempt}${input.playing.maxAttempts ? `/${input.playing.maxAttempts}` : ""}`;
    const cycle: DisplayCycleBlock[] = [{ lines: [flipperName, `${name} SPIELT`, tryText], lineColors: [ORANGE, GREEN, WHITE], sec: 10 }];
    if (q.length) {
      cycle.push({
        lines: ["NAECHSTER", q[0], q.length > 1 ? `+${q.length - 1} WARTEN` : ""],
        lineColors: [YELLOW, WHITE, GRAY],
        sec: 6,
      });
    }
    if (bestBlock) cycle.push(bestBlock);
    if (timeBlock) cycle.push(timeBlock);
    return {
      mode: "mplay",
      top: `${name} SPIELT`,
      bottom: q.length ? `NAECHSTER: ${q[0]}` : tryText,
      topColor: GREEN,
      bottomColor: q.length ? YELLOW : WHITE,
      topStatic: true,
      bottomScroll: true,
      lines: [flipperName, `${name} SPIELT`, q.length ? `NAECHSTER: ${q[0]}` : tryText],
      lineColors: [ORANGE, GREEN, q.length ? YELLOW : WHITE],
      ...(cycle.length > 1 ? { cycle } : {}),
    };
  }

  // ⏰ Endzeit vorbei, hier läuft nichts mehr
  if (ended) {
    return {
      mode: "highscore",
      top: "BEST-SCORE BEENDET - KEIN NEUER VERSUCH",
      bottom: input.best ? displayScore(input.best.score) : "",
      topColor: PINK,
      bottomColor: BLUE,
      ...(input.best ? { lines: ["ENDZEIT", displayText(input.best.name), displayScore(input.best.score)], lineColors: [PINK, WHITE, BLUE] } : {}),
    };
  }

  // ⏭️ frei, aber jemand steht an → der ist dran
  if (q.length) {
    const cycle: DisplayCycleBlock[] = [
      { lines: [flipperName, "JETZT DRAN", q[0]], lineColors: [ORANGE, YELLOW, WHITE], sec: 10 },
    ];
    if (bestBlock) cycle.push(bestBlock);
    if (timeBlock) cycle.push(timeBlock);
    return {
      mode: "mplay",
      top: "JETZT DRAN",
      bottom: q[0],
      topColor: YELLOW,
      bottomColor: WHITE,
      topStatic: true,
      bottomScroll: true,
      lines: [flipperName, "JETZT DRAN", q[0]],
      lineColors: [ORANGE, YELLOW, WHITE],
      ...(cycle.length > 1 ? { cycle } : {}),
    };
  }

  // ✅ frei – anstellen
  const cycle: DisplayCycleBlock[] = [{ lines: [flipperName, "FREI", "ANSTELLEN!"], lineColors: [ORANGE, GREEN, GREEN], sec: 8 }];
  if (bestBlock) cycle.push(bestBlock);
  if (timeBlock) cycle.push(timeBlock);
  return {
    mode: "highscore",
    top: input.best ? `FREI - HIGHSCORE ${displayText(input.best.name)}` : "FREI - ANSTELLEN!",
    bottom: input.best ? displayScore(input.best.score) : flipperName,
    topColor: GREEN,
    bottomColor: BLUE,
    ...(cycle.length > 1 ? { cycle } : { lines: [flipperName, "FREI", "ANSTELLEN!"], lineColors: [ORANGE, GREEN, GREEN] }),
  };
}
