// 💡 LED-Licht (WLED-Streifen) – welche Szene (WLED-Preset-Nummer) gerade laufen soll. Reine Logik.
//
// Ablauf: Server (/api/public/light) sammelt die Lage → decideLight() wählt das Preset →
// eine Brücke im selben WLAN (Matrix Portal S3) fragt alle paar Sekunden nach und schaltet WLED um.
// Von Hand (Admin, /api/light): ein Preset für eine Weile oder fest – hat immer Vorrang.
// Welche Situation welches Preset bekommt, ist im Admin einstellbar (Standard = Belegung des Nutzers 2026-12-03).

export type LightSituation =
  | "idle"
  | "tournament"
  | "timerGreen"
  | "timerOrange"
  | "timerRed"
  | "timerEnd"
  | "tournamentHighscore"
  | "allTimeRecord"
  | "winner"
  | "boss"
  | "advWin"
  | "gameOver"
  | "wave";

export type LightSituationInfo = {
  id: LightSituation;
  label: string;
  /** Standard-Preset (Belegung in WLED) */
  preset: number;
  /** Name des Standard-Presets in WLED (für die Knöpfe) */
  presetName: string;
  /** kurze Einblendung: so viele Sekunden nach dem Ereignis, danach zurück */
  flashSec?: number;
};

/** In Vorrang-Reihenfolge (oben = wichtiger). Von Hand gewählt geht immer vor. */
export const LIGHT_SITUATIONS: readonly LightSituationInfo[] = [
  { id: "wave", label: "🌊 La-Ola-Welle läuft", preset: 10, presetName: "La-Ola" },
  { id: "allTimeRecord", label: "🏆 Allzeit-Rekord", preset: 5, presetName: "Allzeit-Rekord", flashSec: 20 },
  { id: "advWin", label: "🗺️ Abenteuer: Sieg", preset: 8, presetName: "Sieg", flashSec: 15 },
  { id: "gameOver", label: "🗺️ Abenteuer: Game Over", preset: 9, presetName: "Game Over", flashSec: 15 },
  { id: "tournamentHighscore", label: "⭐ Turnier-Highscore", preset: 4, presetName: "Turnier-Highscore", flashSec: 12 },
  { id: "winner", label: "🥇 Turnier beendet (10 Min.)", preset: 6, presetName: "Turniersieger" },
  { id: "timerEnd", label: "⏱️ Timer abgelaufen", preset: 13, presetName: "Zeit abgelaufen", flashSec: 10 },
  { id: "timerRed", label: "⏱️ Timer: letzte Minute", preset: 3, presetName: "Letzte Minute" },
  { id: "timerOrange", label: "⏱️ Timer: ab Halbzeit", preset: 12, presetName: "Timer orange" },
  { id: "timerGreen", label: "⏱️ Timer: 1. Hälfte", preset: 11, presetName: "Timer grün" },
  { id: "boss", label: "🗺️ Abenteuer: Boss-Kampf", preset: 7, presetName: "Boss" },
  { id: "tournament", label: "🎮 Turnier läuft", preset: 2, presetName: "Turnier läuft" },
  { id: "idle", label: "💤 Kein Turnier", preset: 1, presetName: "Ruhe" },
];

export const LIGHT_MAX_PRESET = 250;
/** Vorlauf: vorhersehbare Wechsel (Timer, La-Ola) so viele Sekunden früher schalten (Brücke + WLED brauchen etwas) */
export const LIGHT_DEFAULT_LEAD_SEC = 3;
export const LIGHT_MAX_LEAD_SEC = 15;

export type LightManual = {
  preset: number;
  /** bis wann (ms seit 1970); null = fest, bis "Automatik" */
  until: number | null;
};

export type LightSettings = {
  /** Situation → Preset (null = Situation aus, dann gilt die nächste) */
  map: Record<LightSituation, number | null>;
  manual: LightManual | null;
  /** eigene Namen für Preset-Nummern (Knöpfe im Admin) */
  names: Record<string, string>;
  /** Vorlauf in Sekunden für vorhersehbare Wechsel (Timer-Farben, Timer abgelaufen, La-Ola) */
  leadSec: number;
};

export const LIGHT_KEY = (locationKey: string) => `light:${locationKey}`;
/** interner Merkzettel (bisherige Turnier-Highscores je Flipper) */
export const LIGHT_STATE_KEY = (locationKey: string) => `light_state:${locationKey}`;
/** interner Merkzettel: Ende des letzten Round-the-Pinball-Timers (die App löscht den Timer kurz nach Ablauf) */
export const LIGHT_TIMER_KEY = (locationKey: string) => `light_timer:${locationKey}`;

/** Vorlauf prüfen (fehlend/ungültig → Standard) */
export function normalizeLeadSec(v: unknown): number {
  if (v === null || v === undefined || v === "") return LIGHT_DEFAULT_LEAD_SEC;
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(LIGHT_MAX_LEAD_SEC, Math.max(0, n)) : LIGHT_DEFAULT_LEAD_SEC;
}

function presetOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 1 && n <= LIGHT_MAX_PRESET ? n : null;
}

export function defaultLightMap(): Record<LightSituation, number | null> {
  return Object.fromEntries(LIGHT_SITUATIONS.map((s) => [s.id, s.preset])) as Record<LightSituation, number | null>;
}

