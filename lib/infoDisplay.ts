// 📟 Info-Display (Nutzer 2026-12-03): ein LED-Display, das an KEINEM Flipper hängt, sondern Turnier-Infos zeigt.
// Am Gerät steht in settings.toml FLIPPER = "Info" – der Server (/api/public/display) erkennt das und schickt
// eine Wechselanzeige (cycle) aus vorhandenen Bausteinen → am Gerät ist kein neuer Code nötig.
//
// Während eines Turniers (nacheinander):
//   Leaderboard (3 Plätze je Seite, Top 3 in Gold/Silber/Bronze) · was gerade läuft (Runde + Paarungen,
//   Round the Pinball: Durchgang + Restzeit, Best-Score: Restzeit) · Turnier-Highscores je Flipper
//   (Allzeit-Rekord geknackt → "NEUER REKORD!") · neueste Ticker-Meldungen · Maskottchen
// Ohne Turnier: letzter Turniersieger · Allzeit-Highscores der Location · Maskottchen
// ⏱️ Round the Pinball, Timer läuft/pausiert (Nutzer 2026-12-05): Zeile 3 = Restzeit + Balken wie an den
//    Flipper-Displays (timerLine) → alle Blöcke nur zweizeilig, Leaderboard 2 Plätze je Seite.
// Reine Logik – Daten lädt lib/infoDisplayServer.ts.

import { bestScoreRestText } from "@/lib/bestScore";
import { displayScore, displayText, type DisplayCycleBlock, type DisplayOutput, type RankingEntry } from "@/lib/flipperDisplay";

/** Name, den das Info-Display als FLIPPER meldet (Groß/Klein egal) */
export const INFO_DISPLAY_NAME = "Info";

export function isInfoDisplay(flipper: string | null | undefined): boolean {
  return String(flipper ?? "").trim().toLowerCase() === INFO_DISPLAY_NAME.toLowerCase();
}

/** Grenzen, damit die Antwort klein bleibt (Matrix Portal M4 hat wenig Speicher) */
const MAX_LEADER_PAGES = 4;
const MAX_MATCHES = 6;
const MAX_MACHINES = 8;
const MAX_NEWS = 3;

/** 📟 Umfang der Turnier-Ansicht: M4 (Standard) schlank – sonst zerstückelt der Speicher und Abrufe scheitern
 *  ("640 Bytes", Nutzer 2026-12-05). Der S3 meldet sich mit &gross=1 und bekommt alles. */
export type InfoLimits = { leaders: number; machines: number; news: number; newsLen: number };
export const INFO_LIMITS_FULL: InfoLimits = { leaders: MAX_LEADER_PAGES * 3, machines: MAX_MACHINES, news: MAX_NEWS, newsLen: 90 };
export const INFO_LIMITS_COMPACT: InfoLimits = { leaders: 6, machines: 4, news: 1, newsLen: 40 };

const ORANGE = 0xff6600;
const BLUE = 0x0088ff;
const GREEN = 0x00cc44;
const YELLOW = 0xffcc00;
const PINK = 0xff3399;
const GRAY = 0x666666;
const WHITE = 0xffffff;
const GOLD = 0xffb000;
const PLACE_COLOR: Record<number, number> = { 1: GOLD, 2: 0xb0c4de, 3: 0xcd6a20 };

export type InfoMatch = { machine: string; players: string[]; finished: boolean; winner: string | null };
export type InfoMachineBest = { machine: string; name: string; score: number; allTimeBefore: number | null };

export type InfoTournamentInput = {
  tournamentName: string | null;
  format: string | null;
  hasRounds: boolean;
  playerCount: number;
  standings: RankingEntry[];
  /** Matchplay & Co.: aktuelle Runde */
  round: { no: number; matches: InfoMatch[] } | null;
  /** Round the Pinball: Durchgang + Timer */
  rtp: { current: number; total: number; done: boolean; timer: { state?: string | null; endAt?: number | null } | null } | null;
  /** Best-Score: Endzeit (ms seit 1970) oder null = ohne Endzeit */
  bestScore: { endAt: number | null } | null;
  machineBests: InfoMachineBest[];
  news: { title: string; body: string }[];
  now: number;
  /** true = volle Ansicht (S3), sonst schlank (M4) */
  full?: boolean;
};

export type InfoIdleInput = {
  locationName: string | null;
  lastWinner: { tournament: string | null; name: string } | null;
  allTime: { machine: string; holder: string | null; score: number }[];
};

/** Restzeit für die Wechselanzeige: Text steht bis zur nächsten Abfrage → in der letzten Minute keine Sekunden */
function restText(ms: number): string {
  if (ms < 60_000) return "LETZTE MINUTE";
  return `NOCH ${bestScoreRestText(ms).toUpperCase()}`;
}

function leaderboardBlocks(standings: RankingEntry[], perPage: number, max: number): DisplayCycleBlock[] {
  const out: DisplayCycleBlock[] = [];
  const list = standings.slice(0, max);
  for (let i = 0; i < list.length; i += perPage) {
    const page = list.slice(i, i + perPage);
    out.push({
      lines: page.map((e) => `${e.place} ${e.name} ${e.points}`),
      lineColors: page.map((e) => PLACE_COLOR[e.place] ?? WHITE),
      sec: 6,
      waitScroll: true,
    });
  }
  return out;
}

/** ⏱️ RtP: Timer läuft, pausiert oder zählt zum Start → Zeile 3 zeichnet das Gerät (Restzeit + Balken) */
export function infoTimerLine(input: Pick<InfoTournamentInput, "rtp" | "now">): boolean {
  const r = input.rtp;
  if (!r || r.done || !r.timer) return false;
  const st = r.timer.state;
  if (st === "paused" || st === "prestart") return true;
  const end = Number(r.timer.endAt);
  return st === "running" && Number.isFinite(end) && end > input.now;
}

/** Zeile 3 frei für den Balken: zwei Zeilen behalten (dritte Zeile, falls sinnvoll, an die zweite hängen) */
function twoLines(b: DisplayCycleBlock, join: boolean): DisplayCycleBlock {
  if (!("lines" in b) || !b.lines) return b;
  const [a = "", c = "", d = ""] = b.lines;
  const colors = b.lineColors ?? [];
  return { ...b, lines: [a, join && d ? (c ? `${c} ${d}` : d) : c], lineColors: [colors[0] ?? WHITE, colors[1] ?? WHITE] };
}

function statusBlocks(input: InfoTournamentInput): DisplayCycleBlock[] {
  const out: DisplayCycleBlock[] = [];
  if (input.rtp) {
    const r = input.rtp;
    if (r.done) {
      out.push({ lines: ["ALLE", "DURCHGAENGE", "FERTIG"], lineColors: [ORANGE, WHITE, GREEN], sec: 6 });
    } else {
      const tm = r.timer;
      const end = Number(tm?.endAt);
      let third = "WARTET AUF START";
      let thirdColor = GRAY;
      if (tm?.state === "prestart") [third, thirdColor] = ["GLEICH GEHT'S LOS", YELLOW];
      else if (tm?.state === "paused") [third, thirdColor] = ["PAUSE", YELLOW];
      else if (tm?.state === "running" && Number.isFinite(end) && end > input.now) {
        const ms = end - input.now;
        [third, thirdColor] = [restText(ms), ms < 60_000 ? 0xff2222 : GREEN];
      }
      out.push({
        lines: ["DURCHGANG", r.total ? `${r.current} / ${r.total}` : String(r.current), third],
        lineColors: [ORANGE, WHITE, thirdColor],
        sec: 8,
        waitScroll: true,
      });
    }
  }
  if (input.bestScore) {
    const end = input.bestScore.endAt;
    if (end == null) out.push({ lines: ["BEST-SCORE", "LAEUFT", "OHNE ENDZEIT"], lineColors: [PINK, WHITE, GRAY], sec: 6 });
    else if (end <= input.now) out.push({ lines: ["BEST-SCORE", "ZEIT", "ABGELAUFEN"], lineColors: [PINK, WHITE, YELLOW], sec: 6 });
    else {
      const ms = end - input.now;
      out.push({
        lines: ["BEST-SCORE", "ENDE IN", restText(ms).replace("NOCH ", "")],
        lineColors: [PINK, WHITE, ms < 10 * 60_000 ? YELLOW : GREEN],
        sec: 8,
      });
    }
  }
  if (input.round) {
    const { no, matches } = input.round;
    const open = matches.filter((m) => !m.finished);
    if (matches.length && !open.length) {
      out.push({ lines: [`RUNDE ${no}`, "ALLE SPIELE", "FERTIG"], lineColors: [ORANGE, WHITE, GREEN], sec: 6 });
    } else {
      for (const m of open.slice(0, MAX_MATCHES)) {
        out.push({
          lines: [`RUNDE ${no}`, displayText(m.machine) || "FLIPPER", m.players.join(" - ")],
          lineColors: [ORANGE, WHITE, GREEN],
          sec: 6,
          waitScroll: true,
        });
      }
    }
  }
  return out;
}