/** gespeicherte Einstellungen prüfen (fehlend/ungültig → Standard) */
export function normalizeLightSettings(raw: unknown): LightSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const map = defaultLightMap();
  const rm = (r.map && typeof r.map === "object" ? r.map : {}) as Record<string, unknown>;
  for (const s of LIGHT_SITUATIONS) {
    if (s.id in rm) map[s.id] = presetOrNull(rm[s.id]);
  }
  let manual: LightManual | null = null;
  const m = (r.manual && typeof r.manual === "object" ? r.manual : null) as Record<string, unknown> | null;
  const mp = m ? presetOrNull(m.preset) : null;
  if (m && mp != null) {
    const until = m.until == null ? null : Number(m.until);
    manual = { preset: mp, until: until != null && Number.isFinite(until) ? until : null };
  }
  const names: Record<string, string> = {};
  const rn = (r.names && typeof r.names === "object" ? r.names : {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(rn)) {
    const n = presetOrNull(k);
    const t = String(v ?? "").trim().slice(0, 30);
    if (n != null && t) names[String(n)] = t;
  }
  return { map, manual, names, leadSec: normalizeLeadSec(r.leadSec) };
}

/** Name einer Preset-Nummer (eigener Name, sonst Standard-Name aus der Tabelle) */
export function lightPresetName(settings: LightSettings, preset: number): string {
  return settings.names[String(preset)] ?? LIGHT_SITUATIONS.find((s) => s.preset === preset)?.presetName ?? `Preset ${preset}`;
}

/** Alles, was der Server über die Lage weiß */
export type LightFacts = {
  /** ein Turnier läuft (gemerkt/neuestes offenes) */
  tournament: boolean;
  /** Turnier gerade beendet (≤ 10 Min.) */
  finishedRecently: boolean;
  /** Round the Pinball: Timer des aktuellen Durchgangs */
  timer: { state: string | null; endAt: number | null; remainingMs: number | null; totalMs: number } | null;
  /** Round the Pinball: Ende des laufenden bzw. gerade abgelaufenen Timers (ms) – für "Timer abgelaufen" */
  timerEndAt: number | null;
  /** Abenteuer: gerade Kampf gegen einen Boss */
  boss: boolean;
  /** frische Ereignisse (Zeitpunkt in ms) */
  events: { situation: "allTimeRecord" | "tournamentHighscore" | "advWin" | "gameOver"; at: number }[];
  /** La-Ola läuft gerade (von, bis in ms) */
  wave: { from: number; to: number } | null;
};

export type LightDecision = {
  preset: number | null;
  situation: LightSituation | "manual" | null;
  /** von Hand: bis wann (null = fest) */
  manualUntil?: number | null;
};

/** Timer-Phase: grün bis Halbzeit, orange ab Halbzeit, rot in der letzten Minute (wie Zeitbalken in Admin/Display) */
export function timerSituation(timer: LightFacts["timer"], now: number): "timerGreen" | "timerOrange" | "timerRed" | null {
  if (!timer) return null;
  if (timer.state === "prestart") return "timerGreen";
  let left: number | null = null;
  if (timer.state === "running" && timer.endAt != null) left = timer.endAt - now;
  else if (timer.state === "paused" && timer.remainingMs != null) left = timer.remainingMs;
  if (left == null || left <= 0) return null;
  if (left <= 60_000) return "timerRed";
  if (timer.totalMs > 0 && left <= timer.totalMs / 2) return "timerOrange";
  return "timerGreen";
}

/** Welche Situationen gerade zutreffen (in Vorrang-Reihenfolge wie LIGHT_SITUATIONS).
 *  leadMs = Vorlauf: vorhersehbare Wechsel (La-Ola, Timer) werden so viel früher erkannt. */
export function activeSituations(facts: LightFacts, now: number, leadMs = 0): Set<LightSituation> {
  const on = new Set<LightSituation>();
  const ahead = now + Math.max(0, leadMs);
  if (facts.wave && ahead >= facts.wave.from && ahead <= facts.wave.to) on.add("wave");
  for (const e of facts.events) {
    const sec = LIGHT_SITUATIONS.find((s) => s.id === e.situation)?.flashSec ?? 10;
    if (now >= e.at && now - e.at <= sec * 1000) on.add(e.situation);
  }
  if (facts.finishedRecently) on.add("winner");
  if (facts.timerEndAt != null) {
    const sec = LIGHT_SITUATIONS.find((s) => s.id === "timerEnd")?.flashSec ?? 10;
    if (ahead >= facts.timerEndAt && ahead - facts.timerEndAt <= sec * 1000) on.add("timerEnd");
  }
  const ts = timerSituation(facts.timer, ahead);
  if (ts) on.add(ts);
  if (facts.boss) on.add("boss");
  if (facts.tournament) on.add("tournament");
  on.add("idle");
  return on;
}

export function decideLight(settings: LightSettings, facts: LightFacts, now: number): LightDecision {
  const m = settings.manual;
  if (m && (m.until == null || m.until > now)) return { preset: m.preset, situation: "manual", manualUntil: m.until };
  const on = activeSituations(facts, now, settings.leadSec * 1000);
  for (const s of LIGHT_SITUATIONS) {
    if (!on.has(s.id)) continue;
    const p = settings.map[s.id];
    if (p != null) return { preset: p, situation: s.id };
  }
  return { preset: null, situation: null };
}

/** neue Turnier-Highscores erkennen: bisherige Bestwerte je Flipper vs. jetzt (gleiches Turnier) */
export function newTournamentBest(
  prev: { code: string | null; bests: Record<string, number> } | null,
  code: string | null,
  bests: Record<string, number>
): boolean {
  if (!prev || !code || prev.code !== code) return false;
  return Object.entries(bests).some(([k, v]) => prev.bests[k] != null && v > prev.bests[k]) ||
    Object.keys(bests).some((k) => prev.bests[k] == null && Object.keys(prev.bests).length > 0);
}