function machineBestBlocks(input: InfoTournamentInput, max: number): DisplayCycleBlock[] {
  const list = input.machineBests.slice(0, max);
  if (!list.length) return [];
  const out: DisplayCycleBlock[] = [];
  const bs = !!input.bestScore;
  out.push({ lines: bs ? ["FUEHRUNG", "JE FLIPPER", ""] : ["TURNIER", "HIGHSCORES", ""], lineColors: [YELLOW, YELLOW, GRAY], sec: 3 });
  for (const b of list) {
    const record = b.allTimeBefore != null && b.score > b.allTimeBefore;
    out.push({
      lines: [record ? "NEUER REKORD!" : displayText(b.machine) || "FLIPPER", record ? `${displayText(b.machine)} ${b.name}` : b.name, displayScore(b.score)],
      lineColors: [record ? PINK : ORANGE, record ? GOLD : WHITE, BLUE],
      sec: record ? 8 : 5,
      waitScroll: true,
      ...(record ? { frame: true } : {}),
    });
  }
  return out;
}

function newsBlocks(news: { title: string; body: string }[], lim: InfoLimits): DisplayCycleBlock[] {
  return news
    .map((n) => ({ title: displayText(n.title).slice(0, 40), body: displayText(n.body).slice(0, lim.newsLen) }))
    .filter((n) => n.title || n.body)
    .slice(0, lim.news)
    .map((n) => ({ lines: ["NEWS", n.title, n.body], lineColors: [PINK, YELLOW, WHITE], sec: 6, waitScroll: true }));
}

/** 📟 Info-Display während eines Turniers */
export function infoTournamentDisplay(input: InfoTournamentInput): DisplayOutput {
  const name = displayText(input.tournamentName) || "TURNIER";
  const head = { mode: "info" as const, top: name, bottom: "", topColor: ORANGE, bottomColor: BLUE };
  if (!input.hasRounds) {
    return {
      ...head,
      cycle: [
        { lines: [name, "GLEICH GEHT'S", "LOS"], lineColors: [ORANGE, PINK, PINK], sec: 8, waitScroll: true },
        { lines: [name, `${input.playerCount} SPIELER`, "VIEL ERFOLG!"], lineColors: [ORANGE, WHITE, GREEN], sec: 6, waitScroll: true },
        { mascot: true },
      ],
    };
  }
  const timerLine = infoTimerLine(input);
  const lim = input.full ? INFO_LIMITS_FULL : INFO_LIMITS_COMPACT;
  const cycle: DisplayCycleBlock[] = [];
  if (input.standings.length) {
    cycle.push({ lines: ["LEADERBOARD", name, `${input.playerCount} SPIELER`], lineColors: [YELLOW, ORANGE, GRAY], sec: 4, waitScroll: true });
    cycle.push(...leaderboardBlocks(input.standings, timerLine ? 2 : 3, lim.leaders));
  }
  const status = statusBlocks(input);
  const bests = machineBestBlocks(input, lim.machines);
  const news = newsBlocks(input.news, lim);
  if (!timerLine) {
    cycle.push(...status, ...bests, ...news, { mascot: true });
    return { ...head, cycle };
  }
  // ⏱️ Zeile 3 = Balken: Titel/Leaderboard/Durchgang behalten 2 Zeilen, Highscores + News hängen Zeile 3 an Zeile 2
  return {
    ...head,
    timerLine: true,
    cycle: [
      ...cycle.map((b) => twoLines(b, false)),
      ...status.map((b) => twoLines(b, false)),
      ...bests.map((b) => twoLines(b, true)),
      ...news.map((b) => twoLines(b, true)),
      { mascot: true },
    ],
  };
}

/** 📟 Info-Display ohne laufendes Turnier (Ruhe-Anzeige: Gerät fragt seltener nach) */
export function infoIdleDisplay(input: InfoIdleInput): DisplayOutput {
  const cycle: DisplayCycleBlock[] = [{ mascot: true }];
  if (input.lastWinner) {
    cycle.push({
      lines: ["LETZTER SIEGER", displayText(input.lastWinner.name) || "?", displayText(input.lastWinner.tournament)],
      lineColors: [YELLOW, GOLD, GRAY],
      sec: 8,
      waitScroll: true,
    });
  }
  const at = input.allTime.slice(0, MAX_MACHINES);
  if (at.length) {
    cycle.push({ lines: ["ALLZEIT", "HIGHSCORES", displayText(input.locationName)], lineColors: [YELLOW, YELLOW, GRAY], sec: 3, waitScroll: true });
    for (const r of at) {
      cycle.push({
        lines: [displayText(r.machine) || "FLIPPER", displayText(r.holder) || "?", displayScore(r.score)],
        lineColors: [ORANGE, GOLD, BLUE],
        sec: 5,
        waitScroll: true,
      });
    }
  }
  if (cycle.length === 1) cycle.push({ lines: ["INFO", "KEIN TURNIER", ""], lineColors: [ORANGE, GRAY, GRAY], sec: 10 });
  return { mode: "alltime", top: "INFO", bottom: "", topColor: ORANGE, bottomColor: BLUE, cycle };
}
