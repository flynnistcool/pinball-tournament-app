"use client";

// 📺 Infobildschirm für ein laufendes Turnier (öffentlich, ohne Login – liegt unter /s).
// Aufruf: /s/<CODE>/tv  → auf zweitem PC/TV im Vollbild (F11) anzeigen.
//
// Aufbau: gemeinsamer Rahmen (Kopfzeile, Auto-Refresh, Einpassen) + modus-spezifische Ansicht.
// - rotation ("Round the Pinball"): Tabelle Spieler × Flipper inkl. vorläufigem Stand
// - alle anderen Modi: vorerst nur Leaderboard (eigene Ansichten können später ergänzt werden)
//
// Punkte kommen aus lib/points.ts – identisch zum Live-Leaderboard im Admin.

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { computeFinalMarks, FINAL_MARK_TITLES, type FinalMark, type FinalMarkStyle } from "@/lib/finalMark"; // 🏆 Super-Finale (Top 4)
import { applyFinalMarkStyle, useFinalMarkStyle } from "@/components/useFinalMarkStyle";
import { matchPoints, computeProvisionalRotationPoints } from "@/lib/points";
import { calcRoundsPerCycle, mainRoundBars, type MainRoundBar } from "@/lib/roundProgress";
import FlawlessCelebration from "@/components/FlawlessCelebration";
import { useFeedSync } from "@/components/useFeedSync";
import FeedPopups from "@/components/FeedPopups";
import EloChangePopup from "@/components/EloChangePopup"; // 📈 Elo-Popup nach Runde / Finale-Spiel
import FinalStageTv, { finalHasLive, finalTableLabel, type FinalTvView } from "@/components/FinalStageTv"; // 🏆 neues Finale
import { useFinalStageData } from "@/components/useFinalStageData";
import { RoundPointsBars } from "@/components/charts";
import { computeFinalRanking } from "@/lib/finals";
// @ts-ignore -- @types/react-dom ist im Projekt nicht installiert
import { flushSync } from "react-dom";
import { buildRaceData, type RaceData } from "@/lib/raceChart";
import RaceChart, { type RacePlayer } from "@/components/RaceChart";
import { PointsSystemTvChips } from "@/components/PointsSystemInfo";
import KeepAwake from "@/components/KeepAwake";
import PlayerCardsTv from "@/components/PlayerCardsTv";
import ArcadeTower, { arcadeViewOf as tvArcadeViewOf } from "@/components/ArcadeTower";
import { AdventureTv } from "@/components/AdventurePublicView";
import ArcadeOverlay, { useArcadeMoment } from "@/components/ArcadeOverlay";
import { arcadeModeDef as tvArcadeModeDef } from "@/lib/arcade";
import ScoreBalanceTv from "@/components/ScoreBalanceTv";
import BalanceBadgesTv from "@/components/BalanceBadgesTv";
import RecordCelebration from "@/components/RecordCelebration";
import StreakFire from "@/components/StreakFire";
import RivalryBadge, { RivalryBar, rtpRefreshKey, useRivalryData, useRivalryDataShared } from "@/components/RivalryBadge";
import { liveMachineSigFromData } from "@/lib/titleDefender";
import { DefenderBadge, LastWinnerBadge } from "@/components/TitleDefender";
import { RivalryEventTv, useRivalryEvents } from "@/components/RivalryEvents";
import LiveTicker from "@/components/LiveTicker";
import RoundSplash from "@/components/RoundSplash";
import { ADVENTURE_FEED_KINDS } from "@/lib/adventureFeed";
import { DisplayDeviceProvider, useBadgeOn } from "@/components/DisplayDevice";
import { notifSetting } from "@/lib/notifications";
import { playSoundById } from "@/lib/playSound";
import { useNotificationSettings } from "@/components/useNotificationSettings";
import { bestInsightForMatch, type RivalryInsight } from "@/lib/rivalryInsights";
import { computeStreaks, streakMode, type StreakMode } from "@/lib/winStreaks";
import { useMachineRecords } from "@/components/MatchRecordsLine";
import { liveEntriesFrom, machineKey, personalKey } from "@/lib/recordWatch";
import { useBalanceRefs as useBalanceRefsFav } from "@/components/useBalanceRefs";
import { favScoreFields, todayFormByPlayer } from "@/lib/scoreWeight";
import { OddsChip, useOddsMode, useTournamentOdds, type OddsResult } from "@/components/TournamentOdds";
import { bottomIds, topIds } from "@/lib/matchInsights";
import { levelText } from "@/lib/scoreForm";
import BotEloBadge from "@/components/BotEloBadge";
import IfpaBadge, { ifpaRankOf } from "@/components/IfpaBadge";
import { effectiveExtraball } from "@/lib/botRules";
import { chanceShortTitle, favoriteBreakdown, favoriteTitle, h2hFromPairMachine, pickFavorite } from "@/lib/favorite";
import { formatLabel as formatLabelLib } from "@/lib/formatLabel";
import { getChanceSnapshot, saveChanceSnapshot } from "@/lib/chanceSnapshots";
import ChanceChip, { chanceTone } from "@/components/ChanceChip";
import PlayerQrWall, { loadPlayerLinks, type QrWallPlayer } from "@/components/PlayerQrWall";
import { rotationActiveMap, rotationBlocksFrom, rotationProgress } from "@/lib/rotationTurn";
import { computePauseCounts } from "@/lib/pauseCount"; // ⏭️ verpasste Durchgänge
import PauseBadge from "@/components/PauseBadge";
import RotationProgressBar from "@/components/RotationProgressBar";
import RotationTurnSplash from "@/components/RotationTurnSplash";
import { type RotationTimerState } from "@/components/RotationTimerBadge";
import TvRotationTimer from "@/components/TvRotationTimer";
import { isPremiere, personalForMachine, recordsForMachine, type ShownRecord } from "@/lib/matchRecords";
import BestScoreTvStrip, { useBestScoreLive } from "@/components/BestScoreTvStrip"; // 🏆 Best-Score
import { playingAt as bsPlayingAt } from "@/lib/bestScore"; // 🏆 Best-Score
import { rankChanges } from "@/lib/rankChange"; // ▲▼ Platz-Änderung
import RankChangeBadge from "@/components/RankChangeBadge";
import { setTournamentFinished } from "@/lib/pollSaver"; // 🏁 nach Turnierende ruhen Feed/Ticker (2 Min. Nachlauf)
import XpRankRing, { useXpRanks } from "@/components/XpRankRing"; // 🎖️ Rang-Nummer am Spieler-Symbol
import XpRankList from "@/components/XpRankList"; // 🎖️ TV-Seite „Ränge“

/** Highscore + 30-Tage-Highscore eines Flippers (null = nicht anzeigen, z. B. Timeplay/DYP) */
type RecLookup = (machineName: string) => { best: ShownRecord | null; month: ShownRecord | null } | null;
/** persönlicher Highscore eines Spielers auf einem Flipper (null = nichts anzeigen) */
type PbLookup = (
  playerId: string,
  machineName: string,
  matchId?: string
) => { before: number | null; today: number | null; premiere: boolean; avg: number | null; avgTitle: string } | null;

// Modi mit "Runden aus mehreren Matches" -> Match-Ansicht (aktuelle Runde + Archiv)
const MATCH_FORMATS = new Set(["matchplay", "swiss", "round_robin"]);
// Ansichten (Tabs) mit Auto-Wechsel; Dauer je Ansicht
type TvTab = "current" | "archive" | "table" | "podium" | "superfinal" | "series" | "race" | "players" | "balance" | "ranks" | "ticker" | "qr" | "finLive" | "finTable" | "finBoard";
const TAB_DURATION_MS: Record<TvTab, number> = {
  current: 15000, // Aktuelle Runde (laufendes Turnier: ⇄ Verlauf)
  archive: 15000, // Alle Runden
  table: 20000, // Tabelle (Rotation) / Leaderboard
  podium: 20000, // Siegerehrung
  superfinal: 20000, // 🔥 Superfinale
  series: 16000, // 📊 Turnierserie (innen: Serie ⇄ Turniername)
  race: 10000, // 📈 Verlauf (Matchplay & Co.)
  players: 30000, // 🃏 Spielerkarten (blättert innen alle 10 s)
  balance: 30000, // 📈 Bilanz (nur per Antippen, blättert innen alle 10 s)
  ranks: 30000, // 🎖️ Ränge (nur per Antippen)
  ticker: 30000, // 📣 nur der Live-Ticker, groß (nur per Antippen)
  qr: 30000, // 📱 QR-Codes (nur per Antippen, nicht im Auto-Wechsel)
  finLive: 16000, // 🏆 Finale: laufende Spiele
  finTable: 18000, // 🏆 Finale: Baum / Tabelle
  finBoard: 14000, // 🏆 Finale: Gesamtstand
};
// Nach Turnierende: Siegerehrung -> Superfinale -> Verlauf, je 10 s
const FINISHED_TAB_MS = 10000;
const TAB_LABEL: Record<TvTab, string> = {
  current: "Aktuelle Runde",
  archive: "Alle Runden",
  table: "Tabelle",
  podium: "🏆 Siegerehrung",
  superfinal: "🔥 Superfinale",
  series: "📊 Turnierserie",
  race: "📈 Verlauf",
  players: "🃏 Spieler",
  balance: "📈 Bilanz",
  ranks: "🎖️ Ränge",
  ticker: "📣 Ticker",
  qr: "📱 QR-Codes",
  finLive: "🔴 Finale live",
  finTable: "🏆 Finale",
  finBoard: "🏅 Finale-Stand",
};
const FIN_VIEW: Partial<Record<TvTab, FinalTvView>> = { finLive: "live", finTable: "table", finBoard: "board" };

const MACHINE_WR_REFRESH_MS = 60000; // Flipper-Winraten (über alle Turniere) nur 1x pro Minute laden

type MatchCardPlayer = {
  id: string;
  position: number | null;
  score: number | null;
  active: boolean; // spielt gerade (nur wenn im Match schon Scores eingetragen werden)
  // Gewinnchancen (wie in der Admin-Ansicht)
  tWin: number | null; // Turnier-Winrate in %
  mWin: number | null; // Flipper-Winrate (dieser Flipper, diese Location, alle Turniere) in %
  mCount: number; // Anzahl Matches für die Flipper-Winrate
  tTop: boolean; // höchster Wert im (laufenden) Match -> grün
  mTop: boolean;
  // wie im Admin: Siege in drei Zeilen (Turnier · Flipper · Flipper nur im Format), niedrigster Wert rot
  tWins: number;
  tPlayed: number;
  mWins: number;
  fWin: number | null; // Flipper-Winrate nur im Format des Turniers in %
  fWins: number;
  fCount: number;
  tLow: boolean;
  mLow: boolean;
  fTop: boolean;
  fLow: boolean;
  favorite: boolean; // ★ Favorit im laufenden Match (lib/favorite.ts: Siegchance)
  favoriteTitle?: string;
  /** 📈 Siegchance (0..1) im laufenden Match + Farbe + Mouseover */
  chance?: number | null;
  chanceTone?: "top" | "low" | "mid";
  chanceTitle?: string;
  /** Siegchance ist der eingefrorene Stand VOR dem Spiel (fertiges Match) → blasser, "vor dem Spiel" */
  chanceFrozen?: boolean;
  chanceWasFav?: boolean;
};
type MachineWr = { winrate: number | null; matchesPlayed: number; wins: number; matchesFormat: number; winsFormat: number };
type MatchCard = {
  matchId: string;
  machineName: string;
  machineIcon: string | null;
  finished: boolean;
  /** Formatname ohne Icon (für "Siege <Flipper> <Format>") */
  formatName: string;
  players: MatchCardPlayer[];
};
type RoundBlock = {
  roundId: string;
  number: number;
  finished: boolean;
  matches: MatchCard[];
};

// ── Weiche Übergänge zwischen den Ansichten ───────────────────────────────
// Chrome/Edge (& neuere Android-TV-Browser): echtes Überblenden alt → neu (View Transitions).
// Andere Browser: neue Ansicht blendet nur weich ein (Fallback per CSS, siehe useViewTransitionSupport).
function smoothSwitch(update: () => void) {
  const d = (typeof document !== "undefined" ? document : null) as
    | (Document & { startViewTransition?: (cb: () => void) => unknown })
    | null;
  const reduce =
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (d?.startViewTransition && !reduce && d.visibilityState === "visible") {
    try {
      d.startViewTransition(() => flushSync(update));
      return;
    } catch {
      /* Fallback unten */
    }
  }
  update();
}
/** true, wenn der Browser echtes Überblenden kann (erst nach dem Laden bekannt) */
function useViewTransitionSupport() {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => setOk(typeof document !== "undefined" && "startViewTransition" in document), []);
  return ok;
}
const TRANSITION_CSS = `
::view-transition-old(root) { animation: tvVtOut 0.6s ease both; }
::view-transition-new(root) { animation: tvVtIn 0.6s ease both; }
@keyframes tvVtOut { to { opacity: 0; transform: scale(1.015); } }
@keyframes tvVtIn { from { opacity: 0; transform: scale(0.985); } }
@keyframes tvFadeIn { from { opacity: 0; transform: scale(0.985); } to { opacity: 1; transform: none; } }
@keyframes tvLivePing { 0% { transform: scale(1); opacity: 0.75; } 75%, 100% { transform: scale(2.2); opacity: 0; } }
.tv-recfade { animation: tvFadeIn 0.5s ease both; }
`;

const REFRESH_MS = 5000;
const FIT_PAD = 20; // Rand um den Inhalt (px)
const MIN_SCALE = 0.45; // kleiner wird es nicht (Lesbarkeit), dann wird gescrollt
const MAX_SCALE = 2; // bei wenigen Spielern darf vergrößert werden

type Player = { id: string; name: string | null; active?: boolean; profile_id?: string | null };
type Machine = { id: string; name: string | null; icon_emoji?: string | null };
type Profile = {
  id: string;
  icon?: string | null;
  color?: string | null;
  rating?: number | null;
  is_bot?: boolean | null;
  exclude_from_stats?: boolean | null;
  /** 👻/⚡ Bot-Art + Name des Spielers, dem der Bot folgt */
  bot_kind?: string | null;
  bot_owner_name?: string | null;
  /** 🌍 zwischengespeicherte IFPA-Werte (wpprRank …) */
  ifpa_data?: { wpprRank?: number | null } | null;
};
type Round = {
  id: string;
  number: number;
  format: string | null;
  status: string | null;
  elo_enabled?: boolean | null;
  created_at?: string | null;
};
type StartRating = { profile_id: string; rating_before: number | null };
type Match = { id: string; round_id: string; machine_id: string | null };
type MatchPlayer = {
  match_id: string;
  player_id: string;
  position: number | null;
  score: number | string | null;
  start_position?: number | null;
  /** 🕐 nicht angetreten (pausiert / Nachzügler) – zählt als erledigt */
  absent?: boolean | null;
};
type PublicTournament = {
  /** ⏱️ Round the Pinball: Timer-Stand vom Admin-iPad */
  rotation_timer?: RotationTimerState | null;
  /** Sprache der Ansagen ("en" | "de") */
  speech_lang?: string;
  /** Server-Uhr beim Laden (Abgleich der Restzeit) */
  server_now?: number;
  tournament?: {
    name?: string | null;
    code?: string | null;
    format?: string | null;
    status?: string | null;
    match_size?: number | null;
    category?: string | null;
    extraball?: boolean | null;
  };
  players?: Player[];
  profiles?: Profile[];
  start_ratings?: StartRating[];
  final?: {
    status: string | null;
    target_points: number | null;
    players: { player_id: string; seed: number; start_points: number; points: number }[];
  } | null;
  machines?: Machine[];
  rounds?: Round[];
  matches?: Match[];
  match_players?: MatchPlayer[];
  error?: string;
};

type Cell = { place: number; score: number | null; provisional: boolean };
type Column = {
  matchId: string;
  roundNo: number;
  machineName: string;
  machineIcon: string | null;
  finished: boolean;
  activePlayerId: string | null; // spielt gerade an diesem Flipper
  highscore: number | null;
  holder: string;
  cells: Record<string, Cell>;
  /** 🧱 nachgelegte Runden: Block (1, 2, …); 0 = nur ein Block */
  block: number;
};
type Row = {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  real: number;
  extra: number;
  total: number;
  /** 🧱 nachgelegte Runden: Punkte je Block (nur bei mehreren Blöcken) */
  blockPts?: { real: number; total: number }[];
  place: number;
  eloStart: number | null; // Elo vor dem Turnier (tournament_ratings)
  eloNow: number | null; // aktuelle Elo im Profil (wird nach jeder fertigen Runde neu berechnet)
  isBot?: boolean; // 🤖 KI-Bot (feste Elo)
  botKind?: string | null; // 👻/⚡ Bot-Art
  botOwner?: string | null; // Spieler, dem der Ghost-/Form-Bot folgt
  placeholder?: boolean; // 🚫 Platzhalter / Ghost: blass, ohne Platz, nach Turnierende ausgeblendet
  ifpaData?: { wpprRank?: number | null } | null; // 🌍 IFPA-Weltrang
  tp?: number | null; // Turnierpunkte heute (erst nach "Turnier beenden"), inkl. Superfinale-Bonus
  tpBonus?: number; // davon Superfinale-Bonus (für "+6 TP +2 🔥")
  streak?: number; // 🔥 Serie (nur laufendes Turnier, siehe lib/winStreaks.ts)
  streakMode?: StreakMode;
  pauses?: number; // ⏭️ verpasste Durchgänge (Round the Pinball)
  rankDelta?: number; // ▲▼ Plätze seit der letzten fertigen Runde / dem letzten fertigen Durchgang
};

// Turnierserie (gleiche Kategorie) – aus /api/public/series
type SeriesRow = {
  profileId: string | null;
  name: string;
  color: string | null;
  icon: string | null;
  tournamentsPlayed: number;
  firstPlaces: number;
  tournamentPoints: number;
};
type SeriesData = {
  category: string;
  rows: SeriesRow[];
  name?: string; // Turniername
  nameRows?: SeriesRow[]; // alle beendeten Turniere mit exakt gleichem Namen
  today: {
    playerId: string;
    profileId: string | null;
    tournamentPoints: number; // inkl. Superfinale-Bonus
    finalRank: number | null;
    superFinalBonus?: number;
  }[];
};
const SERIES_REFRESH_MS = 30000;

const scoreFmt = new Intl.NumberFormat("de-DE");

function toScore(v: number | string | null | undefined): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function initials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

// Farben für Platz 1–3 (Gold, Silber, Bronze)
const PODIUM = {
  1: { badge: "bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow-[0_0_14px_rgba(251,191,36,0.55)]", row: "from-amber-400/15", bar: "bg-amber-400" },
  2: { badge: "bg-gradient-to-b from-slate-100 to-slate-400 text-slate-900 shadow-[0_0_10px_rgba(226,232,240,0.35)]", row: "from-slate-300/15", bar: "bg-slate-300" }, // Verlauf so deutlich wie Gold (Nutzer 2026-12-12)
  3: { badge: "bg-gradient-to-b from-orange-300 to-orange-600 text-orange-950 shadow-[0_0_10px_rgba(251,146,60,0.4)]", row: "from-orange-400/15", bar: "bg-orange-400" },
} as const;

function podium(place: number) {
  return place === 1 || place === 2 || place === 3 ? PODIUM[place] : null;
}

const FORMAT_LABEL: Record<string, string> = {
  rotation: "Round the Pinball",
  best_score: "🏆 Best-Score",
  matchplay: "Matchplay",
  timeplay: "Timeplay",
  swiss: "Swiss",
  round_robin: "Round Robin",
  dyp_round_robin: "DYP Round Robin",
  elimination: "Elimination",
};

// 🏷️ Geräte-Kennung für dauerhafte Anzeigen (🔔 Meldungen & Sounds)
export default function TournamentTvPage(props: { params: { code: string } }) {
  return (
    <DisplayDeviceProvider device="tv">
      <TournamentTvPageInner {...props} />
    </DisplayDeviceProvider>
  );
}

function TournamentTvPageInner({ params }: { params: { code: string } }) {
  const code = String(params?.code ?? "").toUpperCase();

  const [data, setData] = useState<PublicTournament | null>(null);
  const [error, setError] = useState<string>("");
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const res = await fetch(`/api/public/tournament?code=${encodeURIComponent(code)}&_ts=${Date.now()}`, {
          cache: "no-store",
        });
        const j: PublicTournament = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setError(j?.error ?? "Turnier konnte nicht geladen werden");
          return;
        }
        setError("");
        setData(j);
        applyFinalMarkStyle((j as { final_mark_style?: unknown }).final_mark_style); // 🏆 Admin-Schalter sofort übernehmen
        setUpdatedAt(new Date());
        // 🏁 Turnier beendet → nichts ändert sich mehr: Abfragen stoppen (spart Server-Rechenzeit)
        //    Feed, Ticker und Ticker-Nachrechnen hören nach 2 Min. Nachlauf ebenfalls auf (lib/pollSaver)
        setTournamentFinished(j?.tournament?.status === "finished");
        if (j?.tournament?.status === "finished") {
          done = true;
          clearInterval(t);
        }
      } catch {
        if (!cancelled) setError("Keine Verbindung – neuer Versuch in wenigen Sekunden …");
      }
    }

    // 💤 Tab im Hintergrund / Bildschirm aus → keine Abfragen; beim Zurückkommen sofort laden
    let done = false;
    const visible = () => document.visibilityState === "visible";
    load();
    const t = setInterval(() => {
      if (!done && visible()) load();
    }, REFRESH_MS);
    const onVis = () => {
      if (!done && visible()) load();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [code]);

  const format = String(data?.tournament?.format ?? "");
  const isRotation = format === "rotation";
  // 🏆 Best-Score: gleiche Tabelle (Spieler × Flipper) wie Round the Pinball, "dran" = wer gerade spielt
  const isBestScore = format === "best_score";
  const bsLive = useBestScoreLive(params.code ? String(params.code).toUpperCase() : "", isBestScore);
  const isFinished = data?.tournament?.status === "finished";
  // 🃏 Spielerkarten im Auto-Wechsel:
  // - preStart: Turnier läuft, aber noch keine Runde → Karten sind die einzige Ansicht
  // - betweenRounds: alle bisherigen Matches haben Plätze, nächste Runde noch nicht gestartet
  const preStart = !!data && !isFinished && (data?.rounds?.length ?? 0) === 0;
  const betweenRounds = useMemo(() => {
    if (!data || isFinished || !(data.rounds?.length ?? 0)) return false;
    const mps = data.match_players ?? [];
    return mps.length > 0 && mps.every((mp) => mp.position != null && Number(mp.position) > 0);
  }, [data, isFinished]);

  const view = useMemo(() => {
    const players = data?.players ?? [];
    const profiles = data?.profiles ?? [];
    const machines = data?.machines ?? [];
    const rounds = data?.rounds ?? [];
    const matches = data?.matches ?? [];
    const mps = data?.match_players ?? [];

    const profileById: Record<string, Profile> = {};
    for (const p of profiles) profileById[p.id] = p;
    const startEloByProfile: Record<string, number> = {};
    for (const sr of data?.start_ratings ?? []) {
      const v = Number(sr.rating_before);
      if (sr.profile_id && Number.isFinite(v)) startEloByProfile[sr.profile_id] = v;
    }
    // Elo im Turnier an? (Schalter gilt fürs ganze Turnier; ohne Runden: an)
    const eloOn = rounds.length === 0 || rounds.some((r) => r.elo_enabled !== false);
    const playerName: Record<string, string> = {};
    for (const p of players) playerName[p.id] = String(p.name ?? "?");
    const machineById: Record<string, Machine> = {};
    for (const m of machines) machineById[m.id] = m;
    const roundById: Record<string, Round> = {};
    for (const r of rounds) roundById[r.id] = r;

    const mpsByMatch: Record<string, MatchPlayer[]> = {};
    for (const mp of mps) (mpsByMatch[mp.match_id] ||= []).push(mp);

    // Echte Punkte (wie /api/stats): jede gesetzte Position zählt
    const real: Record<string, number> = {};
    for (const m of matches) {
      const list = mpsByMatch[m.id] ?? [];
      const fmt = roundById[m.round_id]?.format ?? null;
      for (const mp of list) {
        if (mp.position == null) continue;
        real[mp.player_id] = (real[mp.player_id] ?? 0) + matchPoints(mp.position, list.length, fmt);
      }
    }

    // Vorläufige Zusatzpunkte (nur Rotation)
    const extra = isRotation ? computeProvisionalRotationPoints(matches, mps) : {};

    // 🧱 nachgelegte Runden: Punkte je Block (echte + vorläufige), für die Spalten "B1", "B2" … vor der Summe
    const rotBlocks = isRotation ? rotationBlocksFrom(rounds, matches) : undefined;
    const rotBlockKeys = Array.from(new Set(Object.values(rotBlocks ?? {}))).sort();
    const blockPtsOf: Record<string, { real: number; total: number }[]> = {};
    if (rotBlocks && rotBlockKeys.length > 1) {
      rotBlockKeys.forEach((key, bi) => {
        const bMatches = matches.filter((m) => rotBlocks[m.id] === key);
        const bIds = new Set(bMatches.map((m) => m.id));
        const bExtra = computeProvisionalRotationPoints(
          bMatches,
          mps.filter((mp) => bIds.has(mp.match_id))
        );
        for (const p of players) {
          let r = 0;
          for (const m of bMatches) {
            const list = mpsByMatch[m.id] ?? [];
            const mine = list.find((x) => x.player_id === p.id);
            if (mine?.position != null)
              r += matchPoints(mine.position, list.length, roundById[m.round_id]?.format ?? null);
          }
          (blockPtsOf[p.id] ||= [])[bi] = { real: r, total: r + (bExtra[p.id] ?? 0) };
        }
      });
    }

    // ⏭️ verpasste Durchgänge (abgeschlossen, ohne Score)
    const pausesBy = isRotation ? computePauseCounts(matches.map((m) => String(m.id)), mps, rotBlocks) : {};

    // Leaderboard-Zeilen
    const rowsUnsorted = players.map((p) => {
      const prof = p.profile_id ? profileById[p.profile_id] : undefined;
      const r = real[p.id] ?? 0;
      const e = extra[p.id] ?? 0;
      return {
        id: p.id,
        name: playerName[p.id],
        icon: (prof?.icon ?? "").trim() || null,
        color: prof?.color ?? null,
        real: r,
        extra: e,
        total: r + e,
        blockPts: blockPtsOf[p.id],
        place: 0,
        eloStart: p.profile_id != null ? startEloByProfile[p.profile_id] ?? null : null,
        // beendetes Turnier: Elo am Turnierende (end_ratings) statt aktueller Elo
        eloNow:
          p.profile_id != null && typeof (data as any)?.end_ratings?.[p.profile_id] === "number"
            ? Number((data as any).end_ratings[p.profile_id])
            : prof?.rating != null && Number.isFinite(Number(prof.rating))
            ? Number(prof.rating)
            : null,
        isBot: prof?.is_bot === true,
        botKind: prof?.bot_kind ?? null,
        botOwner: prof?.bot_owner_name ?? null,
        // 🚫 Platzhalter / Ghost: blass, ohne Platz (0 = "–"); nach Turnierende ausgeblendet
        placeholder: prof?.exclude_from_stats === true && prof?.is_bot !== true,
        ifpaData: prof?.is_bot ? null : prof?.ifpa_data ?? null,
        pauses: pausesBy[p.id],
      };
    });
    rowsUnsorted.sort((a, b) => b.total - a.total || b.real - a.real || a.name.localeCompare(b.name));
    const rows: Row[] = [];
    let humanIdx = 0;
    let lastHuman: Row | null = null;
    for (const r of rowsUnsorted) {
      if (r.placeholder) {
        if (!isFinished) rows.push({ ...r, place: 0 });
        continue;
      }
      // Plätze nur unter echten Spielern (Competition Ranking 1, 1, 3 …)
      humanIdx++;
      const place: number = lastHuman && lastHuman.total === r.total ? lastHuman.place : humanIdx;
      const row: Row = { ...r, place };
      rows.push(row);
      lastHuman = row;
    }
    // ▲▼ Platz-Änderung (nicht bei Best-Score – dort zählen andere Punkte)
    if (!isBestScore) {
      const deltas = rankChanges(
        { rotation: isRotation, rounds, matches, match_players: mps },
        rows.filter((r) => !r.placeholder).map((r) => ({ id: String(r.id), place: r.place }))
      );
      for (const r of rows) if (!r.placeholder && deltas[String(r.id)]) r.rankDelta = deltas[String(r.id)];
    }

    // Spalten pro Flipper (Rotation + Best-Score), sortiert nach Rundennummer
    const columns: Column[] = [];
    if (isRotation || isBestScore) {
      const rotationActive: Record<string, string | null> = isRotation
        ? rotationActiveMap(
            matches.map((m) => m.id),
            mps,
            undefined,
            rotBlocks // 🧱 blau nur im ersten noch nicht fertigen Block
          )
        : Object.fromEntries(matches.map((m) => [m.id, bsLive ? bsPlayingAt(bsLive.games, m.id)?.player_id ?? null : null]));
      const sorted = [...matches].sort(
        (a, b) => (roundById[a.round_id]?.number ?? 0) - (roundById[b.round_id]?.number ?? 0)
      );
      // 🧱 nachgelegte Runden: Block je Flipper-Spalte (0 = nur ein Block)
      const blockOf = rotationBlocksFrom(data?.rounds, matches);
      const blockKeys = Array.from(new Set(Object.values(blockOf ?? {}))).sort();
      for (const m of sorted) {
        const list = mpsByMatch[m.id] ?? [];
        const scored = list
          .map((mp) => ({ mp, s: toScore(mp.score) }))
          .filter((x): x is { mp: MatchPlayer; s: number } => x.s != null)
          .sort((a, b) => b.s - a.s);

        // Virtueller Platz nach Score (gleicher Score = gleicher Platz)
        const virtualPlace: Record<string, number> = {};
        let place = 0;
        let prevScore: number | null = null;
        scored.forEach((x, i) => {
          if (prevScore === null || x.s < prevScore) place = i + 1;
          prevScore = x.s;
          virtualPlace[x.mp.player_id] = place;
        });

        const cells: Record<string, Cell> = {};
        for (const mp of list) {
          const s = toScore(mp.score);
          if (mp.position != null) {
            cells[mp.player_id] = { place: mp.position, score: s, provisional: false };
          } else if (s != null) {
            cells[mp.player_id] = { place: virtualPlace[mp.player_id], score: s, provisional: true };
          }
        }

        const highscore = scored.length ? scored[0].s : null;
        const holder = scored
          .filter((x) => x.s === highscore)
          .map((x) => playerName[x.mp.player_id] ?? "?")
          .join(" & ");
        const machine = m.machine_id ? machineById[m.machine_id] : undefined;

        // Aktiver Spieler = Wellen-Regel (lib/rotationTurn.ts), wie im Admin-Bereich
        const activePlayerId =
          data?.tournament?.status === "finished" ? null : rotationActive[m.id] ?? null;

        columns.push({
          matchId: m.id,
          roundNo: roundById[m.round_id]?.number ?? 0,
          machineName: String(machine?.name ?? "—"),
          machineIcon: (machine?.icon_emoji ?? "").trim() || null,
          // fertig = jemand hat gespielt und alle haben einen Platz oder sind "nicht angetreten" (wie set-position)
          finished: list.some((x) => x.position != null) && list.every((x) => x.position != null || x.absent === true),
          activePlayerId,
          highscore,
          holder,
          cells,
          block: blockOf ? blockKeys.indexOf(blockOf[m.id] ?? "") + 1 : 0,
        });
      }
      // 🧱 Jeder Block steht für sich: Turnier-Highscore je Spalte (gleicher Flipper in Block 2 beginnt neu)
    }

    return { rows, columns, eloOn };
  }, [data, isRotation, isBestScore, bsLive]);

  const tournamentName = data?.tournament?.name ?? "Turnier";
  // 🔵 Round the Pinball: Durchgang X / Y
  const rotProgress = useMemo(
    () =>
      isRotation && data
        ? rotationProgress(
            (data.matches ?? []).map((m) => m.id),
            data.match_players ?? [],
            undefined,
            rotationBlocksFrom(data.rounds, data.matches) // 🧱 nachgelegte Runden: weiterzählen
          )
        : null,
    [data, isRotation]
  );
  const isMatchFormat = MATCH_FORMATS.has(format);

  // Turnierserie (gleiche Kategorie) + Turnierpunkte von heute
  const [series, setSeries] = useState<SeriesData | null>(null);
  useEffect(() => {
    // 🏁 nach Turnierende lädt der Effekt darunter einmal neu, danach keine Abfragen mehr
    if (isFinished) return;
    let cancelled = false;
    async function loadSeries() {
      try {
        const res = await fetch(`/api/public/series?code=${encodeURIComponent(code)}&_ts=${Date.now()}`, {
          cache: "no-store",
        });
        const j = await res.json().catch(() => ({}));
        if (!cancelled && res.ok) setSeries(j as SeriesData);
      } catch {
        /* nicht kritisch */
      }
    }
    loadSeries();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") loadSeries(); // 💤 Hintergrund → Pause
    }, SERIES_REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [code, isFinished]);

  // Bei Turnierende sofort neu laden (Turnierpunkte gibt es erst danach)
  useEffect(() => {
    if (!isFinished) return;
    fetch(`/api/public/series?code=${encodeURIComponent(code)}&_ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setSeries(j as SeriesData))
      .catch(() => {});
  }, [isFinished, code]);

  // Leaderboard-Zeilen + Turnierpunkte von heute (nur nach Turnierende)
  // 🔥 Siegesserien (nur laufendes Turnier, nicht Timeplay)
  const winStreaks = useMemo(
    () => (!data || isFinished ? {} : computeStreaks(data, streakMode(data.tournament?.format))),
    [data, isFinished]
  );
  const tvStreakMode = streakMode(data?.tournament?.format);

  const rowsTp: Row[] = useMemo(() => {
    if (!isFinished)
      return view.rows.map((r) => ({ ...r, streak: winStreaks[r.id] ?? 0, streakMode: tvStreakMode }));
    if (!series?.today?.length) return view.rows;
    const tpBy: Record<string, number> = {};
    const bonusBy: Record<string, number> = {};
    for (const x of series.today) {
      tpBy[x.playerId] = x.tournamentPoints;
      bonusBy[x.playerId] = x.superFinalBonus ?? 0;
    }
    return view.rows.map((r) => ({ ...r, tp: tpBy[r.id] ?? null, tpBonus: bonusBy[r.id] ?? 0 }));
  }, [view.rows, series, isFinished, winStreaks, tvStreakMode]);
  // 🎯 Chancen (Round the Pinball) – TV immer Automatik nach Spielerzahl (2–3 Sieg, 4 Podest, ab 5 Finale)
  const tvOddsMode = useOddsMode(code, view.rows.filter((r) => !r.placeholder).length, false);
  const tvOdds = useTournamentOdds({
    code,
    data: (data ?? null) as any,
    rows: view.rows.map((r) => ({ id: r.id, placeholder: r.placeholder, isBot: r.isBot, elo: r.eloStart ?? r.eloNow })),
    mode: tvOddsMode.mode,
    rotation: isRotation,
    finished: isFinished,
  });

  // Flipper-Winraten (öffentliche Schnittstelle, 1x pro Minute)
  const [machineWr, setMachineWr] = useState<Record<string, MachineWr>>({});
  useEffect(() => {
    if (!isMatchFormat) return;
    let cancelled = false;
    async function loadWr() {
      try {
        const res = await fetch(`/api/public/machine-winrates?code=${encodeURIComponent(code)}&_ts=${Date.now()}`, {
          cache: "no-store",
        });
        const j = await res.json().catch(() => ({}));
        if (cancelled || !res.ok) return;
        const map: Record<string, MachineWr> = {};
        for (const r of (j?.rows ?? []) as any[]) {
          map[`${r.profileId}__${r.machineName}`] = {
            winrate: typeof r.winrate === "number" ? r.winrate : null,
            matchesPlayed: Number(r.matchesPlayed) || 0,
            wins: Number(r.wins) || 0,
            matchesFormat: Number(r.matchesFormat) || 0,
            winsFormat: Number(r.winsFormat) || 0,
          };
        }
        setMachineWr(map);
      } catch {
        /* nicht kritisch – Anzeige ohne Flipper-Winrate */
      }
    }
    loadWr();
    // 🏁 Turnier beendet → einmal laden reicht; 💤 Hintergrund → Pause
    const t = isFinished
      ? null
      : setInterval(() => {
          if (document.visibilityState === "visible") loadWr();
        }, MACHINE_WR_REFRESH_MS);
    return () => {
      cancelled = true;
      if (t) clearInterval(t);
    };
  }, [code, isMatchFormat, isFinished]);

  // ── Match-Ansicht (Matchplay / Swiss / Round Robin) ───────────────────────
  // ★ Favorit: direkte Bilanz am Flipper (pairMachine) – geteilte Duell-Daten
  const rivFavTv = useRivalryDataShared(code, !!data);
  // 📊 Siegchance: Ø hier (frühere Turniere, geteilte Abfrage mit der Bilanz) + Form heute (aus den Scores)
  const { ref: favRefsTv, error: favRefsErrTv } = useBalanceRefsFav(code, !!data && !isFinished);
  const tvTodayForm = useMemo(() => todayFormByPlayer((data?.match_players ?? []) as any[]), [data?.match_players]);
  const matchView = useMemo(() => {
    if (!isMatchFormat) return null;
    const players = data?.players ?? [];
    const machines = data?.machines ?? [];
    const rounds = [...(data?.rounds ?? [])].sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
    const matches = data?.matches ?? [];
    const mps = data?.match_players ?? [];

    const machineById: Record<string, Machine> = {};
    for (const m of machines) machineById[m.id] = m;
    const mpsByMatch: Record<string, MatchPlayer[]> = {};
    for (const mp of mps) (mpsByMatch[mp.match_id] ||= []).push(mp);
    const profileOf: Record<string, string> = {};
    for (const p of players) if (p.profile_id) profileOf[p.id] = p.profile_id;
    const profileByIdMv: Record<string, Profile> = {};
    for (const pr of data?.profiles ?? []) profileByIdMv[pr.id] = pr;

    // Turnier-Winrate je Spieler (wie /api/stats: Siege / gewertete Matches)
    const played: Record<string, number> = {};
    const wins: Record<string, number> = {};
    for (const mp of mps) {
      if (mp.position == null) continue;
      played[mp.player_id] = (played[mp.player_id] ?? 0) + 1;
      if (mp.position === 1) wins[mp.player_id] = (wins[mp.player_id] ?? 0) + 1;
    }
    const tWinOf = (pid: string) =>
      played[pid] ? Math.round(((wins[pid] ?? 0) / played[pid]) * 1000) / 10 : 0;

    // Punkte pro Runde je Spieler (für "Verlauf" im Leaderboard, wie im Admin)
    const history: Record<string, { round: number; points: number }[]> = {};
    let roundPointsMax = 0;
    for (const r of rounds) {
      const perPlayer: Record<string, number> = {};
      for (const m of matches.filter((x) => x.round_id === r.id)) {
        const list = mpsByMatch[m.id] ?? [];
        for (const mp of list) {
          if (mp.position == null) continue;
          perPlayer[mp.player_id] =
            (perPlayer[mp.player_id] ?? 0) + matchPoints(mp.position, list.length, r.format);
        }
      }
      for (const [pid, pts] of Object.entries(perPlayer)) {
        (history[pid] ||= []).push({ round: Number(r.number) || 0, points: pts });
        if (pts > roundPointsMax) roundPointsMax = pts;
      }
    }

    const blocks: RoundBlock[] = rounds.map((r) => {
      const cards: MatchCard[] = matches
        .filter((m) => m.round_id === r.id)
        .map((m) => {
          const list = [...(mpsByMatch[m.id] ?? [])].sort(
            (a, b) => (a.start_position ?? 9999) - (b.start_position ?? 9999)
          );
          const finished = list.some((x) => x.position != null) && list.every((x) => x.position != null || x.absent === true);
          // "▶ spielt" nur, wenn in diesem Match schon Scores eingetragen werden
          const usesScores = list.some((x) => toScore(x.score) != null);
          const activeId =
            !finished && usesScores
              ? list.find((x) => toScore(x.score) == null && x.position == null)?.player_id ?? null
              : null;
          const machine = m.machine_id ? machineById[m.machine_id] : undefined;
          const machineName = String(machine?.name ?? "").trim();

          // Gewinnchancen je Spieler + Bestwerte im Match (nur im laufenden Match hervorheben)
          const base = list.map((x) => {
            const prof = profileOf[x.player_id];
            const wr = prof && machineName ? machineWr[`${prof}__${machineName}`] : undefined;
            return {
              x,
              hasProfile: !!prof,
              tWin: prof ? tWinOf(x.player_id) : null,
              mWin: wr?.winrate ?? null,
              mCount: wr?.matchesPlayed ?? 0,
              tWins: wins[x.player_id] ?? 0,
              tPlayed: played[x.player_id] ?? 0,
              mWins: wr?.wins ?? 0,
              fWin: wr && wr.matchesFormat ? Math.round((wr.winsFormat / wr.matchesFormat) * 1000) / 10 : null,
              fWins: wr?.winsFormat ?? 0,
              fCount: wr?.matchesFormat ?? 0,
            };
          });
          // niedrigster Wert dezent rot, Format-Quote grün/rot (wie im Admin; nur im laufenden Match)
          const valsOf = (k: "tWin" | "mWin" | "fWin") => Object.fromEntries(base.map((b) => [String(b.x.player_id), b[k]]));
          const tLowS = finished ? new Set<string>() : bottomIds(valsOf("tWin"));
          const mLowS = finished ? new Set<string>() : bottomIds(valsOf("mWin"));
          const fTopS = finished ? new Set<string>() : topIds(valsOf("fWin"));
          const fLowS = finished ? new Set<string>() : bottomIds(valsOf("fWin"));
          const tVals = base.map((b) => b.tWin).filter((v): v is number => v != null);
          const mVals = base.map((b) => b.mWin).filter((v): v is number => v != null);
          const maxT = tVals.length ? Math.max(...tVals) : null;
          const maxM = mVals.length ? Math.max(...mVals) : null;
          const withTop = base.map((b) => {
            const tTop = !finished && b.tWin != null && b.tWin === maxT;
            const mTop = !finished && b.mWin != null && b.mWin === maxM;
            return { ...b, tTop, mTop, greens: (tTop ? 1 : 0) + (mTop ? 1 : 0) };
          });
          // ★ Favorit: gleiche Regel wie Admin (lib/favorite.ts)
          // ★ Favorit + 📈 Siegchance (lib/favorite.ts) – gleiche Rechnung wie im Admin
          const favCands = withTop
            .filter((b) => b.hasProfile)
            .map((b) => {
              const pr = profileByIdMv[profileOf[b.x.player_id] ?? ""];
              return {
                key: String(b.x.player_id),
                pid: String(b.x.player_id),
                name: players.find((p) => p.id === b.x.player_id)?.name ?? "?",
                t: b.tWin,
                m: b.mWin,
                mCount: b.mCount,
                elo: pr?.rating != null && Number.isFinite(Number(pr.rating)) ? Number(pr.rating) : null,
                placeholder: pr?.exclude_from_stats === true,
                isBot: pr?.is_bot === true,
                ...(favScoreFields({
                  refs: favRefsTv,
                  ready: favRefsTv != null || favRefsErrTv,
                  profileId: profileOf[b.x.player_id] ?? null,
                  machineName,
                  today: tvTodayForm[String(b.x.player_id)],
                  machineNameOf: (mid) => {
                    const mm = matches.find((x) => String(x.id) === mid);
                    return mm ? machines.find((x) => x.id === mm.machine_id)?.name ?? null : null;
                  },
                }) ?? {}),
              };
            });
          const favH2h = h2hFromPairMachine(rivFavTv.pairMachine, machineName, format, formatLabelLib(format));
          const bd = finished ? null : favoriteBreakdown(favCands, { h2h: favH2h });
          const favRes = finished ? null : pickFavorite(favCands, { h2h: favH2h });
          const allChances = (bd?.rows ?? []).map((r) => r.chance);
          const untouched = list.every((x) => x.position == null && toScore(x.score) == null);
          if (bd && untouched && bd.rows.length >= 2 && rivFavTv.loaded && (favRefsTv != null || favRefsErrTv)) {
            // 🧊 Stand vor dem Match einfrieren (für den Favoritensturz am TV) – erst wenn die Duell-Bilanz geladen ist
            saveChanceSnapshot(code, String(m.id), {
              favoriteKey: bd.favoriteKey,
              chances: Object.fromEntries(bd.rows.map((r) => [String(r.cand.key), r.chance])),
            });
          }

          return {
            matchId: m.id,
            machineName: machineName || "Flipper",
            machineIcon: (machine?.icon_emoji ?? "").trim() || null,
            finished,
            formatName: formatLabelLib(format).split(" ").slice(1).join(" ") || format,
            players: withTop.map((b) => ({
              id: b.x.player_id,
              position: b.x.position,
              score: toScore(b.x.score),
              active: b.x.player_id === activeId,
              tWin: b.tWin,
              mWin: b.mWin,
              mCount: b.mCount,
              tTop: b.tTop,
              mTop: b.mTop,
              tWins: b.tWins,
              tPlayed: b.tPlayed,
              mWins: b.mWins,
              fWin: b.fWin,
              fWins: b.fWins,
              fCount: b.fCount,
              tLow: tLowS.has(String(b.x.player_id)),
              mLow: mLowS.has(String(b.x.player_id)),
              fTop: fTopS.has(String(b.x.player_id)),
              fLow: fLowS.has(String(b.x.player_id)),
              favorite: !!favRes && favRes.key === String(b.x.player_id),
              favoriteTitle: favRes && favRes.key === String(b.x.player_id) ? favoriteTitle(favRes) : undefined,
              ...(() => {
                const row = bd?.rows.find((r) => String(r.cand.key) === String(b.x.player_id));
                if (!row) {
                  // fertig: eingefrorener Stand VOR dem Spiel (wie im Admin; nur wenn dieses Gerät ihn hat)
                  const snap = finished ? getChanceSnapshot(code, String(m.id)) : null;
                  const mine = snap?.chances?.[String(b.x.player_id)];
                  if (!snap || mine == null) return { chance: null };
                  const wasFav = snap.favoriteKey === String(b.x.player_id);
                  return {
                    chance: mine,
                    chanceTone: chanceTone(Object.values(snap.chances), mine),
                    chanceTitle: `Siegchance vor dem Spiel: ${Math.round(mine * 100)} %${wasFav ? " – war ★ Favorit" : ""} (eingefrorener Stand, bevor das erste Ergebnis eingetragen wurde)`,
                    chanceFrozen: true,
                    chanceWasFav: wasFav,
                  };
                }
                return {
                  chance: row.chance,
                  chanceTone: chanceTone(allChances, row.chance),
                  chanceTitle: chanceShortTitle(row, bd?.favoriteKey === String(b.x.player_id)),
                };
              })(),
            })),
          };
        });
      return {
        roundId: r.id,
        number: Number(r.number) || 0,
        finished: String(r.status ?? "").toLowerCase() === "finished",
        matches: cards,
      };
    });

    const current = blocks.length ? blocks[blocks.length - 1] : null;

    // Aussetzer der aktuellen Runde: aktive Spieler, die in keinem Match stehen
    const inCurrent = new Set<string>();
    for (const c of current?.matches ?? []) for (const p of c.players) inCurrent.add(p.id);
    const sitOut = current
      ? players.filter((p) => p.active !== false && !inCurrent.has(p.id)).map((p) => p.id)
      : [];

    const perCycle = calcRoundsPerCycle(format, data?.tournament?.match_size ?? null, players.length);
    const bars = mainRoundBars(rounds, perCycle);

    return {
      current,
      archive: blocks.slice().reverse(), // neueste zuerst
      sitOut,
      perCycle,
      bars,
      matchSize: Math.max(2, Number(data?.tournament?.match_size ?? 2) || 2),
      playersCount: players.length,
      history,
      roundPointsMax,
    };
  }, [data, isMatchFormat, format, machineWr, rivFavTv, code, favRefsTv, favRefsErrTv, tvTodayForm]);

  // ── 🏆 neues Finale (final_stages): Daten nur, wenn es eins gibt ─────────────
  const finStage = useFinalStageData(code, (data as { final_stage?: { id: string; kind: string; status: string } | null } | null)?.final_stage);
  const finHasLive = finalHasLive(finStage);

  // ── Superfinale (nur wenn wirklich gespielt + abgeschlossen) ────────────────
  const superFinal = useMemo(() => {
    const f = data?.final;
    if (!f || f.status !== "finished" || !f.players?.length) return null;
    const target = Number(f.target_points ?? 0);
    const players = f.players.map((p) => ({
      playerId: p.player_id,
      name: "",
      seed: Number(p.seed) || 0,
      startPoints: Number(p.start_points) || 0,
      points: Number(p.points) || 0,
    }));
    const champion = players.find((p) => target > 0 && p.points >= target);
    // gleiche Logik wie Admin (lib/finals.ts)
    return computeFinalRanking({
      players,
      targetPoints: target,
      championId: champion?.playerId ?? null,
      finished: true,
    });
  }, [data]);

  // ── 🔥 Superfinale läuft gerade (noch nicht beendet) → ersetzt "Aktuelle Runde" ──
  const liveFinal: LiveFinal | null = useMemo(() => {
    const f = data?.final;
    if (!f || f.status === "finished" || !f.players?.length) return null;
    return {
      target: Number(f.target_points ?? 0) || 4,
      players: f.players
        .map((p) => ({
          playerId: String(p.player_id),
          seed: Number(p.seed) || 0,
          startPoints: Number(p.start_points) || 0,
          points: Number(p.points) || 0,
        }))
        .sort((a, b) => a.seed - b.seed),
    };
  }, [data]);

  // ── Ansichten (Tabs) je nach Modus + Turnierstatus ─────────────────────────
  // laufend:  Matchplay & Co: Aktuelle Runde ⇄ Alle Runden
  // beendet:  Siegerehrung ⇄ Alle Runden / Tabelle (⇄ 🔥 Superfinale, falls gespielt)
  const hasArchive = (matchView?.archive.length ?? 0) > 1;
  // Turnierserie anzeigen, sobald es Daten gibt (Serie oder heutige Turnierpunkte)
  const hasToday = isFinished && (series?.today?.length ?? 0) > 0;
  const hasSeries = (series?.rows?.length ?? 0) > 0 || (series?.nameRows?.length ?? 0) > 0 || hasToday;
  // beide inneren Reiter (Serie + Turniername) vorhanden → nach Turnierende doppelt so lange zeigen
  const seriesHasBoth = !!series?.category && !!series?.name;

  // ⚔️ Gegner-Duell-Hinweise (einmal pro Runde laden; nicht bei Round the Pinball/Timeplay/DYP)
  const rivalryOn = !!data && !isFinished && !["rotation", "timeplay", "dyp_round_robin"].includes(format);
  const rtpRivalryOn = !!data && !isFinished && format === "rotation";
  const rivData = useRivalryData(
    code,
    `${rtpRivalryOn ? rtpRefreshKey(data as any) : String(data?.rounds?.length ?? 0)}|${liveMachineSigFromData(data as any)}`,
    rivalryOn || rtpRivalryOn
  );
  const rivalry = rivData.insights;
  // 🛡️ Titelverteidiger je laufendem Match – nur wenn für die aktuellen Flipper gerechnet (sonst nach Flipper-Wechsel falsch)
  const tvFresh = rivData.defendersSig != null && rivData.defendersSig === liveMachineSigFromData(data as any);
  const tvDefenders = tvFresh ? rivData.defenders : {};
  // 🏅 Letzter Sieger (gleiche Besetzung, egal welcher Flipper)
  const tvLastWinners = tvFresh ? rivData.lastWinners : {};
  // 📡 Ticker über den Server (falls eingeschaltet): der TV klopft regelmäßig an
  useFeedSync(code, { rotation: format === "rotation", active: !!data });
  // 🎉 Gegner-Ereignisse nach Matches: groß in der Mitte
  const rivEvents = useRivalryEvents({
    matchPlayers: data?.match_players,
    pairs: rivData.pairs,
    enabled: rivalryOn || rtpRivalryOn,
    rotation: format === "rotation", // Round the Pinball: Duell je Flipper
  });

  // 📈 Verlauf ("Rennen"): kumulierte Rundenpunkte je Spieler (Rotation inkl. vorläufiger Punkte)
  const raceData: RaceData = useMemo(
    () =>
      buildRaceData(
        (data?.players ?? []).map((p) => p.id),
        data?.rounds ?? [],
        data?.matches ?? [],
        data?.match_players ?? [],
        isRotation
      ),
    [data, isRotation]
  );
  const hasRace = raceData.rounds.length > 0;
  const racePlayers: RacePlayer[] = useMemo(
    () =>
      view.rows.map((r) => ({
        id: r.id,
        name: r.name,
        icon: r.icon,
        color: r.color,
        ...(r.isBot ? { botElo: r.eloNow ?? r.eloStart } : {}), // 🤖
      })),
    [view.rows]
  );
  // Rotation: Flippername unter der Rundennummer
  const raceRoundLabels: Record<number, string> | undefined = useMemo(() => {
    if (!isRotation) return undefined;
    const out: Record<number, string> = {};
    for (const c of view.columns) if (!out[c.roundNo]) out[c.roundNo] = c.machineName;
    return out;
  }, [isRotation, view.columns]);
  // 🎰 Round the Pinball: im Verlauf das Flipper-Icon statt "R1, R2 …" (wie im Tabellenkopf)
  const raceRoundIcons: Record<number, string> | undefined = useMemo(() => {
    if (!isRotation) return undefined;
    const out: Record<number, string> = {};
    for (const c of view.columns) if (!out[c.roundNo]) out[c.roundNo] = c.machineIcon ?? initials(c.machineName);
    return out;
  }, [isRotation, view.columns]);
  // 🏆 Flipper-Rekorde (beendete Turniere der Location) + Scores dieses Turniers
  // beendetes Turnier: nichts laden, nichts zeigen
  const machineRecords = useMachineRecords(
    code,
    !!data && !isFinished,
    (data?.players ?? []).map((p) => (p.profile_id ? String(p.profile_id) : null)) // später hinzugefügte → neu laden
  );
  const liveRecordEntries = useMemo(() => (data && !isFinished ? liveEntriesFrom(data) : []), [data, isFinished]);
  const recLookup: RecLookup = (machineName) => {
    if (isFinished || !machineRecords?.enabled) return null;
    const r = recordsForMachine(machineName, machineRecords.prior, liveRecordEntries);
    return r.best || r.month ? r : null;
  };
  // 💪 persönlicher Highscore (wie im Admin unter jedem Spieler)
  const profileByPlayer = useMemo(
    () => new Map((data?.players ?? []).map((p) => [String(p.id), p.profile_id ? String(p.profile_id) : null])),
    [data?.players]
  );
  const pbLookup: PbLookup = (playerId, machineName, matchId) => {
    if (isFinished || !machineRecords?.enabled) return null;
    const prof = profileByPlayer.get(String(playerId));
    const r = personalForMachine(prof, machineName, machineRecords.personal, liveRecordEntries);
    const premiere = isPremiere(prof, machineName, machineRecords.personal, liveRecordEntries, matchId, machineRecords.played); // 🎰
    // Ø wie im Admin (gleiche Basis wie der Highscore)
    const a = prof && machineName ? machineRecords.personalAvg?.[personalKey(prof, machineKey(machineName))] : null;
    const avg = a && a.n > 0 ? a.avg : null;
    const avgTitle = a && a.n > 0 ? `Ø aus ${a.n} ${a.n === 1 ? "Spiel" : "Spielen"} (${levelText(machineRecords.avgLevel)})` : "";
    return r.before != null || r.today != null || premiere || avg != null ? { ...r, premiere, avg, avgTitle } : null;
  };

  // 📱 QR-Codes der Spieler: nur wenn dieser Browser als Admin angemeldet ist (Admin-Schnittstelle)
  const [qrLinks, setQrLinks] = useState<Record<string, string> | null>(null);
  const qrPlayerKey = (data?.players ?? []).map((p) => p.id).join("|");
  useEffect(() => {
    if (!code) return;
    let alive = true;
    loadPlayerLinks(code).then((l) => {
      if (alive) setQrLinks(l);
    });
    return () => {
      alive = false;
    };
  }, [code, qrPlayerKey]);
  const qrPlayers: QrWallPlayer[] = useMemo(() => {
    const profById = new Map((data?.profiles ?? []).map((pr) => [String(pr.id), pr]));
    return (data?.players ?? [])
      .filter((p) => {
        const pr = p.profile_id ? profById.get(String(p.profile_id)) : undefined;
        return !pr?.is_bot && !pr?.exclude_from_stats; // 🤖/🚫 keine Handy-Eingabe
      })
      .map((p) => {
        const pr = p.profile_id ? profById.get(String(p.profile_id)) : undefined;
        return {
          id: String(p.id),
          name: String(p.name ?? "?"),
          icon: (pr?.icon ?? "").trim() || null,
          color: pr?.color ?? null,
        };
      });
  }, [data?.players, data?.profiles]);
  const hasQr = !!qrLinks && qrPlayers.some((p) => !!qrLinks[p.id]);
  // 📈 Bilanz: nur mit echten Scores (nicht Timeplay/DYP); "keine Location" meldet die Ansicht selbst
  const hasBalance = !!data && !["timeplay", "dyp_round_robin"].includes(format);
  // 🎖️ Ränge: nur wenn die XP gespeichert sind (supabase_xp.sql) und es echte Spieler mit Rang gibt
  const tvXpRanks = useXpRanks(code ? String(code).toUpperCase() : null);
  const hasRanks = !!data && !!tvXpRanks?.ready && qrPlayers.some((p) => !!tvXpRanks.ranks[p.id]);

  const tabs: TvTab[] = useMemo(() => {
    if (!data) return [];
    if (isFinished) {
      // Siegerehrung und Superfinale direkt hintereinander, dann Turnierpunkte/Serie, dann Runden/Tabelle
      const t: TvTab[] = ["podium"];
      if (finStage) t.push("finTable"); // 🏆 neues Finale: Baum / Tabelle
      if (superFinal) t.push("superfinal");
      if (hasSeries) t.push("series");
      t.push(isMatchFormat ? "archive" : "table");
      if (isMatchFormat && hasRace) t.push("race");
      t.push("players"); // 🃏 Spielerkarten (nur per Antippen)
      if (hasBalance) t.push("balance"); // 📈 Bilanz (nur per Antippen)
      if (hasRanks) t.push("ranks"); // 🎖️ Ränge (nur per Antippen)
      t.push("ticker"); // 📣 Live-Ticker groß (nur per Antippen)
      return t;
    }
    // 🏆 neues Finale läuft: nur Finale-Ansichten (Vorrunde ist vorbei)
    if (finStage) return [...(finHasLive ? (["finLive"] as TvTab[]) : []), "finTable", "finBoard", "ticker"];
    const t: TvTab[] = [isMatchFormat ? "current" : "table"];
    if (isMatchFormat && hasArchive) t.push("archive");
    if (isMatchFormat && hasRace) t.push("race");
    if (hasSeries) t.push("series");
    t.push("players"); // 🃏 Spielerkarten (vorerst nur per Antippen)
    if (hasBalance) t.push("balance"); // 📈 Bilanz (nur per Antippen)
    if (hasRanks) t.push("ranks"); // 🎖️ Ränge (nur per Antippen)
    t.push("ticker"); // 📣 Live-Ticker groß (nur per Antippen)
    if (hasQr) t.push("qr"); // 📱 QR-Codes (nur per Antippen, nur mit Admin-Anmeldung)
    return t.length > 1 ? t : [];
  }, [data, isFinished, isMatchFormat, hasArchive, superFinal, hasSeries, hasRace, hasQr, hasBalance, hasRanks, finStage, finHasLive]);

  const [tvTab, setTvTab] = useState<TvTab>("current");
  const vtSupported = useViewTransitionSupport();
  const [autoTab, setAutoTab] = useState(true);

  // ── Ton: Trommelwirbel + Fanfare beim Turnierende (hier am TV statt am Admin-PC) ──
  // Browser erlauben Ton erst nach einem Klick auf der Seite -> einmalig "🔊 Ton aktivieren".
  const [soundOn, setSoundOn] = useState(false);
  const drumRef = useRef<HTMLAudioElement | null>(null);
  const fanfareRef = useRef<HTMLAudioElement | null>(null);

  async function enableSound() {
    try {
      const drum = new Audio("/sounds/drumroll.mp3");
      const fanfare = new Audio("/sounds/winner-fanfare.mp3");
      // stumm kurz abspielen = Ton für diese Seite freischalten
      for (const a of [drum, fanfare]) {
        a.muted = true;
        await a.play().catch(() => {});
        a.pause();
        a.currentTime = 0;
        a.muted = false;
      }
      drum.volume = 0.8;
      fanfare.volume = 0.9;
      drumRef.current = drum;
      fanfareRef.current = fanfare;
      setSoundOn(true);
    } catch {
      setSoundOn(false);
    }
  }

  // 🔔 Meldungen & Sounds (Turnierende: an/aus + Lautstärke)
  const tvNotif = useNotificationSettings();

  // 🕹️ Arcade-Lauf: Turm + Overlay (reine Anzeige) – Gegner-Namen aus arcade_stage_profiles
  const tvArcade = tvArcadeViewOf(data as any);
  const tvArcadeDef = tvArcadeModeDef((data as any)?.tournament?.arcade_mode);
  const tvArcadeProfiles: Record<string, { name?: string | null; rating?: number | null; bot_kind?: string | null }> = Object.fromEntries(
    (((data as any)?.tournament?.arcade_stage_profiles ?? []) as any[]).map((p) => [String(p.id), p])
  );
  const [tvArcadeMoment, setTvArcadeMoment] = useArcadeMoment(tvArcade?.state ?? null, {
    roundsCount: (data?.rounds ?? []).length,
    finished: isFinished,
  });
  const tvArcadeRoundMsgsOn = useBadgeOn("arcade:roundMessages"); // 🕹️ Runden-Meldungen im Arcade (Standard aus)

  function playCelebration() {
    const drum = drumRef.current;
    const fanfare = fanfareRef.current;
    if (!drum || !fanfare) return;
    const st = notifSetting(tvNotif, "tournamentEnd", "tv");
    if (!st.enabled || st.sound === "none") return;
    if (st.sound !== "drumFanfare") {
      playSoundById(st.sound, st.volume); // 🔊 anderer Sound aus "Meldungen & Sounds"
      return;
    }
    try {
      drum.volume = Math.min(1, 0.8 * st.volume);
      fanfare.volume = Math.min(1, 0.9 * st.volume);
      drum.currentTime = 0;
      drum.play().catch(() => {});
      setTimeout(() => {
        fanfare.currentTime = 0;
        fanfare.play().catch(() => {});
      }, 2200);
    } catch {
      /* ignore */
    }
  }

  // Übergang "läuft" -> "beendet" erkennen (nicht beim ersten Laden eines alten Turniers)
  const prevFinishedRef = useRef<boolean | null>(null);
  const prevSuperFinalRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (!data) return;
    const sfDone = !!superFinal;
    const wasFinished = prevFinishedRef.current;
    const wasSf = prevSuperFinalRef.current;
    prevFinishedRef.current = isFinished;
    prevSuperFinalRef.current = sfDone;
    if (wasFinished === null) return; // erstes Laden: nur merken

    const justFinished = isFinished && !wasFinished;
    const sfJustFinished = sfDone && !wasSf;
    if (justFinished || sfJustFinished) {
      // direkt zur passenden Siegerehrung springen und Auto-Wechsel wieder an
      // aus einem Effekt heraus: kurz verschieben (flushSync darf nicht während des Renderns laufen)
      setTimeout(() => smoothSwitch(() => setTvTab(sfJustFinished ? "superfinal" : "podium")), 0);
      setAutoTab(true);
      if (soundOn) playCelebration();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, isFinished, superFinal]);
  // Tab gültig halten (z. B. wenn das Turnier gerade beendet wurde)
  const tabsKey = tabs.join("|");
  const activeTab: TvTab = tabs.includes(tvTab) ? tvTab : tabs[0] ?? (isMatchFormat ? "current" : "table");
  // Fortschrittsbalken bis zum nächsten automatischen Wechsel
  const [mainTimer, setMainTimer] = useState<TabTimer>(null);
  // Auto-Wechsel: solange das Turnier läuft, die Turnierserie überspringen
  // (wichtig ist dann die Tabelle / wer wo spielt) – per Klick bleibt sie erreichbar
  //   Matchplay & Co.: nur Aktuelle Runde ⇄ Verlauf (je 10 s) – "Alle Runden" + Serie per Klick
  const autoTabs: TvTab[] = (
    isFinished
      ? tabs.filter((t) => t === "podium" || t === "finTable" || t === "superfinal" || t === "race")
      : finStage
      ? tabs // 🏆 neues Finale: alle Finale-Ansichten im Wechsel
      : liveFinal && isMatchFormat
      ? (["current"] as TvTab[]) // 🔥 Superfinale läuft: nur die Superfinale-Tabelle, kein Wechsel
      : preStart
      ? (["players"] as TvTab[]) // vor Runde 1: nur die Spielerkarten
      : isMatchFormat
      ? tabs.filter((t) => t === "current" || t === "race" || (betweenRounds && t === "players"))
      : tabs.filter((t) => t !== "series" && (t !== "players" || betweenRounds))
  ).filter((t) => t !== "qr" && t !== "balance" && t !== "ranks" && t !== "ticker"); // 📱 QR-Codes + 📈 Bilanz + 🎖️ Ränge + 📣 Ticker nie automatisch
  // vor Runde 1 direkt die Karten zeigen; startet Runde 1, sofort zur Runde wechseln
  useEffect(() => {
    if (!data) return;
    if (!autoTab) return;
    // vor Runde 1: Startseite = 📱 QR-Codes (wenn als Admin angemeldet), sonst die Spielerkarten
    const startTab: TvTab = hasQr ? "qr" : "players";
    if (preStart && tvTab !== startTab) setTvTab(startTab);
    else if (liveFinal && isMatchFormat && !isFinished && tvTab !== "current") {
      // 🔥 Superfinale läuft: zur Superfinale-Tabelle
      setTimeout(() => smoothSwitch(() => setTvTab("current")), 0);
    } else if (!preStart && !betweenRounds && !isFinished && (tvTab === "players" || tvTab === "qr")) {
      // Runde gestartet (erste oder nächste): Karten sofort verlassen, nicht erst nach Ablauf
      setTimeout(() => smoothSwitch(() => setTvTab(isMatchFormat ? "current" : "table")), 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, preStart, betweenRounds, autoTab, hasQr, liveFinal]);
  useEffect(() => {
    if (!autoTab || autoTabs.length < 2) {
      setMainTimer(null);
      return;
    }
    const ms = isFinished
      ? FINISHED_TAB_MS * ((activeTab === "series" && seriesHasBoth) || (activeTab === "table" && hasRace) ? 2 : 1)
      : TAB_DURATION_MS[activeTab];
    setMainTimer({ start: Date.now(), ms });
    const t = setTimeout(() => {
      const i = autoTabs.indexOf(activeTab);
      // steht man gerade auf einem übersprungenen Reiter (z. B. Serie angeklickt): zum ersten zurück
      smoothSwitch(() => setTvTab(i < 0 ? autoTabs[0] : autoTabs[(i + 1) % autoTabs.length]));
    }, ms);
    return () => clearTimeout(t);
    // ⚠️ nicht von "tabs" (neues Array bei jedem 5-s-Neuladen) abhängen, sonst startet der
    //    Zähler ständig neu und der Wechsel passiert nie → stabiler Schlüssel tabsKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoTab, tabsKey, activeTab, isFinished, seriesHasBoth, hasRace, preStart, betweenRounds]);

  // Reiter "Tabelle" (Rotation & Co.): innen 📋 Tabelle ⇄ 📈 Verlauf – Umschalter sitzt oben in der Kopfzeile
  const showTableSub = !isMatchFormat && hasRace && activeTab === "table";
  const [tableSub, setTableSub] = useState<"table" | "race">("table");
  // 📣 Round the Pinball: Live-Ticker rechts neben oder unter der Tabelle (Standard: rechts; Auto: bis 5 Flipper rechts; Aus: ausgeblendet)
  const [tickerPos, setTickerPos] = useState<"auto" | "right" | "below" | "off">("right");
  useEffect(() => {
    try {
      const v = window.localStorage.getItem("pb_tvTickerPos");
      if (v === "auto" || v === "right" || v === "below" || v === "off") setTickerPos(v);
    } catch {
      /* ignore */
    }
  }, []);
  // 📜 Live-Ticker läuft von selbst (an/aus im Kopf, je Gerät gemerkt)
  const [tickerAutoScroll, setTickerAutoScroll] = useState(true);
  useEffect(() => {
    try {
      if (window.localStorage.getItem("pb_tvTickerAutoScroll") === "0") setTickerAutoScroll(false);
    } catch {
      /* ignore */
    }
  }, []);
  const toggleTickerAutoScroll = () => {
    setTickerAutoScroll((on) => {
      try {
        window.localStorage.setItem("pb_tvTickerAutoScroll", on ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !on;
    });
  };
  // 🧪 Match-Ansicht: Live-Ticker NEBEN dem Leaderboard statt darunter (Vergleich, je Gerät gemerkt; Standard: darunter)
  const [matchTickerSide, setMatchTickerSide] = useState(false);
  useEffect(() => {
    try {
      if (window.localStorage.getItem("pb_tvMatchTickerSide") === "1") setMatchTickerSide(true);
    } catch {
      /* ignore */
    }
  }, []);
  const toggleMatchTickerSide = () => {
    setMatchTickerSide((on) => {
      try {
        window.localStorage.setItem("pb_tvMatchTickerSide", on ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !on;
    });
  };
  const chooseTickerPos = (v: "auto" | "right" | "below" | "off") => {
    setTickerPos(v);
    try {
      window.localStorage.setItem("pb_tvTickerPos", v);
    } catch {
      /* ignore */
    }
  };
  const [tableSubAuto, setTableSubAuto] = useState(true);
  useEffect(() => {
    if (activeTab === "table") setTableSub("table"); // jede Runde mit der Tabelle beginnen
  }, [activeTab]);
  const [subTimer, setSubTimer] = useState<TabTimer>(null);
  useEffect(() => {
    if (!showTableSub || !tableSubAuto) {
      setSubTimer(null);
      return;
    }
    // laufendes Turnier: Tabelle 15 s, Verlauf 10 s · nach Turnierende je 6 s
    const ms = isFinished ? FINISHED_TAB_MS : tableSub === "table" ? 15000 : 10000;
    setSubTimer({ start: Date.now(), ms });
    const t = setTimeout(() => smoothSwitch(() => setTableSub((v) => (v === "table" ? "race" : "table"))), ms);
    return () => clearTimeout(t);
  }, [showTableSub, tableSubAuto, tableSub, isFinished]);

  // ── Automatisch auf Bildschirmgröße einpassen ─────────────────────────────
  // Inhalt wird in fester Basisgröße gerendert, gemessen und dann per scale()
  // so verkleinert/vergrößert, dass alles ohne Scrollen auf einen Bildschirm passt.
  // Unter MIN_SCALE wird nicht weiter verkleinert (Lesbarkeit) – dann darf gescrollt werden.
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [scale, setScale] = useState(1);
  // verfügbare Fläche (für die RtP-Tabelle: Flipper-Spalten so breit, dass der Inhalt den Bildschirm füllt)
  const [avail, setAvail] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  // Mindestbreite der Kopfzeile (Titel + Reiter) – hängt nicht von der Tabelle ab
  const headerRef = useRef<HTMLDivElement | null>(null);
  const [headerNeed, setHeaderNeed] = useState(0);

  useLayoutEffect(() => {
    const el = contentRef.current;
    const vp = viewportRef.current;
    if (!el || !vp) return;

    const measure = () => {
      // offsetWidth/-Height = Layoutgröße, unabhängig vom transform
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (!w || !h) return;
      const availW = vp.clientWidth - 2 * FIT_PAD;
      const availH = vp.clientHeight - 2 * FIT_PAD;
      const s = Math.max(MIN_SCALE, Math.min(MAX_SCALE, availW / w, availH / h));
      setAvail((prev) => (prev.w === availW && prev.h === availH ? prev : { w: availW, h: availH }));
      const hd = headerRef.current;
      if (hd) {
        const kids = Array.from(hd.children) as HTMLElement[];
        const need = kids.reduce((a, k) => a + k.offsetWidth, 0) + Math.max(0, kids.length - 1) * 40; // gap-10
        setHeaderNeed((prev) => (Math.abs(prev - need) <= 2 ? prev : need));
      }
      setNatural((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      setScale((prev) => (Math.abs(prev - s) < 0.002 ? prev : s));
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(vp); // auch wenn eine Scrollleiste kommt/geht (Breite ändert sich ohne Fenster-resize)
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [isRotation, !!data]);

  return (
    // fixed: eigene Vollfläche, unabhängig vom schmalen Standard-Layout der App
    <div
      ref={viewportRef}
      className="fixed inset-0 z-50 overflow-auto bg-[radial-gradient(ellipse_at_top,#1e1b4b_0%,#0b1020_55%,#05070d_100%)] text-white"
    >
      {/* 🔵 Round the Pinball: kurze Einblendung bei neuem Durchgang / alle fertig */}
      {isRotation && !tvArcade ? <RotationTurnSplash progress={rotProgress} variant="tv" detectStart data={data as any} /> : null}
      {/* 🎲 Runde generiert / ✅ Runde abgeschlossen + Rückblick (alle Formate außer Round the Pinball; im Arcade nur per Schalter) */}
      {!isRotation && !isBestScore && data && !(data as any)?.tournament?.adventure && (!tvArcade || tvArcadeRoundMsgsOn) ? <RoundSplash data={data as any} variant="tv" soundOn={soundOn} /> : null}
      {/* 🎬 Arcade-Overlay (STAGE CLEAR / TRY AGAIN …) – reine Anzeige, schließt von selbst */}
      {tvArcade && tvArcadeDef && tvArcadeMoment ? (
        <ArcadeOverlay
          displayOnly
          moment={tvArcadeMoment}
          def={tvArcadeDef}
          state={tvArcade.state}
          stages={tvArcade.stages}
          profilesById={tvArcadeProfiles}
          onClose={() => setTvArcadeMoment(null)}
        />
      ) : null}
      {/* 🥋 Flawless Victory am Turnierende (RtP: wenn alle Durchgänge fertig) */}
      {data && !(data as any)?.tournament?.adventure ? <FlawlessCelebration data={data as any} variant="tv" soundOn={soundOn} /> : null}
      {/* 🪧 Karten für Ticker-Meldungen ohne eigene Einblendung (z. B. Finalspiel im Superfinale) */}
      {data ? <FeedPopups code={code} variant="tv" soundOn={soundOn} /> : null}
      {/* 📈 Elo-Popup: nach jeder fertigen Runde (RtP: Durchgang) bzw. jedem Finale-Spiel */}
      {data ? (
        <EloChangePopup
          code={code}
          eloLast={(data as { elo_last?: Record<string, number> | null }).elo_last}
          names={Object.fromEntries(
            ((data as { players?: { profile_id?: string | null; name?: string | null }[] }).players ?? [])
              .filter((p) => p.profile_id)
              .map((p) => [String(p.profile_id), String(p.name ?? "?")])
          )}
          variant="tv"
          soundOn={soundOn}
          ratings={Object.fromEntries(
            ((data as { profiles?: { id?: string; rating?: number | null }[] }).profiles ?? [])
              .filter((p) => p.id && typeof p.rating === "number")
              .map((p) => [String(p.id), Number(p.rating)])
          )}
        />
      ) : null}
      {/* Platzhalter in skalierter Größe (für Zentrierung + Scrollen nur im Notfall) */}
      <div
        style={{
          position: "relative",
          width: natural.w ? natural.w * scale : "100%",
          height: natural.h ? natural.h * scale : "auto",
          margin: `${FIT_PAD}px auto`,
        }}
      >
        {/* Inhalt in natürlicher Größe, per scale() auf Bildschirmgröße eingepasst */}
        <div
          ref={contentRef}
          style={{
            position: natural.w ? "absolute" : "static",
            top: 0,
            left: 0,
            width: "max-content",
            minWidth: 720,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
          }}
        >
          {/* Kopfzeile */}
          <div ref={headerRef} className="mb-5 flex items-end justify-between gap-10">
            <div className="min-w-0">
              <div className="flex items-center gap-3 text-base font-semibold uppercase tracking-[0.2em] text-indigo-300">
                <span>{FORMAT_LABEL[format] ?? format}</span>
                {isFinished ? (
                  <span className="rounded-full bg-white/10 px-3 py-0.5 text-sm tracking-wider text-white/70">
                    abgeschlossen
                  </span>
                ) : (
                  <span className="flex items-center gap-2 rounded-full bg-rose-500/15 px-3 py-0.5 text-sm tracking-wider text-rose-300">
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-rose-500" />
                    </span>
                    LIVE
                  </span>
                )}
                {data ? (
                  <PointsSystemTvChips
                    format={format}
                    matchSize={data?.tournament?.match_size ?? null}
                    nPlayers={Array.isArray(data?.players) ? data.players.length : 0}
                    showSuperFinal
                  />
                ) : null}
                {data ? (
                  effectiveExtraball(format, data?.tournament?.extraball) ? (
                    <span className="rounded-full bg-emerald-400/15 px-3 py-0.5 text-sm normal-case tracking-normal text-emerald-200 ring-1 ring-emerald-300/30">
                      🎱 mit Extraball
                    </span>
                  ) : (
                    <span className="rounded-full bg-white/10 px-3 py-0.5 text-sm normal-case tracking-normal text-white/60">
                      <span className="mr-1 opacity-60 grayscale">🎱</span>ohne Extraball
                    </span>
                  )
                ) : null}
              </div>
              {/* leading-normal + py: verhindert abgeschnittene Ober-/Unterlängen */}
              <div className="flex min-w-0 items-center gap-5">
                <div className="max-w-[36ch] truncate py-1 text-5xl font-extrabold leading-normal tracking-tight">
                  {tournamentName}
                </div>
                {data?.tournament?.category ? (
                  <span className="max-w-[40ch] shrink-0 truncate rounded-full bg-indigo-400/15 px-3.5 py-0.5 text-xl font-semibold leading-snug text-indigo-200 ring-1 ring-indigo-300/30">
                    🏷️ {data.tournament.category}
                  </span>
                ) : null}
                {/* 🔑 Turniercode (zum Ablesen, z. B. für /s/CODE am Handy) */}
                {code ? (
                  <span
                    className="shrink-0 rounded-full bg-white/[0.06] px-3.5 py-0.5 text-xl font-semibold leading-snug tracking-wider text-white/70 ring-1 ring-white/15"
                    title="Turniercode"
                  >
                    # {String(code).toUpperCase()}
                  </span>
                ) : null}
                {rotProgress && !isFinished ? <RotationProgressBar progress={rotProgress} variant="tv" /> : null}
              </div>
            </div>
            <div className="whitespace-nowrap pb-2 text-right text-sm text-white/50">
              {/* Ton einmalig freischalten (Browser-Vorgabe) */}
              <div className="mb-2 flex items-center justify-end gap-2">
                {/* ⏱️ Round the Pinball: Timer – am TV startbar (läuft dann nur hier), sonst Anzeige des Admin-Timers */}
                {isRotation && !isFinished ? (
                  <TvRotationTimer
                    code={code}
                    adminTimer={data?.rotation_timer}
                    offsetMs={data?.server_now && updatedAt ? data.server_now - updatedAt.getTime() : 0}
                    speechLang={data?.speech_lang === "de" ? "de" : "en"}
                  />
                ) : null}
                {/* 🧪 Match-Ansicht: Ticker unter / neben dem Leaderboard (merkt sich dieses Gerät) */}
                {isMatchFormat && matchView ? (
                  <button
                    type="button"
                    onClick={toggleMatchTickerSide}
                    className="mr-1 rounded-full bg-white/5 px-2.5 py-0.5 text-xs font-semibold text-white/60 ring-1 ring-white/15 transition hover:bg-white/10"
                    title="Live-Ticker unter oder neben dem Leaderboard"
                  >
                    {matchTickerSide ? "▥ Ticker daneben" : "▤ Ticker unten"}
                  </button>
                ) : null}
                {/* Stand der Daten (läuft die Uhrzeit nicht weiter → TV hängt) – platzsparend in derselben Zeile */}
                <span className="mr-1 text-xs tabular-nums text-white/40">
                  {error ? (
                    <span className="text-rose-300">{error}</span>
                  ) : updatedAt ? (
                    <>Stand {updatedAt.toLocaleTimeString("de-DE")}</>
                  ) : (
                    <>Lade …</>
                  )}
                </span>
                {/* ☀️ Bildschirmschoner verhindern (Wake Lock + Mini-Video) */}
                <KeepAwake />
                {soundOn ? (
                  <span className="rounded-full bg-emerald-400/10 px-3 py-1 text-xs font-semibold text-emerald-300/80 ring-1 ring-emerald-300/30">
                    🔊 Ton an
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={enableSound}
                    className="animate-pulse rounded-full bg-amber-400/15 px-3 py-1 text-xs font-semibold text-amber-300 ring-1 ring-amber-300/50 hover:bg-amber-400/25"
                    title="Einmal klicken, damit bei Turnierende Trommelwirbel + Fanfare abgespielt werden"
                  >
                    🔇 Ton aktivieren
                  </button>
                )}
              </div>
              {isRotation || isBestScore ? (
                <div className="mt-2 flex items-center justify-end gap-3 text-white/60">
                  {isRotation ? (
                    <span className="inline-flex items-center gap-2">
                      <span className="inline-block h-3.5 w-3.5 rounded bg-emerald-400/25 ring-1 ring-emerald-300/60" />
                      vorläufig – Flipper läuft noch
                    </span>
                  ) : null}
                  {/* 📣 wo steht der Live-Ticker? */}
                  <span className="inline-flex items-center gap-1.5 text-sm">
                    📣
                    <span className="inline-flex overflow-hidden rounded-full bg-white/5 ring-1 ring-white/15">
                      {(
                        [
                          ["auto", "Auto"],
                          ["right", "Rechts"],
                          ["below", "Unten"],
                          ["off", "Aus"],
                        ] as const
                      ).map(([v, label]) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => chooseTickerPos(v)}
                          title={
                            v === "auto"
                              ? "bis 5 Flipper rechts, ab 6 Flippern unten"
                              : v === "off"
                                ? "Live-Ticker ausblenden (mehr Platz für die Tabelle)"
                                : `Live-Ticker ${label.toLowerCase()}`
                          }
                          className={
                            "px-2.5 py-0.5 font-semibold transition " +
                            (tickerPos === v ? "bg-white/20 text-white" : "text-white/50 hover:bg-white/10")
                          }
                        >
                          {label}
                        </button>
                      ))}
                    </span>
                    {/* 📜 Auto-Scroll an/aus (nicht bei ausgeblendetem Ticker) */}
                    {tickerPos !== "off" ? (
                    <button
                      type="button"
                      onClick={toggleTickerAutoScroll}
                      title={tickerAutoScroll ? "Live-Ticker scrollt von selbst – zum Ausschalten tippen" : "Live-Ticker steht still – zum Einschalten tippen"}
                      className={
                        "rounded-full px-2.5 py-0.5 font-semibold ring-1 transition " +
                        // gleiche Farben wie der ⟳ Auto-Knopf
                        (tickerAutoScroll ? "bg-emerald-400/15 text-emerald-300 ring-emerald-300/40" : "text-white/40 ring-white/15 hover:bg-white/10")
                      }
                    >
                      ↕ Auto-Scroll {tickerAutoScroll ? "an" : "aus"}
                    </button>
                    ) : null}
                  </span>
                </div>
              ) : null}
              {tabs.length > 1 || showTableSub ? (
                <div className="mt-2 flex items-center justify-end gap-2">
                  {showTableSub ? (
                    <div className="inline-flex overflow-hidden rounded-full bg-white/5 ring-1 ring-white/15">
                      {(
                        [
                          ["table", "📋 Tabelle"],
                          ["race", "📈 Verlauf"],
                        ] as const
                      ).map(([v, label]) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => {
                            smoothSwitch(() => {
                              setTableSub(v);
                              // Handwahl → automatischer Wechsel ganz aus (auch die großen Reiter)
                              setTableSubAuto(false);
                              setAutoTab(false);
                            });
                          }}
                          className={
                            "relative overflow-hidden px-3 py-1 text-sm font-semibold transition " +
                            (tableSub === v ? "bg-emerald-500 text-white" : "text-white/60 hover:bg-white/10")
                          }
                        >
                          {label}
                          {tableSub === v ? <TabProgress timer={subTimer} /> : null}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {tabs.length > 1 ? (
                  <>
                  <div className="inline-flex overflow-hidden rounded-full bg-white/5 ring-1 ring-white/15">
                    {tabs.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          smoothSwitch(() => {
                            setTvTab(t);
                            // Handwahl → automatischer Wechsel ganz aus (auch Tabelle ⇄ Verlauf)
                            setAutoTab(false);
                            setTableSubAuto(false);
                          });
                        }}
                        className={
                          "relative overflow-hidden px-3 py-1 text-sm font-semibold transition " +
                          (activeTab === t
                            ? t === "superfinal"
                              ? "bg-gradient-to-r from-orange-500 to-rose-500 text-white"
                              : "bg-indigo-500 text-white"
                            : "text-white/60 hover:bg-white/10")
                        }
                      >
                        {t === "current" && liveFinal ? "🔥 Superfinale" : t === "finTable" ? finalTableLabel(finStage?.stage.kind) : TAB_LABEL[t]}
                        {activeTab === t ? <TabProgress timer={mainTimer} /> : null}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      // an/aus für beides: große Reiter + Tabelle ⇄ Verlauf
                      const on = !autoTab;
                      setAutoTab(on);
                      setTableSubAuto(on);
                    }}
                    title="Automatisch zwischen den Ansichten wechseln"
                    className={
                      "rounded-full px-2.5 py-1 text-xs font-semibold ring-1 transition " +
                      (autoTab
                        ? "bg-emerald-400/15 text-emerald-300 ring-emerald-300/40"
                        : "text-white/40 ring-white/15 hover:bg-white/10")
                    }
                  >
                    ⟳ Auto{autoTab ? <AutoCountdown timer={mainTimer ?? subTimer} /> : null}
                  </button>
                  </>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          <style>{TRANSITION_CSS}</style>
          {/* 🏆 Highscore-Jubel (Allzeit-Rekord / persönlicher Rekord) – Einblendung über allem */}
          <RivalryEventTv
            soundOn={soundOn}
            events={rivEvents.events}
            dismiss={rivEvents.dismiss}
            nameOf={(pid) => (data?.players ?? []).find((p) => String(p.id) === String(pid))?.name ?? "?"}
          />
          <RecordCelebration
            code={code}
            data={data}
            soundOn={soundOn}
            onlyKinds={(data as any)?.tournament?.adventure ? ADVENTURE_FEED_KINDS : undefined} // 🗺️ Abenteuer: nur Highscores
            onRecordSound={(kind, volume) => {
              const f = fanfareRef.current;
              if (!f) return;
              try {
                f.volume = Math.min(1, 0.9 * volume); // 🔔 Lautstärke aus "Meldungen & Sounds"
                f.currentTime = 0;
                f.play().catch(() => {});
                // 30-Tage-Highscore: nur ca. 5 s Fanfare
                if (kind === "month") window.setTimeout(() => f.pause(), 5000);
              } catch {
                /* ohne Ton weiter */
              }
            }}
            elo={Object.fromEntries(view.rows.map((r) => [String(r.id), { start: r.eloStart, now: r.eloNow }]))} // = TV-Leaderboard
          />
          {/* 🗼 Arcade-Turm über der Ansicht */}
          {tvArcade ? (
            <div className="mb-4 w-[1500px]">
              <ArcadeTower data={data as any} profilesById={tvArcadeProfiles} />
            </div>
          ) : null}
          {/* Fallback-Einblenden (nur ohne echtes Überblenden): neuer key = neue Ansicht */}
          <div
            key={`${activeTab}|${showTableSub ? tableSub : ""}`}
            style={vtSupported === false ? { animation: "tvFadeIn 0.6s ease both" } : undefined}
          >
          {!data && !error ? (
            <div className="py-24 text-center text-2xl text-white/50">Lade Turnier …</div>
          ) : (data as any)?.tournament?.adventure ? (
            // 🗺️ Abenteuer: Karte, Helden der Gruppe, Kampf (nur anschauen – gesteuert am iPad)
            <AdventureTv code={code} />
          ) : activeTab === "players" ? (
            <PlayerCardsTv code={code} />
          ) : activeTab === "balance" ? (
            <ScoreBalanceTv code={code} data={data as any} />
          ) : activeTab === "ranks" ? (
            <XpRankList code={code} players={qrPlayers} variant="tv" theme={(data as any)?.xp_rank_theme} />
          ) : activeTab === "ticker" ? (
            // 📣 nur der Live-Ticker, volle Breite, bis zum unteren Fensterrand
            <div style={{ width: Math.max(1500, headerNeed) }}>
              <FillHeightTicker minPx={600} scale={scale}>
                {(px) => (
                  <LiveTicker code={code} variant="tv" maxItems={50} scrollMaxPx={px} autoScroll={tickerAutoScroll} refreshMs={8000} soundOn={soundOn} />
                )}
              </FillHeightTicker>
            </div>
          ) : activeTab === "qr" && qrLinks ? (
            <PlayerQrWall code={code} players={qrPlayers} links={qrLinks} />
          ) : FIN_VIEW[activeTab] && finStage ? (
            // 🏆 neues Finale: laufende Spiele · Baum/Tabelle · Gesamtstand
            <div style={{ width: Math.max(1500, headerNeed) }}>
              <FinalStageTv
                data={finStage}
                view={FIN_VIEW[activeTab]!}
                avatar={(id) => {
                  const r = rowsTp.find((x) => String(x.id) === String(id));
                  return r ? <PlayerAvatar row={r} size="h-14 w-14 text-2xl" /> : null;
                }}
              />
            </div>
          ) : isMatchFormat && matchView ? (
            // Match-Formate: rechte Spalte (Leaderboard + Fortschritt) bleibt immer stehen
            <MatchTvView
              rivalry={rivalryOn ? rivalry : null}
              defenders={tvDefenders}
              lastWinners={tvLastWinners}
              ticker={
                <LiveTicker code={code} variant="tv" maxItems={30} scrollMaxPx={matchTickerSide ? 860 : 430} refreshMs={8000} soundOn={soundOn} />
              }
              tickerSide={matchTickerSide}
              recLookup={recLookup}
              pbLookup={pbLookup}
              mv={matchView}
              rows={rowsTp}
              eloOn={view.eloOn}
              tab={activeTab}
              superFinal={superFinal}
              liveFinal={liveFinal}
              series={series}
              isFinished={isFinished}
              race={hasRace ? <RaceChart data={raceData} players={racePlayers} width={matchTickerSide ? 780 : 1156} height={640} /> : null}
            />
          ) : activeTab === "podium" ? (
            <div style={{ width: Math.max(1500, headerNeed) }}>
              <PodiumView rows={rowsTp} eloOn={view.eloOn} />
            </div>
          ) : activeTab === "superfinal" && superFinal ? (
            <div style={{ width: Math.max(1500, headerNeed) }}>
              <SuperFinalView ranking={superFinal} rows={rowsTp} />
            </div>
          ) : activeTab === "series" && series ? (
            <div style={{ width: Math.max(1500, headerNeed) }}>
              <SeriesView series={series} rows={rowsTp} isFinished={isFinished} />
            </div>
          ) : (
            // Tabelle ⇄ 📈 Verlauf (Umschalter oben in der Kopfzeile)
            showTableSub && tableSub === "race" ? (
              <RaceChart
                data={raceData}
                players={racePlayers}
                width={1500}
                height={Math.max(560, Math.min(760, 260 + racePlayers.length * 44))}
                roundLabels={raceRoundLabels}
                roundIcons={raceRoundIcons}
              />
            ) : isRotation || isBestScore ? (
              (() => {
                // 📣 Ticker rechts (spart Höhe → alles wird größer) oder unten (bei vielen Flippern)
                const side = tickerPos === "right" || (tickerPos === "auto" && view.columns.length <= 5);
                const table = (
                  <>
                  {isBestScore && !isFinished ? (
                    <BestScoreTvStrip
                      state={bsLive}
                      machines={view.columns.map((c) => ({ matchId: c.matchId, name: c.machineName }))}
                      playerName={(pid) => view.rows.find((r) => r.id === pid)?.name ?? "?"}
                    />
                  ) : null}
                  <RotationTable
                    rows={rowsTp}
                    columns={view.columns}
                    // Zielbreite = Inhaltshöhe × Bildschirm-Seitenverhältnis (hängt nicht von der Tabellenbreite ab → kein Flackern)
                    fillWidth={Math.max(headerNeed, natural.h > 0 && avail.h > 0 ? Math.floor((natural.h * avail.w) / avail.h) : 0)}
                    eloOn={view.eloOn}
                    recLookup={recLookup}
                    finished={isFinished}
                    odds={tvOdds}
                    // ⚔️ Duelle des Abends in der freien Ecke über der Spielerspalte (spart eine Zeile)
                    corner={
                      rtpRivalryOn && Object.keys(rivalry ?? {}).length ? (
                        <RivalryBar
                          variant="tvStack"
                          insights={rivalry}
                          nameOf={(pid) => rowsTp.find((r) => r.id === pid)?.name ?? "?"}
                        />
                      ) : null
                    }
                  />
                  {tvOdds.applicable ? (
                    <div className="mt-2 text-center text-[0.8em] text-white/45">
                      🎯 % = Chance auf {tvOdds.what} (2.000 simulierte Abende) · 🔒 sicher · ❌ nicht mehr möglich · 📐 Platz, wenn jeder seinen Ø spielt
                    </div>
                  ) : null}
                  {/* 📈 je Spieler: heute im Mittel über/unter dem eigenen Ø */}
                  <BalanceBadgesTv code={code} data={data as any} />
                  </>
                );
                // 📣 Ticker ausgeblendet → nur die Tabelle
                if (tickerPos === "off") return <div className="space-y-3">{table}</div>;
                return side ? (
                  <div className="flex items-start gap-4">
                    <div className="min-w-0 flex-1 space-y-3">{table}</div>
                    {/* mindestens so hoch wie die Tabelle daneben, bei Platz bis zum unteren Fensterrand */}
                    <FillHeightTicker minPx={Math.max(320, 170 + rowsTp.length * 76)} scale={scale}>
                      {(px) => (
                        <LiveTicker
                          code={code}
                          variant="tv"
                          maxItems={30}
                          scrollMaxPx={px}
                          autoScroll={tickerAutoScroll} // 📜 nur Round the Pinball, im Kopf abschaltbar
                          autoTopMs={15_000} // rechts: oben erst 15 s stehen bleiben
                          refreshMs={8000}
                          soundOn={soundOn}
                        />
                      )}
                    </FillHeightTicker>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {table}
                    {/* quer (unten): ca. 4 Meldungen sichtbar, Rest scrollbar */}
                    <LiveTicker code={code} variant="tv" maxItems={30} scrollMaxPx={285} refreshMs={8000} soundOn={soundOn} autoScroll={tickerAutoScroll} />
                  </div>
                );
              })()
            ) : (
              <LeaderboardOnly rows={rowsTp} eloOn={view.eloOn} />
            )
          )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Bausteine ────────────────────────────────────────────────────────────────

function PlayerAvatar({
  row,
  size = "h-9 w-9 text-lg",
}: {
  row: { id?: string; name: string; icon: string | null; color: string | null };
  size?: string;
}) {
  // 🎖️ Rang-Nummer 1–50 im Eckplättchen (lib/xpRanks) – braucht keinen Platz
  return (
    <XpRankRing playerId={row.id} dark>
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full ring-2 ring-white/20 ${size} ${
        row.color ? "" : "bg-white/10"
      }`}
      style={row.color ? { background: row.color } : undefined}
    >
      {row.icon ? row.icon : <span className="text-[0.6em] font-bold text-white/80">{initials(row.name)}</span>}
    </span>
    </XpRankRing>
  );
}

// Elo unter dem Spielernamen:
// - immer die Elo vom Turnierstart
// - bei Elo an und Veränderung: Start → aktuell (+/-Differenz), live nach jeder fertigen Runde
function EloLine({ row, eloOn }: { row: Row; eloOn: boolean }) {
  const ifpaOn = useBadgeOn("player:ifpa");
  // 🤖 Bots: feste Elo → Abzeichen statt Elo-Verlauf
  if (row.isBot) {
    return (
      <div className="mt-0.5">
        <BotEloBadge variant="tv" elo={row.eloNow ?? row.eloStart} kind={row.botKind} owner={row.botOwner} />
      </div>
    );
  }
  const start = row.eloStart != null ? Math.round(row.eloStart) : null;
  const now = row.eloNow != null ? Math.round(row.eloNow) : null;
  const base = start ?? now; // vor der ersten Runde gibt es evtl. noch keinen Startwert
  // 🌍 IFPA-Weltrang (an/aus: Spieler-Anzeigen)
  const ifpa = ifpaOn && ifpaRankOf(row.ifpaData) ? <IfpaBadge data={row.ifpaData} variant="tv" className="ml-2 text-[0.9em]" /> : null;
  if (base == null) return ifpa ? <div className="mt-0.5 text-[0.65em]">{ifpa}</div> : null;

  const delta = eloOn && start != null && now != null ? now - start : 0;

  return (
    <div className="mt-0.5 text-[0.65em] font-medium tabular-nums text-white/45">
      Elo {base}
      {delta !== 0 ? (
        <>
          <span className="mx-1 text-white/30">→</span>
          <span className="text-white/80">{now}</span>
          <span className={`ml-1.5 font-bold ${delta > 0 ? "text-emerald-300" : "text-rose-300"}`}>
            ({delta > 0 ? "+" : ""}
            {delta})
          </span>
        </>
      ) : null}
      {ifpa}
    </div>
  );
}

function PlaceBadge({ place, total }: { place: number; total: number }) {
  // place 0 = 🚫 Platzhalter / Ghost (kein Platz)
  const p = total > 0 && place > 0 ? podium(place) : null;
  return (
    <span
      className={`inline-flex h-10 w-10 items-center justify-center rounded-full text-lg font-extrabold tabular-nums ${
        p ? p.badge : "bg-white/10 text-white/70"
      }`}
    >
      {place > 0 ? place : "–"}
    </span>
  );
}

// ── Fortschritt bis zum nächsten automatischen Wechsel ─────────────────────
type TabTimer = { start: number; ms: number } | null;

/** dünner Balken unten im aktiven Reiter, füllt sich bis zum Wechsel (reine CSS-Animation) */
function TabProgress({ timer }: { timer: TabTimer }) {
  if (!timer) return null;
  return <TabProgressBar key={timer.start} start={timer.start} ms={timer.ms} />;
}
function TabProgressBar({ start, ms }: { start: number; ms: number }) {
  // nur EINMAL pro Durchlauf berechnen (sonst springt der Balken bei jedem Neuladen)
  const [elapsed] = useState(() => Math.max(0, Math.min(ms, Date.now() - start)));
  const timer = { ms };
  return (
    <>
      <style>{`@keyframes tvTabProgress { from { transform: scaleX(0) } to { transform: scaleX(1) } }`}</style>
      <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-white/20" />
      <span
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] origin-left bg-white"
        style={{
          animation: `tvTabProgress ${timer.ms}ms linear forwards`,
          animationDelay: `-${elapsed}ms`,
          boxShadow: "0 0 6px rgba(255,255,255,0.8)",
        }}
      />
    </>
  );
}

/** Restsekunden im "⟳ Auto"-Knopf */
function AutoCountdown({ timer }: { timer: TabTimer }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!timer) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [timer]);
  if (!timer) return null;
  const left = Math.max(0, Math.ceil((timer.start + timer.ms - now) / 1000));
  return <span className="ml-1.5 inline-block min-w-[2.2em] tabular-nums text-emerald-200/80">{left}s</span>;
}

// 🏆 Super-Finale-Markierung (TV, dunkel): Zeilen-Klassen für Variante "bg"
function finalRowClass(fm: FinalMark, style: FinalMarkStyle): string {
  if (!fm || style !== "bg") return "";
  return fm === "in"
    ? "bg-amber-300/[0.08] outline outline-1 -outline-offset-1 outline-amber-300/40 "
    : "bg-amber-300/[0.04] outline-dashed outline-1 -outline-offset-2 outline-amber-300/60 ";
}
function FinalNameMark({ fm, style }: { fm: FinalMark; style: FinalMarkStyle }) {
  if (fm === "tie") return <span className="shrink-0 text-[0.8em]" title={FINAL_MARK_TITLES.tie}>⚖️</span>;
  // 🏆 am Namen entfernt (2026-12-13, zu unruhig) – Linie "Super-Finale" reicht
  return null;
}
function FinalHeadLine() {
  return (
    <div className="flex items-center gap-3 px-4 py-1 text-xs font-bold uppercase tracking-[0.2em] text-amber-300/90">
      <span className="h-px flex-1 bg-amber-300/50" />
      🏆 Super-Finale
      <span className="h-px flex-1 bg-amber-300/50" />
    </div>
  );
}

function RotationTable({
  rows,
  columns: allColumns,
  eloOn,
  recLookup,
  finished = false,
  corner,
  fillWidth = 0,
  odds,
}: {
  /** 🎯 Turnier-Chancen neben den Namen (nur Round the Pinball, laufend) */
  odds?: OddsResult;
  /** gewünschte Gesamtbreite (Inhalt füllt den Bildschirm) – nur für die Scroll-Ansicht ab 8 Flippern */
  fillWidth?: number;
  rows: Row[];
  columns: Column[];
  eloOn: boolean;
  recLookup: RecLookup;
  /** Inhalt für die freie Ecke über der Spielerspalte (z. B. ⚔️ Duelle des Abends) */
  corner?: React.ReactNode;
  /** Turnier beendet → nur "Pkt" (endgültig), sonst nur "vorl." (inkl. laufender Flipper) */
  finished?: boolean;
}) {
  // 🏆 Super-Finale (Top 4) – gleiche Logik wie Admin + Handy
  const finalStyle = useFinalMarkStyle();
  const fmRes = useMemo(
    () =>
      computeFinalMarks(
        rows.map((r) => ({ place: r.place, value: finished ? r.real : r.total, placeholder: !!r.placeholder, isBot: !!r.isBot })),
        { finished }
      ),
    [rows, finished]
  );
  const fmShow = fmRes.show && finalStyle !== "off";

  // gemeinsamer Takt für alle Spalten (alle wechseln gleichzeitig)
  const [recPhase, setRecPhase] = useState(0);
  useEffect(() => {
    const id = window.setTimeout(
      () => setRecPhase((p) => (p + 1) % REC_PHASES.length),
      REC_PHASE_MS[REC_PHASES[recPhase % REC_PHASES.length]]
    );
    return () => window.clearTimeout(id);
  }, [recPhase]);

  // 🧱 nachgelegte Runden: Spalten nach Block gruppieren (Kopfzeile + Trennstrich, frühere Blöcke blasser)
  const groupsOf = (cols: Column[]) => {
    const out: { block: number; count: number; done: boolean }[] = [];
    for (const c of cols) {
      const g = out[out.length - 1];
      if (g && g.block === c.block) {
        g.count++;
        g.done = g.done && c.finished;
      } else out.push({ block: c.block, count: 1, done: c.finished });
    }
    return out;
  };
  const lastBlock = allColumns.reduce((mx, c) => Math.max(mx, c.block), 0);
  const allGroups = lastBlock > 1 ? groupsOf(allColumns) : [];
  // aktueller Block = erster noch nicht fertiger (bei gleich angelegten 2 Blöcken läuft erst Block 1), sonst der letzte
  const curBlock = allGroups.find((g) => !g.done)?.block ?? lastBlock;

  // 📺 höchstens 7 Flipper sichtbar (sonst wird alles winzig): NUR der Flipper-Bereich scrollt seitlich,
  //    Platz/Spieler links und Punkte rechts bleiben stehen. Scrollt automatisch zum laufenden Block bzw.
  //    ersten offenen Flipper; ◀ ▶ blättert je 7 Flipper (Maus/Wischen geht auch).
  const MAX_COLS = 7;
  const scrollMode = allColumns.length > MAX_COLS;
  const columns = allColumns;
  const autoStart = (() => {
    if (!scrollMode) return 0;
    const maxStart = allColumns.length - MAX_COLS;
    const blockIdx = allColumns.findIndex((c) => c.block === curBlock);
    const blockLen = allColumns.filter((c) => c.block === curBlock).length;
    if (lastBlock > 1 && blockIdx >= 0 && blockLen <= MAX_COLS) return Math.min(blockIdx, maxStart);
    const open = allColumns.findIndex((c) => !c.finished);
    return open < 0 ? maxStart : Math.min(Math.max(0, open - 1), maxStart);
  })();
  // Scroll-Ansicht: Block-Punkte + Summe stecken in EINER festen Zelle (mehrere feste Zellen nebeneinander
  // lassen bei border-collapse feine Fugen, durch die man die Flipper sieht)
  const nRight = scrollMode ? 1 : (lastBlock > 1 ? lastBlock : 0) + 1;
  const tableRef = useRef<HTMLTableElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [geo, setGeo] = useState<{ c0: number; c1: number; col: number; rightW: number; rights: number[] } | null>(null);
  useLayoutEffect(() => {
    if (!scrollMode) {
      setGeo(null);
      return;
    }
    const t = tableRef.current;
    if (!t) return;
    const measure = () => {
      const tr = t.querySelector('tr[data-main="1"]') as HTMLTableRowElement | null;
      if (!tr) return;
      const cells = Array.from(tr.cells) as HTMLElement[];
      if (cells.length < 3 + nRight) return;
      const c0 = cells[0].offsetWidth;
      const c1 = cells[1].offsetWidth;
      const col = cells[2].offsetWidth;
      const rc = cells.slice(cells.length - nRight);
      const rights = rc.map((_, i) => rc.slice(i + 1).reduce((a, c) => a + c.offsetWidth, 0));
      const rightW = rc.reduce((a, c) => a + c.offsetWidth, 0);
      setGeo((prev) =>
        prev && prev.c0 === c0 && prev.c1 === c1 && prev.col === col && prev.rightW === rightW && prev.rights.join() === rights.join()
          ? prev
          : { c0, c1, col, rightW, rights }
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(t);
    return () => ro.disconnect();
  }, [scrollMode, nRight, rows.length, allColumns.length]);
  const sc = scrollMode && geo ? geo : null;
  // Flipper-Spalten verbreitern, bis die Tabelle die Zielbreite erreicht (höchstens 340 px je Spalte).
  // Hängt nur von fillWidth und den festen Spalten ab, nicht von der eigenen Breite → stabil.
  const colMin =
    sc && fillWidth > 0 ? Math.min(340, Math.max(0, Math.floor((fillWidth - sc.c0 - sc.c1 - sc.rightW) / MAX_COLS))) : 0;
  const viewW = sc ? sc.c0 + sc.c1 + MAX_COLS * sc.col + sc.rightW : undefined;
  // automatisch zum laufenden Block (nur wenn er sich ändert – Handscrollen bleibt sonst stehen)
  useEffect(() => {
    const el = scrollRef.current;
    if (!sc || !el) return;
    el.scrollTo({ left: autoStart * sc.col, behavior: "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, sc?.col]);
  const [firstVis, setFirstVis] = useState(0);
  const page = (dir: -1 | 1) => {
    const el = scrollRef.current;
    if (!sc || !el) return;
    el.scrollBy({ left: dir * MAX_COLS * sc.col, behavior: "smooth" });
  };
  // feste (sticky) Spalten brauchen einen deckenden Hintergrund
  const STICKY_BG = "#151838";
  // 1 px Schatten in Hintergrundfarbe deckt Rundungslücken; Trennlinie links als innerer Schatten
  // (Tabellen-Rahmen wandern beim Scrollen nicht mit → dort würde man die Flipper durchsehen)
  const RIGHT_BG = "#1a1d3d";
  const leftSticky = (left: number): React.CSSProperties | undefined =>
    sc ? { position: "sticky", left, zIndex: 5, background: STICKY_BG, boxShadow: `0 0 0 1px ${STICKY_BG}` } : undefined;
  const rightSticky = (k: number): React.CSSProperties | undefined =>
    sc
      ? {
          position: "sticky",
          right: sc.rights[k] ?? 0,
          zIndex: 5,
          background: RIGHT_BG,
          borderLeftColor: "transparent",
          // rechts 6 px über den Rand hinaus decken (Rundung/Tabellenrand), links 1 px
          boxShadow: `6px 0 0 0 ${RIGHT_BG}, 0 0 0 1px ${RIGHT_BG}` + (k === 0 ? ", inset 1px 0 0 rgba(255,255,255,0.12)" : ""),
        }
      : undefined;

  const blockGroups = lastBlock > 1 ? groupsOf(columns) : [];
  const blockStartCol = (i: number) => lastBlock > 1 && i > 0 && columns[i - 1].block !== columns[i].block;
  const oldBlock = (c: Column) => lastBlock > 1 && c.block < curBlock;

  return (
    <div className="overflow-hidden rounded-3xl bg-white/[0.04] ring-1 ring-white/10 shadow-2xl backdrop-blur">
      {scrollMode ? (
        <div
          className="flex items-center justify-center gap-4 pb-4 pt-4 text-2xl font-semibold text-white/75"
          // mittig über dem Flipper-Bereich (nicht über der ganzen Tabelle)
          style={sc ? { width: viewW, paddingLeft: sc.c0 + sc.c1, paddingRight: sc.rightW } : undefined}
        >
          <button
            type="button"
            onClick={() => page(-1)}
            disabled={firstVis <= 0}
            className="rounded-xl bg-white/15 px-5 py-2 text-3xl font-black leading-none text-white ring-1 ring-white/20 hover:bg-white/25 disabled:opacity-25"
          >
            ◀
          </button>
          <span className="tabular-nums">
            Flipper {firstVis + 1}–{Math.min(firstVis + MAX_COLS, allColumns.length)} von {allColumns.length}
          </span>
          <button
            type="button"
            onClick={() => page(1)}
            disabled={firstVis + MAX_COLS >= allColumns.length}
            className="rounded-xl bg-white/15 px-5 py-2 text-3xl font-black leading-none text-white ring-1 ring-white/20 hover:bg-white/25 disabled:opacity-25"
          >
            ▶
          </button>
        </div>
      ) : null}
      {/* feste Basisgröße – das Einpassen auf den Bildschirm übernimmt scale() */}
      <div className="relative" style={sc ? { width: viewW } : undefined}>
      {sc ? (
        // deckende Leiste über dem rechten Rand des Punkte-Kastens (verdeckt die letzten Pixel der Tabelle darunter)
        <div
          aria-hidden
          className="pointer-events-none absolute right-0 top-0 z-20"
          style={{ width: 4, bottom: 24, background: RIGHT_BG }}
        />
      ) : null}
      <div
        ref={scrollRef}
        style={sc ? { width: viewW, overflowX: "auto", overflowY: "hidden", paddingBottom: 18, marginBottom: 6 } : undefined}
        onScroll={(e) => {
          if (!sc) return;
          const v = Math.round((e.currentTarget as HTMLDivElement).scrollLeft / sc.col);
          setFirstVis((prev) => (prev === v ? prev : v));
        }}
      >
      <table
        ref={tableRef}
        // Scroll-Ansicht: getrennte Ränder – bei border-collapse setzt Chrome feste (sticky) Zellen ein paar Pixel
        // daneben, dann sieht man die Flipper durch. Zeilenlinien dann an den Zellen statt an der Zeile.
        className={
          (scrollMode
            ? "w-max border-separate border-spacing-0 [&_tbody_tr>td]:border-t [&_tbody_tr>td]:border-white/[0.07]"
            : "w-full border-collapse") + " text-[20px]"
        }
      >
        <thead>
          {lastBlock > 1 && blockGroups.length >= 1 ? (
            <tr>
              <th colSpan={2} style={leftSticky(0)} />
              {blockGroups.map((g, i) => (
                <th
                  key={`${g.block}-${i}`}
                  colSpan={g.count}
                  className={"px-2 pt-3 " + (i > 0 ? "border-l-2 border-sky-300/30" : "")}
                >
                  <div
                    className={
                      "mx-auto w-fit rounded-full px-3 py-0.5 text-xs font-bold uppercase tracking-widest ring-1 " +
                      (g.block < curBlock
                        ? "bg-white/5 text-white/45 ring-white/15"
                        : "bg-sky-500/20 text-sky-200 ring-sky-300/40")
                    }
                  >
                    🧱 Block {g.block}
                    {g.done ? " ✓" : ""}
                  </div>
                </th>
              ))}
              {/* über den Block-Punktespalten + der Summe */}
              <th colSpan={scrollMode ? 1 : lastBlock + 1} style={rightSticky(0) && { ...rightSticky(0), right: 0 }} className={"border-l border-white/10 bg-white/[0.04] px-2 " + (scrollMode ? "pt-6" : "pt-3")}>
                <div className="text-center text-xs font-semibold uppercase tracking-widest text-white/40">Punkte</div>
              </th>
            </tr>
          ) : null}
          <tr className="align-bottom">
            {corner ? (
              <th colSpan={2} style={leftSticky(0)} className="px-3 pb-3 pt-4 text-left align-top font-normal">
                {/* freie Ecke: Duelle des Abends (feste Breite, Text bricht um) */}
                <div className="w-[16em] whitespace-normal">{corner}</div>
              </th>
            ) : (
              <>
                <th className="px-3 pb-3 pt-4" style={leftSticky(0)} />
                <th className="px-3 pb-3 pt-4" style={sc ? leftSticky(sc.c0) : undefined} />
              </>
            )}
            {columns.map((c, ci) => (
              <th
                key={c.matchId}
                style={scrollMode && colMin > 0 ? { minWidth: colMin } : undefined}
                className={
                  "px-2 pb-2 pt-3 text-center font-normal" +
                  (blockStartCol(ci) ? " border-l-2 border-sky-300/30" : "")
                }
              >
                <div className={"mx-auto flex w-[8.5em] flex-col items-center gap-0.5" + (oldBlock(c) ? " opacity-60" : "")}>
                  {/* Flipper-Icon */}
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-lg text-xl ring-1 ${
                      c.finished ? "bg-white/10 ring-white/20" : "bg-indigo-500/20 ring-indigo-300/40"
                    }`}
                  >
                    {c.machineIcon ?? (
                      <span className="text-sm font-bold text-white/80">{initials(c.machineName)}</span>
                    )}
                  </span>
                  <div className="w-full truncate text-[0.95em] font-bold text-white" title={c.machineName}>
                    {c.machineName}
                  </div>
                  {c.finished ? (
                    <div className="text-xs uppercase tracking-wider text-white/40">✓ fertig</div>
                  ) : null}
                  {/* Highscore: Turnier immer, darunter Rekord ⇄ 30 Tage (je 7 s) */}
                  <ColumnScoreBox c={c} rec={recLookup(c.machineName)} phase={recPhase} />
                </div>
              </th>
            ))}
            {scrollMode ? (
              // eine feste Zelle: B1 B2 … PKT nebeneinander
              <th style={rightSticky(0)} className="w-px whitespace-nowrap px-2 pb-3 pt-4 text-xs font-semibold uppercase tracking-normal">
                <div className="flex items-end justify-end">
                  {lastBlock > 1
                    ? Array.from({ length: lastBlock }, (_, i) => (
                        <span
                          key={`bp-${i}`}
                          className={"w-[44px] text-right " + (i + 1 < curBlock ? "text-white/40" : "text-sky-200/80")}
                          title={`Punkte aus Block ${i + 1}`}
                        >
                          B{i + 1}
                        </span>
                      ))
                    : null}
                  <span className={"w-[64px] text-right " + (finished ? "text-white/60" : "text-emerald-300/80")}>
                    {finished ? "Pkt" : "vorl."}
                  </span>
                </div>
              </th>
            ) : (
              <>
            {/* 🧱 Punkte je Block (nur bei nachgelegten Runden), danach die Summe */}
            {lastBlock > 1
              ? Array.from({ length: lastBlock }, (_, i) => (
                  <th
                    key={`bp-${i}`}
                    style={rightSticky(i)}
                    className={
                      "w-px whitespace-nowrap bg-white/[0.04] px-2 pb-3 pt-4 text-right text-xs font-semibold uppercase tracking-normal " +
                      (i === 0 ? "border-l border-white/10 " : "") +
                      (i + 1 < curBlock ? "text-white/40" : "text-sky-200/80")
                    }
                    title={`Punkte aus Block ${i + 1}`}
                  >
                    B{i + 1}
                  </th>
                ))
              : null}
            {/* nur EINE Punktespalte: vor dem Ende "vorl." (vorläufig), danach "Pkt" (endgültig) */}
            <th
              style={rightSticky(nRight - 1)}
              className={
                "w-px whitespace-nowrap border-l border-white/10 bg-white/[0.04] px-2 pb-3 pt-4 text-right text-xs font-semibold uppercase tracking-normal " + // w-px = nur so breit wie nötig
                (finished ? "text-white/60" : "text-emerald-300/80")
              }
            >
              {finished ? "Pkt" : "vorl."}
            </th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, idx) => {
            const p = r.total > 0 ? podium(r.place) : null;
            const fm = fmShow ? fmRes.marks[idx] : null;
            return (
              <Fragment key={r.id}>
              {fmShow && finalStyle === "line" && idx === 0 ? (
                <tr>
                  <td colSpan={999} className="p-0">
                    <FinalHeadLine />
                  </td>
                </tr>
              ) : null}
              <tr
                data-main="1"
                className={`group border-t border-white/[0.07] transition-colors hover:bg-indigo-500/30 hover:outline hover:outline-[3px] hover:-outline-offset-[3px] hover:outline-indigo-300 ${r.placeholder ? "opacity-40 " : ""}${finalRowClass(fm, finalStyle)}${
                  p ? `bg-gradient-to-r ${p.row} to-transparent` : ""
                }`}
              >
                {/* w-px = Platz- und Spielerspalte nur so breit wie nötig → übriger Platz geht an die Flipper-Spalten */}
                <td className="relative w-px py-2 pl-4 pr-2" style={leftSticky(0)}>
                  {p ? <span className={`absolute inset-y-1 left-0 w-1.5 rounded-r ${p.bar}`} /> : null}
                  <PlaceBadge place={r.place} total={r.total} />
                </td>
                <td className="w-px px-3 py-2" style={sc ? leftSticky(sc.c0) : undefined}>
                  <div className="flex max-w-[17em] items-center gap-3">
                    <PlayerAvatar row={r} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-bold leading-tight transition-colors group-hover:text-indigo-100">
                          {r.name}
                        </span>
                        {odds && !r.placeholder ? <OddsChip odds={odds} id={r.id} name={r.name} provPoints={r.total} dark /> : null}
                        <RankChangeBadge delta={r.rankDelta} variant="tv" />
                        <FinalNameMark fm={fm} style={finalStyle} />
                        <StreakFire n={r.streak} mode={r.streakMode} variant="tv" />
                        <PauseBadge count={r.pauses} dark />
                        <TpChip tp={r.tp} bonus={r.tpBonus} />
                      </div>
                      <EloLine row={r} eloOn={eloOn} />
                    </div>
                  </div>
                </td>
                {columns.map((c, ci) => {
                  const cell = c.cells[r.id];
                  // 🧱 Trennstrich vor jedem neuen Block, frühere Blöcke etwas blasser
                  const blockCls =
                    (blockStartCol(ci) ? " border-l-2 border-sky-300/30" : "") + (oldBlock(c) ? " opacity-60" : "");
                  if (!cell && c.activePlayerId === r.id) {
                    // ▶ spielt gerade an diesem Flipper
                    return (
                      <td key={c.matchId} className={"px-1.5 py-1.5 text-center" + blockCls}>
                        <div className="mx-auto flex w-[7.5em] flex-col items-center justify-center rounded-xl bg-sky-500/20 px-2 py-1 ring-2 ring-sky-400/80 shadow-[0_0_16px_rgba(56,189,248,0.45)]">
                          <span className="animate-pulse text-[1.1em] font-extrabold text-sky-300">▶</span>
                          <span className="text-[0.65em] font-semibold uppercase tracking-wider text-sky-200">
                            spielt
                          </span>
                        </div>
                      </td>
                    );
                  }
                  if (!cell) {
                    return (
                      <td key={c.matchId} className={"px-2 py-2 text-center text-white/15" + blockCls}>
                        ·
                      </td>
                    );
                  }
                  const cp = podium(cell.place);
                  return (
                    <td key={c.matchId} className={"px-1.5 py-1.5 text-center" + blockCls}>
                      <div
                        className={`mx-auto w-[7.5em] rounded-xl px-2 py-1 transition-transform group-hover:scale-105 ${
                          cell.provisional
                            ? "bg-emerald-400/15 ring-1 ring-emerald-300/50"
                            : "bg-white/[0.06] group-hover:bg-white/[0.16] group-hover:ring-1 group-hover:ring-indigo-200/60"
                        }`}
                      >
                        <div className="flex items-center justify-center gap-1.5">
                          <span
                            className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-[0.8em] font-extrabold tabular-nums ${
                              cp ? cp.badge : "bg-white/10 text-white/80"
                            }`}
                          >
                            {cell.place}.
                          </span>
                        </div>
                        {cell.score != null ? (
                          <div
                            className={`mt-0.5 text-[0.7em] tabular-nums ${
                              cell.provisional ? "text-emerald-200/90" : "text-white/55 group-hover:text-white"
                            }`}
                          >
                            {scoreFmt.format(cell.score)}
                          </div>
                        ) : null}
                      </div>
                    </td>
                  );
                })}
                {scrollMode ? (
                  <td style={rightSticky(0)} className="w-px whitespace-nowrap px-2 py-2 tabular-nums">
                    <div className="flex items-baseline justify-end">
                      {lastBlock > 1
                        ? Array.from({ length: lastBlock }, (_, i) => {
                            const bp = r.blockPts?.[i];
                            const v = bp ? (finished ? bp.real : bp.total) : 0;
                            return (
                              <span
                                key={`bp-${i}`}
                                className={
                                  "w-[44px] text-right text-[1.05em] font-bold " +
                                  (i + 1 < curBlock ? "text-white/45" : "text-sky-100/90")
                                }
                              >
                                {v}
                              </span>
                            );
                          })
                        : null}
                      <span
                        className={`w-[64px] text-right text-[1.4em] font-extrabold ${
                          !finished && r.extra > 0 ? "text-emerald-300" : "text-white"
                        }`}
                      >
                        {finished ? r.real : r.total}
                      </span>
                    </div>
                  </td>
                ) : (
                  <>
                {lastBlock > 1
                  ? Array.from({ length: lastBlock }, (_, i) => {
                      const bp = r.blockPts?.[i];
                      const v = bp ? (finished ? bp.real : bp.total) : 0;
                      return (
                        <td
                          key={`bp-${i}`}
                          style={rightSticky(i)}
                          className={
                            "w-px whitespace-nowrap bg-white/[0.04] px-2 py-2 text-right text-[1.05em] font-bold tabular-nums " +
                            (i === 0 ? "border-l border-white/10 " : "") +
                            (i + 1 < curBlock ? "text-white/45" : "text-sky-100/90")
                          }
                        >
                          {v}
                        </td>
                      );
                    })
                  : null}
                <td
                  style={rightSticky(nRight - 1)}
                  className={`w-px whitespace-nowrap border-l border-white/10 bg-white/[0.04] px-2.5 py-2 text-right text-[1.4em] font-extrabold tabular-nums ${
                    !finished && r.extra > 0 ? "text-emerald-300" : "text-white"
                  }`}
                >
                  {finished ? r.real : r.total}
                </td>
                  </>
                )}
              </tr>
              {fmShow && finalStyle === "line" && idx === fmRes.cutAfter ? (
                <tr>
                  <td colSpan={999} className="p-0">
                    <div className="mx-4 h-px bg-amber-300/50" />
                  </td>
                </tr>
              ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      </div>
      </div>
    </div>
  );
}

// ── Match-Ansicht (Matchplay / Swiss / Round Robin) ─────────────────────────

type MatchViewData = {
  current: RoundBlock | null;
  archive: RoundBlock[];
  sitOut: string[];
  perCycle: number | null;
  bars: MainRoundBar[];
  matchSize: number;
  playersCount: number;
  history: Record<string, { round: number; points: number }[]>;
  roundPointsMax: number;
};

const pctFmt = (v: number | null) =>
  v == null ? "–" : `${v.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;

function MatchTvView({
  rivalry,
  defenders,
  lastWinners,
  ticker,
  recLookup,
  pbLookup,
  mv,
  rows,
  eloOn,
  tab,
  superFinal,
  liveFinal,
  series,
  isFinished,
  race,
  tickerSide = false,
}: {
  /** 🧪 Live-Ticker neben dem Leaderboard (eigene Spalte) statt darunter */
  tickerSide?: boolean;
  /** ⚔️ Gegner-Duell-Hinweise (null = aus) */
  rivalry?: Record<string, RivalryInsight> | null;
  /** 🛡️ laufendes Match → Titelverteidiger */
  defenders?: Record<string, { playerId: string; at: string | null }>;
  /** 🏅 laufendes Match → Sieger des letzten Aufeinandertreffens */
  lastWinners?: Record<string, { playerId: string; at: string | null; machine: string | null }>;
  /** 📣 Live-Ticker (rechte Spalte unter dem Rundenfortschritt) */
  ticker?: React.ReactNode;
  recLookup: RecLookup;
  pbLookup: PbLookup;
  mv: MatchViewData;
  rows: Row[];
  eloOn: boolean;
  tab: TvTab;
  superFinal: SuperFinalRank[] | null;
  /** 🔥 laufendes Superfinale: ersetzt die aktuelle Runde */
  liveFinal?: LiveFinal | null;
  series: SeriesData | null;
  isFinished: boolean;
  /** 📈 Verlauf-Graph (fertig gerendert) */
  race?: React.ReactNode;
}) {
  // 🏆 Super-Finale (Top 4) – gleiche Logik wie Admin + Handy
  const finalStyle = useFinalMarkStyle();
  const fmRes = useMemo(
    () =>
      computeFinalMarks(
        rows.map((r) => ({ place: r.place, value: r.real, placeholder: !!r.placeholder, isBot: !!r.isBot })),
        { finished: isFinished }
      ),
    [rows, isFinished]
  );
  const fmShow = fmRes.show && finalStyle !== "off";
  const rowById: Record<string, Row> = {};
  for (const r of rows) rowById[r.id] = r;
  const cur = mv.current;
  // 📊 Schalter je Gerät: Siege-Zeilen (Turnier · Flipper · Flipper im Format) ein-/ausblenden
  // Standard: aus (nur wer einschaltet, sieht die Zeilen)
  const [showWins, setShowWins] = useState(false);
  useEffect(() => {
    try {
      if (window.localStorage.getItem("pb_tvWinsLines") === "1") setShowWins(true);
    } catch {
      /* ignore */
    }
  }, []);
  const toggleWins = () => {
    setShowWins((on) => {
      try {
        window.localStorage.setItem("pb_tvWinsLines", on ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !on;
    });
  };

  return (
    <div
      className={`grid w-[1640px] gap-6 ${
        tickerSide ? "grid-cols-[minmax(0,1fr)_400px_400px]" : "grid-cols-[minmax(0,1fr)_460px]"
      }`}
    >
      {/* LINKS: Siegerehrung / Superfinale / Archiv / aktuelle Runde */}
      <div className="min-w-0">
        {tab === "podium" ? (
          <PodiumView rows={rows} eloOn={eloOn} />
        ) : tab === "superfinal" && superFinal ? (
          <SuperFinalView ranking={superFinal} rows={rows} />
        ) : tab === "series" && series ? (
          <SeriesView series={series} rows={rows} isFinished={isFinished} />
        ) : tab === "race" && race ? (
          race
        ) : tab === "archive" ? (
          <ArchiveView blocks={mv.archive} rowById={rowById} />
        ) : tab === "current" && liveFinal ? (
          <SuperFinalLiveView final={liveFinal} rowById={rowById} />
        ) : !cur ? (
          <div className="rounded-3xl bg-white/[0.04] p-16 text-center text-2xl text-white/50 ring-1 ring-white/10">
            Noch keine Runde gestartet
          </div>
        ) : (
          <>
            <div className="mb-4 flex items-end justify-between">
              <div className="text-4xl font-extrabold tracking-tight">
                Runde {cur.number}
                {mv.perCycle ? (
                  <span className="ml-3 inline-flex items-center gap-3 align-middle text-xl font-semibold text-white/40">
                    · Hauptrunde {Math.ceil(cur.number / mv.perCycle)}
                    <MainRoundMini
                      bar={mv.bars.find((b) => b.label === `Hauptrunde ${Math.ceil(cur.number / mv.perCycle!)}`) ?? null}
                    />
                  </span>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                {/* 📊 Siege-Zeilen an/aus (merkt sich dieses Gerät) */}
                <button
                  type="button"
                  onClick={toggleWins}
                  className={`rounded-full px-4 py-1 text-base font-semibold ring-1 transition ${
                    showWins ? "bg-white/10 text-white/80 ring-white/20" : "bg-transparent text-white/40 ring-white/10"
                  }`}
                  title="Siege im Turnier / am Flipper / am Flipper im Format ein- oder ausblenden"
                >
                  📊 Siege {showWins ? "an" : "aus"}
                </button>
                <div
                  className={`rounded-full px-4 py-1 text-base font-semibold ${
                    cur.finished ? "bg-emerald-400/15 text-emerald-300" : "bg-sky-400/15 text-sky-300"
                  }`}
                >
                  {cur.finished
                    ? "✓ Runde abgeschlossen – nächste Runde folgt"
                    : `${cur.matches.filter((m) => m.finished).length} / ${cur.matches.length} Matches fertig`}
                </div>
              </div>
            </div>

            {/* 1–4 Matches: 2 Spalten (breitere Karten, nichts abgeschnitten); ab 5: 3 Spalten (sonst 3 Zeilen → kleiner gezoomt) */}
            <div className={`grid gap-4 ${cur.matches.length <= 4 ? "grid-cols-2" : "grid-cols-3"}`}>
              {cur.matches.map((m) => (
                <MatchCardView
                  key={m.matchId}
                  m={m}
                  rivalry={rivalry && !m.finished ? bestInsightForMatch(m.players.map((p) => p.id), rivalry) : null}
                  defender={!m.finished ? defenders?.[m.matchId] ?? null : null}
                  lastWinner={!m.finished ? lastWinners?.[m.matchId] ?? null : null}
                  rowById={rowById}
                  rec={recLookup(m.machineName)}
                  pb={(playerId) => pbLookup(playerId, m.machineName, m.matchId)}
                  showWins={showWins}
                />
              ))}
            </div>

            {mv.sitOut.length > 0 ? (
              <div className="mt-4 flex items-center gap-3 rounded-2xl bg-white/[0.04] px-5 py-3 text-lg ring-1 ring-white/10">
                <span className="text-white/50">setzt aus:</span>
                {mv.sitOut.map((id) => {
                  const r = rowById[id];
                  return r ? (
                    <span key={id} className="flex items-center gap-2 font-semibold">
                      <PlayerAvatar row={r} size="h-8 w-8 text-base" />
                      {r.name}
                      {r.isBot ? <BotEloBadge variant="tv" elo={r.eloNow ?? r.eloStart} kind={r.botKind} owner={r.botOwner} /> : null}
                    </span>
                  ) : null;
                })}
              </div>
            ) : null}
          </>
        )}
      </div>

      {/* RECHTS: Leaderboard + Rundenfortschritt (immer sichtbar) */}
      <div className="flex flex-col gap-5">
        <div className="overflow-hidden rounded-3xl bg-white/[0.04] shadow-2xl ring-1 ring-white/10">
          <div className="flex items-center justify-between px-5 pb-2 pt-4 text-sm font-semibold uppercase tracking-widest text-white/40">
            <span>Leaderboard</span>
            <span>Pkt</span>
          </div>
          {rows.map((r, idx) => {
            const p = r.real > 0 ? podium(r.place) : null;
            const fm = fmShow ? fmRes.marks[idx] : null;
            return (
              <Fragment key={r.id}>
              {fmShow && finalStyle === "line" && idx === 0 ? <FinalHeadLine /> : null}
              <div
                className={`relative flex items-center gap-3 border-t border-white/[0.07] px-4 py-1 ${r.placeholder ? "opacity-40 " : ""}${finalRowClass(fm, finalStyle)}${
                  p ? `bg-gradient-to-r ${p.row} to-transparent` : ""
                }`}
              >
                {p ? <span className={`absolute inset-y-1 left-0 w-1.5 rounded-r ${p.bar}`} /> : null}
                <PlaceBadge place={r.place} total={r.real} />
                <PlayerAvatar row={r} />
                <div className="min-w-0 flex-1 text-[20px]">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-bold leading-tight">{r.name}</span>
                    <RankChangeBadge delta={r.rankDelta} variant="tv" />
                    <FinalNameMark fm={fm} style={finalStyle} />
                    <StreakFire n={r.streak} mode={r.streakMode} variant="tv" />
                    <PauseBadge count={r.pauses} dark />
                    <TpChip tp={r.tp} bonus={r.tpBonus} />
                  </div>
                  <EloLine row={r} eloOn={eloOn} />
                </div>
                {/* Verlauf: Punkte pro Runde (wie im Admin-Leaderboard) */}
                <div className="shrink-0" title="Punkte pro Runde">
                  <RoundPointsBars
                    items={mv.history[r.id] ?? []}
                    scaleMax={mv.roundPointsMax}
                    width={96}
                    height={28}
                  />
                </div>
                <div className="w-12 text-right text-[28px] font-extrabold tabular-nums">{r.real}</div>
              </div>
              {fmShow && finalStyle === "line" && idx === fmRes.cutAfter ? <div className="mx-4 h-px bg-amber-300/50" /> : null}
              </Fragment>
            );
          })}
        </div>

        {ticker && !tickerSide ? <div>{ticker}</div> : null}
      </div>

      {/* 🧪 Layout "Ticker daneben": eigene Spalte rechts */}
      {ticker && tickerSide ? <div className="min-w-0">{ticker}</div> : null}
    </div>
  );
}

const REC_PHASES = ["best", "month"] as const;
// Anzeigedauer des unteren Kästchens: Rekord und 30 Tage je 7 s
const REC_PHASE_MS: Record<(typeof REC_PHASES)[number], number> = { best: 7000, month: 7000 };

type ScoreBox = {
  label: string;
  icon: string;
  score: number | null;
  holder: string;
  cls: string;
  tone: string;
  sub: string;
  /** Rekord/30 Tage: Halter + Datum nur beim Drüberfahren mit der Maus */
  hoverOnly?: boolean;
  at?: string | null;
};

const recDateFmt = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

function ScoreBoxView({ box, showLabel, fade }: { box: ScoreBox; showLabel: boolean; fade?: boolean }) {
  const date = box.at && Number.isFinite(new Date(box.at).getTime()) ? recDateFmt.format(new Date(box.at)) : null;
  const hoverText = [box.holder, date ? `am ${date}` : null].filter(Boolean).join(" · ");
  return (
    <div
      className={`${fade ? "tv-recfade " : ""}group relative mt-2.5 w-full rounded-xl px-2 py-0.5 ring-1 ${box.score != null ? box.cls : "bg-white/5 ring-white/10"}`}
      title={box.hoverOnly && hoverText ? hoverText : undefined}
    >
      {showLabel ? (
        <span className="absolute -top-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#1a1d3a] px-1.5 text-[10px] font-semibold uppercase leading-4 tracking-wider text-white/60 ring-1 ring-white/15">
          {box.label}
        </span>
      ) : null}
      {box.score != null ? (
        <>
          {/* Allzeit / 30 Tage bewusst mager, damit der Turnier-Highscore heraussticht */}
          <div className={`tabular-nums ${box.hoverOnly ? "text-[0.7em] font-normal" : "text-[0.95em] font-extrabold"} ${box.tone}`}>
            {box.icon} {scoreFmt.format(box.score)}
          </div>
          {box.hoverOnly ? (
            hoverText ? (
              <span className="pointer-events-none absolute left-1/2 top-full z-30 mt-1 hidden -translate-x-1/2 whitespace-nowrap rounded-full bg-[#1a1d3a] px-2.5 py-0.5 text-xs font-semibold text-white ring-1 ring-white/25 shadow-lg group-hover:block">
                {hoverText}
              </span>
            ) : null
          ) : (
            <div className={`truncate text-xs font-semibold ${box.sub}`} title={box.holder}>
              {box.holder}
            </div>
          )}
        </>
      ) : (
        <div className="text-xs leading-[2.2] text-white/30">noch offen</div>
      )}
    </div>
  );
}

/**
 * Rotation-Spaltenkopf:
 * oben immer der Turnier-Highscore (gelb), darunter im Wechsel (je 7 s)
 * Allzeit-Rekord der Location (gold) und 30-Tage-Highscore (blau).
 * Fehlt einer davon, bleibt der andere stehen; fehlen beide (Timeplay/DYP, ohne Location,
 * Flipper nie gespielt), gibt es nur das Turnier-Kästchen.
 */
function ColumnScoreBox({ c, rec, phase }: { c: Column; rec: ReturnType<RecLookup>; phase: number }) {
  const tour: ScoreBox = { label: "Turnier Highscore", icon: "🏆", score: c.highscore, holder: c.holder, cls: "bg-amber-400/20 ring-2 ring-amber-300/70 shadow-[0_0_14px_rgba(251,191,36,0.25)]", tone: "text-amber-200", sub: "text-amber-50/90" };

  const want = REC_PHASES[phase % REC_PHASES.length];
  const kind = want === "best" ? (rec?.best ? "best" : "month") : rec?.month ? "month" : "best";
  const r = kind === "best" ? rec?.best : rec?.month;
  const lower: ScoreBox | null = r
    ? kind === "best"
      ? { label: "Allzeit Highscore", icon: "👑", score: r.score, holder: r.holder ?? "", cls: "bg-white/[0.03] ring-white/10", tone: "text-yellow-100/60", sub: "text-yellow-50/60", hoverOnly: true, at: r.at ?? null }
      : { label: "30 Tage Highscore", icon: "📅", score: r.score, holder: r.holder ?? "", cls: "bg-white/[0.03] ring-white/10", tone: "text-sky-100/60", sub: "text-sky-50/60", hoverOnly: true, at: r.at ?? null }
    : null;

  return (
    <>
      <ScoreBoxView box={tour} showLabel />
      {lower ? (
        <div key={lower.label} className="w-full">
          <ScoreBoxView box={lower} showLabel fade />
        </div>
      ) : null}
    </>
  );
}

/** Match-Karte: Zeile mit Allzeit-Rekord + 30-Tage-Highscore */
function CardRecords({ rec }: { rec: ReturnType<RecLookup> }) {
  const on = useBadgeOn("badge:records");
  if (!rec || !on) return null;
  const item = (icon: string, label: string, r: ShownRecord | null, tone: string) => (
    <div className="flex min-w-0 items-baseline gap-1.5">
      <span>{icon}</span>
      <span className="text-xs uppercase tracking-wider text-white/40">{label}</span>
      <span className={`font-bold tabular-nums ${tone}`}>{r ? scoreFmt.format(r.score) : "—"}</span>
      {r?.holder ? <span className="truncate text-white/60">· {r.holder}</span> : null}
    </div>
  );
  return (
    <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 border-b border-white/[0.07] bg-white/[0.03] px-4 py-1.5 text-sm">
      {item("🏆", "Rekord", rec.best, "text-amber-200")}
      {item("📅", "30 Tage", rec.month, "text-sky-200")}
    </div>
  );
}

function MatchCardView({
  m,
  rivalry,
  defender,
  lastWinner,
  rowById,
  rec,
  pb,
  showWins = true,
}: {
  m: MatchCard;
  rivalry?: RivalryInsight | null;
  /** 🛡️ Titelverteidiger dieses Matches */
  defender?: { playerId: string; at: string | null } | null;
  /** 🏅 Sieger des letzten Aufeinandertreffens */
  lastWinner?: { playerId: string; at: string | null; machine: string | null } | null;
  rowById: Record<string, Row>;
  rec: ReturnType<RecLookup>;
  pb: (playerId: string) => ReturnType<PbLookup>;
  /** Siege-Zeilen (Turnier · Flipper · Flipper im Format) zeigen */
  showWins?: boolean;
}) {
  const premiereOn = useBadgeOn("badge:premiere"); // 🏷️ 🎰 Premiere an/aus (Dauerhafte Anzeigen)
  const favOn = useBadgeOn("badge:favorite");
  const chanceOn = useBadgeOn("badge:chance"); // 📈 Siegchance
  const defenderOn = useBadgeOn("badge:defender"); // 🛡️ Titelverteidiger
  const lastWinnerOn = useBadgeOn("badge:lastWinner"); // 🏅 Letzter Sieger
  const ifpaOnCard = useBadgeOn("player:ifpa"); // 🌍 IFPA-Weltrang am Namen
  return (
    <div
      className={`overflow-hidden rounded-3xl ${
        m.finished
          ? "bg-white/[0.03] ring-1 ring-white/10"
          : "bg-indigo-500/[0.10] ring-2 ring-sky-400/50 shadow-[0_0_24px_rgba(56,189,248,0.18)]"
      }`}
    >
      {/* Kopf: Flipper */}
      <div className="flex items-center gap-3 border-b border-white/[0.07] px-4 py-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-2xl ring-1 ring-white/15">
          {m.machineIcon ?? <span className="text-base font-bold text-white/80">{initials(m.machineName)}</span>}
        </span>
        <div className="min-w-0 flex-1 truncate text-xl font-bold">{m.machineName}</div>
        {/* läuft: kräftig mit langsam pulsierendem Punkt · fertig: dezent mit Haken */}
        {m.finished ? (
          <span className="shrink-0 rounded-full bg-white/[0.06] px-3 py-0.5 text-xs font-semibold uppercase tracking-wider text-white/45 ring-1 ring-white/10">
            ✓ fertig
          </span>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-sky-400/20 px-3 py-0.5 text-xs font-bold uppercase tracking-wider text-sky-200 ring-1 ring-sky-300/50">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full rounded-full bg-sky-300 opacity-75" style={{ animation: "tvLivePing 2s ease-out infinite" }} />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-sky-300" />
            </span>
            läuft
          </span>
        )}
      </div>
      <CardRecords rec={rec} />
      {rivalry ? (
        <div className="px-4 pt-2">
          <RivalryBadge insight={rivalry} variant="tv" nameOf={(pid) => rowById[pid]?.name ?? "?"} />
        </div>
      ) : null}

      {/* Spieler in Startreihenfolge */}
      <div className="space-y-1.5 p-3">
        {m.players.map((p) => {
          const r = rowById[p.id];
          if (!r) return null;
          const pod = p.position != null ? podium(p.position) : null;
          const isWinner = m.finished && p.position === 1;
          const myPb = pb(p.id);
          const pbBeaten = myPb?.before != null && myPb.today != null && myPb.today > myPb.before;
          return (
            <div
              key={p.id}
              className={`flex items-center gap-3 rounded-2xl px-3 py-2 ${
                p.active
                  ? "bg-sky-500/20 ring-2 ring-sky-400/80 shadow-[0_0_16px_rgba(56,189,248,0.35)]"
                  : isWinner
                  ? "bg-amber-400/10 ring-1 ring-amber-300/40"
                  : "bg-white/[0.04]"
              }`}
            >
              <PlayerAvatar row={r} size="h-9 w-9 text-lg" />
              <div className="min-w-0 flex-1">
                {/* flex-wrap: wird es eng, rutschen Siegchance/Favorit in die nächste Zeile – der Name bleibt immer sichtbar */}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="min-w-0 max-w-full truncate text-lg font-bold">{r.name}</span>
                  {r.isBot ? (
                    <BotEloBadge variant="tv" elo={r.eloNow ?? r.eloStart} kind={r.botKind} owner={r.botOwner} className="text-sm" />
                  ) : (r.eloNow ?? r.eloStart) != null ? (
                    <span className="shrink-0 text-sm font-normal tabular-nums text-white/40">
                      Elo {Math.round((r.eloNow ?? r.eloStart) as number)}
                    </span>
                  ) : null}
                  {ifpaOnCard && !r.isBot ? <IfpaBadge data={r.ifpaData} variant="tv" className="text-sm" /> : null}
                  <StreakFire n={r.streak} mode={r.streakMode} variant="tv" />
                  <PauseBadge count={r.pauses} dark />
                  {defenderOn && defender && defender.playerId === String(p.id) ? (
                    <DefenderBadge variant="tv" at={defender.at} machine={m.machineName} />
                  ) : null}
                  {lastWinnerOn && lastWinner && lastWinner.playerId === String(p.id) ? (
                    <LastWinnerBadge variant="tv" at={lastWinner.at} machine={lastWinner.machine} />
                  ) : null}
                  {/* 🎰 Premiere in der Namenszeile (in der Bestwert-Zeile hat es die Zeile verschoben) */}
                  {myPb?.premiere && premiereOn ? (
                    <span className="inline-flex shrink-0 items-center rounded-full bg-pink-500/25 px-2.5 py-0.5 text-sm font-semibold text-pink-200 ring-1 ring-pink-300/40">
                      🎰 Premiere
                    </span>
                  ) : null}
                  {p.favorite && favOn ? (
                    <span
                      className="inline-flex shrink-0 items-center rounded-full bg-amber-400/20 px-2.5 py-0.5 text-sm font-bold text-amber-200 ring-1 ring-amber-300/60 drop-shadow-[0_0_6px_rgba(251,191,36,0.45)]"
                      title={p.favoriteTitle ?? "Favorit"}
                    >
                      ★ Favorit
                    </span>
                  ) : null}
                </div>
                {/* 📈 Siegchance als Balken (wie im Admin) */}
                {p.chance != null && chanceOn ? (
                  <div className={"mt-1 flex items-center gap-2 text-sm tabular-nums " + (p.chanceFrozen ? "opacity-60" : "")} title={p.chanceTitle}>
                    <div className="h-2 w-36 shrink-0 overflow-hidden rounded-full bg-white/10">
                      <div
                        className={
                          "h-full rounded-full " +
                          (p.chanceTone === "top" ? "bg-emerald-400" : p.chanceTone === "low" ? "bg-rose-400" : "bg-white/40")
                        }
                        style={{ width: `${Math.round(p.chance * 100)}%` }}
                      />
                    </div>
                    <span
                      className={
                        "shrink-0 whitespace-nowrap " +
                        (p.chanceTone === "top"
                          ? "font-bold text-emerald-300"
                          : p.chanceTone === "low"
                          ? "font-bold text-rose-300"
                          : "font-semibold text-white/70")
                      }
                    >
                      {Math.round(p.chance * 100)} %
                    </span>
                    <span className="text-white/40">
                      Siegchance
                      {p.chanceFrozen && p.chanceWasFav ? " · war ★ Favorit" : ""}
                    </span>
                  </div>
                ) : null}
                {/* Siege in drei Zeilen (Zahlen zuerst, wie im Admin): Turnier · dieser Flipper · dieser Flipper nur im Format */}
                {showWins && (p.tWin != null || p.mWin != null) ? (
                  <div className="mt-0.5 flex flex-col text-[13px] leading-snug tabular-nums text-white/45">
                    {(() => {
                      const cls = (top: boolean, low: boolean) =>
                        top ? "font-bold text-emerald-300" : low ? "font-bold text-rose-300" : "font-semibold text-white/75";
                      const line = (pctTxt: string, pctCls: string, cnt: string, label: string, title: string) => (
                        <div className="whitespace-nowrap" title={title}>
                          <span className={"inline-block w-16 text-right " + pctCls}>{pctTxt}</span>
                          <span className="inline-block w-14 pl-2">{cnt}</span>
                          <span>{label}</span>
                        </div>
                      );
                      return (
                        <>
                          {line(
                            pctFmt(p.tWin),
                            cls(p.tTop, p.tLow),
                            p.tPlayed > 0 ? `${p.tWins}/${p.tPlayed}` : "",
                            "Siege im Turnier",
                            "Siegquote in diesem Turnier (Siege/Spiele)"
                          )}
                          {line(
                            p.mCount > 0 ? pctFmt(p.mWin) : "—",
                            cls(p.mTop, p.mLow),
                            p.mCount > 0 ? `${p.mWins}/${p.mCount}` : "",
                            `Siege ${m.machineName}`,
                            "an diesem Flipper an dieser Location, alle Formate (Siege/Spiele)"
                          )}
                          {p.fCount > 0
                            ? line(
                                pctFmt(p.fWin),
                                cls(p.fTop, p.fLow),
                                `${p.fWins}/${p.fCount}`,
                                `Siege ${m.machineName} ${m.formatName}`,
                                `an diesem Flipper an dieser Location, nur ${m.formatName} (Siege/Spiele)`
                              )
                            : null}
                        </>
                      );
                    })()}
                  </div>
                ) : null}
                {/* 💪 Bestwert + Ø auf diesem Flipper (wie im Admin) */}
                {myPb ? (
                  <div className="flex flex-wrap items-center gap-x-1.5 text-[13px] tabular-nums text-white/45">
                    <span title="Persönlicher Highscore an diesem Flipper (diese Location)">💪 Bestwert</span>
                    {myPb.before != null ? (
                      <span className="font-semibold text-indigo-200">{scoreFmt.format(myPb.before)}</span>
                    ) : (
                      <span className="text-white/30">noch keiner</span>
                    )}
                    {myPb.avg != null ? (
                      <span title={myPb.avgTitle}>
                        · Ø <span className="font-semibold text-white/75">{scoreFmt.format(myPb.avg)}</span>
                      </span>
                    ) : null}
                    {pbBeaten ? <span className="font-bold text-emerald-300">🎉 übertroffen</span> : null}
                  </div>
                ) : null}
              </div>
              {p.active ? (
                <span className="animate-pulse rounded-full bg-sky-500 px-3 py-0.5 text-sm font-bold text-white">
                  ▶ spielt
                </span>
              ) : (
                <div className="flex items-center gap-2">
                  {p.score != null ? (
                    <span className="text-base tabular-nums text-white/60">{scoreFmt.format(p.score)}</span>
                  ) : null}
                  {p.position != null ? (
                    <span
                      className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-base font-extrabold tabular-nums ${
                        pod ? pod.badge : "bg-white/10 text-white/80"
                      }`}
                    >
                      {p.position}.
                    </span>
                  ) : p.score == null ? (
                    <span className="text-white/25">–</span>
                  ) : null}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ArchiveView({ blocks, rowById }: { blocks: RoundBlock[]; rowById: Record<string, Row> }) {
  return (
    <div>
      <div className="mb-4 text-4xl font-extrabold tracking-tight">Alle Runden</div>
      <div className="grid grid-cols-3 gap-4">
        {blocks.map((b) => (
          <div key={b.roundId} className="rounded-3xl bg-white/[0.04] p-4 ring-1 ring-white/10">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xl font-extrabold">Runde {b.number}</span>
              <span className={`text-xs font-semibold uppercase tracking-wider ${b.finished ? "text-emerald-300" : "text-sky-300"}`}>
                {b.finished ? "fertig" : "läuft"}
              </span>
            </div>
            <div className="space-y-2">
              {b.matches.map((m) => {
                const ordered = [...m.players].sort(
                  (a, c) => (a.position ?? 99) - (c.position ?? 99)
                );
                return (
                  <div key={m.matchId} className="rounded-2xl bg-white/[0.04] px-3 py-2">
                    <div className="mb-1 flex items-center gap-2 text-sm text-white/60">
                      <span>{m.machineIcon ?? "🎰"}</span>
                      <span className="truncate font-semibold">{m.machineName}</span>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-base">
                      {ordered.map((p) => {
                        const r = rowById[p.id];
                        const pod = p.position != null ? podium(p.position) : null;
                        return (
                          <span key={p.id} className="inline-flex items-center gap-1.5">
                            <span
                              className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-extrabold ${
                                pod ? pod.badge : "bg-white/10 text-white/70"
                              }`}
                            >
                              {p.position ?? "–"}
                            </span>
                            <span className="font-semibold">{r?.name ?? "?"}</span>
                            {r?.isBot ? <BotEloBadge variant="tv" elo={r.eloNow ?? r.eloStart} kind={r.botKind} owner={r.botOwner} /> : null}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * 📊 Fortschritt der aktuellen Hauptrunde, klein hinter "Hauptrunde N":
 * je Runde ein Teil (fertig = voll, laufend = gestreift, offen = leer) – bei sehr vielen Runden ein durchgehender Balken.
 * Farbe wie im Admin (Hauptrunde 1 rot, 2 orange, 3 gelb, 4 grün …).
 */
function MainRoundMini({ bar }: { bar: MainRoundBar | null }) {
  if (!bar || !bar.total) return null;
  const striped = {
    backgroundColor: bar.color,
    opacity: 0.45,
    backgroundImage: "repeating-linear-gradient(45deg, rgba(255,255,255,0.45) 0 5px, transparent 5px 10px)",
  };
  const label = (
    <span className="tabular-nums text-white/50">
      {bar.done}/{bar.total}
    </span>
  );
  if (bar.total > 8) {
    const doneW = (bar.done / bar.total) * 100;
    const runW = Math.min(100 - doneW, (bar.running / bar.total) * 100);
    return (
      <span className="inline-flex items-center gap-2">
        <span className="flex h-3 w-40 overflow-hidden rounded-full bg-white/10">
          <span className="h-full" style={{ width: `${doneW}%`, backgroundColor: bar.color, boxShadow: `0 0 10px ${bar.color}` }} />
          {runW > 0 ? <span className="h-full" style={{ width: `${runW}%`, ...striped }} /> : null}
        </span>
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2">
      <span className="flex gap-1">
        {Array.from({ length: bar.total }).map((_, i) => {
          const state = i < bar.done ? "done" : i < bar.done + bar.running ? "run" : "open";
          return (
            <span
              key={i}
              className="h-3 w-8 rounded-full"
              style={
                state === "done"
                  ? { backgroundColor: bar.color, boxShadow: `0 0 10px ${bar.color}` }
                  : state === "run"
                  ? striped
                  : { backgroundColor: "rgba(255,255,255,0.1)" }
              }
            />
          );
        })}
      </span>
      {label}
    </span>
  );
}

/** so viele Hauptrunden-Balken zeigt der TV höchstens (die neuesten), Rest per "mehr anzeigen" */
const PROGRESS_BARS_MAX = 7;

function RoundProgressCard({ mv }: { mv: MatchViewData }) {
  const [showAll, setShowAll] = useState(false);
  const hidden = showAll ? 0 : Math.max(0, mv.bars.length - PROGRESS_BARS_MAX);
  const bars = hidden ? mv.bars.slice(-PROGRESS_BARS_MAX) : mv.bars;
  return (
    <div className="rounded-3xl bg-white/[0.04] p-5 shadow-2xl ring-1 ring-white/10">
      <div className="text-sm font-semibold uppercase tracking-widest text-white/40">Fortschritt Runden</div>
      <div className="mt-1 text-base text-white/60">
        {mv.playersCount} Spieler · {mv.matchSize} pro Match
        {mv.perCycle ? ` · ${mv.perCycle} Runden pro Hauptrunde` : ""}
      </div>
      {mv.bars.length === 0 ? (
        <div className="mt-3 text-base text-white/40">Noch keine Runden</div>
      ) : (
        <div className="mt-4 space-y-3">
          {bars.map((b) => (
            <div key={b.label}>
              <div className="mb-1 flex items-baseline justify-between text-lg">
                <span className="font-bold">{b.label}</span>
                <span className="tabular-nums text-white/60">
                  {b.done}/{b.total} · {b.runningNo != null ? `Runde ${b.runningNo} läuft` : `${b.pct}%`}
                </span>
              </div>
              <div className="flex h-3 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${Math.min(100, b.pct)}%`, backgroundColor: b.color, boxShadow: `0 0 12px ${b.color}` }}
                />
                {/* ⏳ laufende Runde: heller, gestreifter Teil */}
                {b.running > 0 && b.total > 0 ? (
                  <div
                    className="h-full"
                    style={{
                      width: `${Math.min(100 - Math.min(100, b.pct), (b.running / b.total) * 100)}%`,
                      backgroundColor: b.color,
                      opacity: 0.4,
                      backgroundImage:
                        "repeating-linear-gradient(45deg, rgba(255,255,255,0.45) 0 5px, transparent 5px 10px)",
                    }}
                  />
                ) : null}
              </div>
            </div>
          ))}
          {mv.bars.length > PROGRESS_BARS_MAX ? (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="w-full rounded-xl bg-white/[0.06] px-3 py-2 text-base font-semibold text-white/60 ring-1 ring-white/10 hover:bg-white/10"
            >
              {showAll ? "▴ weniger anzeigen" : `▾ mehr anzeigen (${hidden} ältere)`}
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}

// ── Siegerehrung ────────────────────────────────────────────────────────────

// Konfetti (rein dekorativ, deterministisch verteilt)
function Confetti({ count = 46 }: { count?: number }) {
  const colors = ["#fbbf24", "#f472b6", "#60a5fa", "#34d399", "#a78bfa", "#fb923c"];
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <style>{`@keyframes tvConfettiFall{0%{transform:translateY(-40px) rotate(0deg);opacity:0}10%{opacity:1}100%{transform:translateY(760px) rotate(540deg);opacity:0}}`}</style>
      {Array.from({ length: count }).map((_, i) => {
        const left = (i * 37) % 100;
        const delay = ((i * 53) % 70) / 10;
        const dur = 5 + ((i * 29) % 40) / 10;
        const size = 6 + ((i * 17) % 7);
        return (
          <span
            key={i}
            className="absolute top-0 rounded-sm"
            style={{
              left: `${left}%`,
              width: size,
              height: size * 0.45,
              backgroundColor: colors[i % colors.length],
              animation: `tvConfettiFall ${dur}s linear ${delay}s infinite`,
            }}
          />
        );
      })}
    </div>
  );
}

// Funkelnde Sterne im Hintergrund (rein dekorativ, deterministisch verteilt)
function Sparkles({ count = 22 }: { count?: number }) {
  return (
    <div className="pointer-events-none absolute inset-0">
      <style>{`@keyframes tvTwinkle{0%,100%{opacity:0;transform:scale(.4)}50%{opacity:1;transform:scale(1)}}`}</style>
      {Array.from({ length: count }).map((_, i) => (
        <span
          key={i}
          className="absolute text-amber-200"
          style={{
            left: `${(i * 41 + 7) % 100}%`,
            top: `${(i * 23 + 11) % 70}%`,
            fontSize: 10 + ((i * 7) % 12),
            animation: `tvTwinkle ${2 + ((i * 13) % 30) / 10}s ease-in-out ${((i * 17) % 30) / 10}s infinite`,
          }}
        >
          ✦
        </span>
      ))}
    </div>
  );
}

type PodiumEntry = { key: string; row: Row | null; name: string; value: string; sub?: React.ReactNode };

// Eine Podeststufe: Spieler oben drauf (bei Gleichstand mehrere), Sockel darunter
function PodiumStep({
  place,
  entries,
  height,
  accent,
}: {
  place: 1 | 2 | 3;
  entries: PodiumEntry[];
  height: number;
  accent: "gold" | "silver" | "bronze" | "fire";
}) {
  const sockel = {
    gold: "from-amber-300/90 via-amber-500/80 to-amber-700/70 ring-amber-200/60 shadow-[0_0_40px_rgba(251,191,36,0.45)]",
    silver: "from-slate-100/90 via-slate-300/80 to-slate-500/70 ring-slate-100/50 shadow-[0_0_28px_rgba(226,232,240,0.3)]",
    bronze: "from-orange-300/90 via-orange-500/80 to-orange-800/70 ring-orange-200/50 shadow-[0_0_28px_rgba(251,146,60,0.35)]",
    fire: "from-orange-400/90 via-rose-500/80 to-fuchsia-700/70 ring-orange-200/60 shadow-[0_0_50px_rgba(249,115,22,0.55)]",
  }[accent];
  const avatarSize = place === 1 ? "h-24 w-24 text-5xl" : "h-20 w-20 text-4xl";

  return (
    <div className="flex w-[300px] flex-col items-center">
      <div className="mb-3 flex min-h-[160px] flex-col items-center justify-end gap-3">
        {place === 1 ? <div className="text-6xl drop-shadow-[0_0_20px_rgba(251,191,36,0.8)]">🏆</div> : null}
        {entries.length === 0 ? (
          <div className="text-xl text-white/25">–</div>
        ) : (
          entries.map((e) => (
            <div key={e.key} className="flex flex-col items-center text-center">
              {e.row ? (
                <span
                  className={
                    place === 1
                      ? `relative rounded-full ${
                          accent === "fire"
                            ? "shadow-[0_0_36px_rgba(249,115,22,0.75)] ring-4 ring-orange-400/70"
                            : "shadow-[0_0_36px_rgba(251,191,36,0.75)] ring-4 ring-amber-300/70"
                        }`
                      : "relative rounded-full"
                  }
                >
                  {place === 1 ? (
                    <span className="absolute -top-7 left-1/2 -translate-x-1/2 text-4xl drop-shadow-[0_0_10px_rgba(251,191,36,0.9)]">
                      👑
                    </span>
                  ) : null}
                  <PlayerAvatar row={e.row} size={avatarSize} />
                </span>
              ) : null}
              <div className={`mt-2 max-w-[280px] truncate font-extrabold ${place === 1 ? "text-3xl" : "text-2xl"}`}>
                {e.name}
              </div>
              <div className="text-xl font-bold tabular-nums text-white/80">{e.value}</div>
              {e.sub ? <div className="text-[20px]">{e.sub}</div> : null}
            </div>
          ))
        )}
      </div>
      <div
        className={`flex w-full items-start justify-center rounded-t-3xl bg-gradient-to-b pt-4 ring-1 ${sockel}`}
        style={{ height }}
      >
        <span className="text-7xl font-black text-white/90 drop-shadow-[0_2px_8px_rgba(0,0,0,0.4)]">{place}</span>
      </div>
    </div>
  );
}

/** Siegerpodest Hauptturnier: Top 3 nach Punkten (wie Leaderboard), darunter Platz 4–6 */
function PodiumView({ rows, eloOn }: { rows: Row[]; eloOn: boolean }) {
  // Sobald irgendwer Punkte hat, stehen auch Plätze mit 0 Punkten auf dem Podest
  // (z. B. Platz 3 mit 0 Punkten bei 3 Spielern) – vorher fehlte der Spieler dann ganz.
  const anyScored = rows.some((r) => r.real > 0);
  const byPlace = (pl: number): PodiumEntry[] =>
    rows
      .filter((r) => r.place === pl && (r.real > 0 || anyScored))
      .map((r) => ({
        key: r.id,
        row: r,
        name: r.name,
        value: `${r.real} Punkte`,
        sub: (
          <div className="flex flex-col items-center gap-1">
            <EloLine row={r} eloOn={eloOn} />
            <TpChip tp={r.tp} bonus={r.tpBonus} big />
          </div>
        ),
      }));
  const rest = rows.filter((r) => r.place >= 4 && r.place <= 6);

  return (
    <div className="relative overflow-hidden rounded-3xl bg-[radial-gradient(ellipse_at_bottom,rgba(251,191,36,0.28)_0%,rgba(99,102,241,0.14)_45%,rgba(0,0,0,0)_75%)] px-8 pb-8 pt-6 ring-1 ring-amber-300/30">
      {/* Scheinwerfer von oben auf das Podest */}
      <div className="pointer-events-none absolute -top-24 left-1/2 h-[620px] w-[520px] -translate-x-1/2 bg-[conic-gradient(from_180deg_at_50%_0%,transparent_160deg,rgba(253,230,138,0.16)_180deg,transparent_200deg)]" />
      <Sparkles />
      <Confetti />
      <div className="relative text-center">
        <div className="bg-gradient-to-r from-amber-200 via-yellow-300 to-amber-500 bg-clip-text text-7xl font-black tracking-tight text-transparent drop-shadow-[0_0_24px_rgba(251,191,36,0.55)]">
          🏆 SIEGEREHRUNG 🏆
        </div>
        <div className="mt-1 text-sm font-semibold uppercase tracking-[0.4em] text-amber-200/70">
          Die Champions des Turniers
        </div>
      </div>
      <div className="relative mt-6 flex items-end justify-center gap-6">
        <PodiumStep place={2} entries={byPlace(2)} height={190} accent="silver" />
        <PodiumStep place={1} entries={byPlace(1)} height={260} accent="gold" />
        <PodiumStep place={3} entries={byPlace(3)} height={140} accent="bronze" />
      </div>
      {rest.length > 0 ? (
        <div className="relative mt-6 flex flex-wrap justify-center gap-3">
          {rest.map((r) => (
            <div key={r.id} className="flex items-center gap-3 rounded-2xl bg-white/[0.06] px-4 py-2 ring-1 ring-white/10">
              <span className="text-xl font-extrabold text-white/50">{r.place}.</span>
              <PlayerAvatar row={r} size="h-9 w-9 text-lg" />
              <span className="text-xl font-bold">{r.name}</span>
              {r.isBot ? <BotEloBadge variant="tv" elo={r.eloNow ?? r.eloStart} kind={r.botKind} owner={r.botOwner} /> : null}
              <span className="text-lg tabular-nums text-white/60">{r.real} P</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

type SuperFinalRank = { playerId: string; seed: number; points: number; rank: number };

/** 🔥 Superfinale-Podest (nur wenn gespielt): Platz 1–3 auf dem Podest, Platz 4 darunter */
type LiveFinal = {
  target: number;
  players: { playerId: string; seed: number; startPoints: number; points: number }[];
};

/** 🔥 Laufendes Superfinale – Tabelle wie im Admin (Seed, Spieler, Startpunkte, Punkte / Ziel) im TV-Stil */
function SuperFinalLiveView({ final, rowById }: { final: LiveFinal; rowById: Record<string, Row> }) {
  const played = final.players.reduce((s, p) => s + Math.max(0, p.points - p.startPoints), 0);
  const best = Math.max(...final.players.map((p) => p.points));
  return (
    <>
      <div className="mb-4 flex items-end justify-between">
        <div className="bg-gradient-to-r from-amber-300 via-orange-400 to-rose-500 bg-clip-text text-4xl font-black italic tracking-tight text-transparent">
          🔥 Superfinale
          <span className="ml-3 align-middle text-xl font-semibold not-italic text-white/40">· Ziel: {final.target} Punkte</span>
        </div>
        <div className="rounded-full bg-orange-400/15 px-4 py-1 text-base font-semibold text-orange-300">
          {played === 0 ? "Gleich geht's los" : `${played} ${played === 1 ? "Finalspiel" : "Finalspiele"} gespielt`} · Finalspiel {played + 1} läuft
        </div>
      </div>

      <div className="overflow-hidden rounded-3xl bg-[radial-gradient(ellipse_at_bottom,rgba(249,115,22,0.22)_0%,rgba(190,18,60,0.10)_50%,rgba(0,0,0,0)_80%)] shadow-2xl ring-1 ring-orange-400/30">
        <div className="grid grid-cols-[110px_minmax(0,1fr)_170px_300px] items-center gap-4 px-8 pb-3 pt-5 text-sm font-semibold uppercase tracking-widest text-orange-200/60">
          <span>Seed</span>
          <span>Spieler</span>
          <span className="text-right">Startpunkte</span>
          <span className="text-right">Aktuelle Punkte</span>
        </div>
        {final.players.map((p) => {
          const r = rowById[p.playerId];
          const lead = p.points === best && p.points > 0;
          return (
            <div
              key={p.playerId}
              className={`relative grid grid-cols-[110px_minmax(0,1fr)_170px_300px] items-center gap-4 border-t border-white/[0.07] px-8 py-5 ${
                lead ? "bg-gradient-to-r from-orange-400/15 to-transparent" : ""
              }`}
            >
              {lead ? <span className="absolute inset-y-2 left-0 w-1.5 rounded-r bg-orange-400" /> : null}
              <span className="font-mono text-3xl font-extrabold text-white/50">#{p.seed}</span>
              <span className="flex min-w-0 items-center gap-4">
                {r ? <PlayerAvatar row={r} size="h-14 w-14 text-2xl" /> : null}
                <span className="truncate text-4xl font-bold">{r?.name ?? "?"}</span>
              </span>
              <span className="text-right text-3xl tabular-nums text-white/60">{p.startPoints}</span>
              <span className="flex items-center justify-end gap-4">
                <span className="flex gap-1.5">
                  {Array.from({ length: final.target }, (_, i) => (
                    <span
                      key={i}
                      className={`h-4 w-4 rounded-full ${
                        i < p.points
                          ? i < p.startPoints
                            ? "bg-amber-200/70"
                            : "bg-orange-400 shadow-[0_0_10px_rgba(251,146,60,0.8)]"
                          : "bg-white/10"
                      }`}
                    />
                  ))}
                </span>
                <span className="text-5xl font-black tabular-nums">
                  {p.points}
                  <span className="text-2xl font-semibold text-white/40"> / {final.target}</span>
                </span>
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-3 text-center text-base text-white/40">
        Wer zuerst {final.target} Punkte hat, ist Super Grand Champion
      </div>
    </>
  );
}

function SuperFinalView({ ranking, rows }: { ranking: SuperFinalRank[]; rows: Row[] }) {
  const rowById: Record<string, Row> = {};
  for (const r of rows) rowById[r.id] = r;
  const entry = (rank: number): PodiumEntry[] =>
    ranking
      .filter((x) => x.rank === rank)
      .map((x) => ({
        key: x.playerId,
        row: rowById[x.playerId] ?? null,
        name: rowById[x.playerId]?.name ?? "?",
        value: `${x.points} Final-Punkte`,
        sub: <span className="text-base text-white/50">Seed {x.seed}</span>,
      }));
  const rest = ranking.filter((x) => x.rank >= 4);

  return (
    <div className="relative overflow-hidden rounded-3xl bg-[radial-gradient(ellipse_at_bottom,rgba(249,115,22,0.35)_0%,rgba(190,18,60,0.18)_45%,rgba(0,0,0,0)_75%)] px-8 pb-8 pt-6 ring-1 ring-orange-400/30">
      <Confetti count={56} />
      <div className="relative text-center">
        <div className="bg-gradient-to-r from-amber-300 via-orange-400 to-rose-500 bg-clip-text text-7xl font-black italic tracking-tight text-transparent drop-shadow-[0_0_24px_rgba(249,115,22,0.6)]">
          🔥 SUPERFINALE 🔥
        </div>
        <div className="mt-1 text-sm font-semibold uppercase tracking-[0.4em] text-orange-200/70">Champion of Champions</div>
      </div>
      <div className="relative mt-6 flex items-end justify-center gap-6">
        <PodiumStep place={2} entries={entry(2)} height={190} accent="silver" />
        <PodiumStep place={1} entries={entry(1)} height={260} accent="fire" />
        <PodiumStep place={3} entries={entry(3)} height={140} accent="bronze" />
      </div>
      {rest.length > 0 ? (
        <div className="relative mt-6 flex flex-wrap justify-center gap-3">
          {rest.map((x) => (
            <div key={x.playerId} className="flex items-center gap-3 rounded-2xl bg-white/[0.06] px-4 py-2 ring-1 ring-white/10">
              <span className="text-xl font-extrabold text-white/50">{x.rank}.</span>
              {rowById[x.playerId] ? <PlayerAvatar row={rowById[x.playerId]} size="h-9 w-9 text-lg" /> : null}
              <span className="text-xl font-bold">{rowById[x.playerId]?.name ?? "?"}</span>
              <span className="text-lg tabular-nums text-white/60">{x.points} Final-Punkte</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// Goldener Hinweis "+6 TP" (Turnierpunkte heute, erst nach Turnierende)
// + separater oranger Hinweis "+2 🔥", wenn ein Superfinale-Bonus enthalten ist
function TpChip({ tp, bonus = 0, big = false }: { tp?: number | null; bonus?: number; big?: boolean }) {
  if (tp == null) return null;
  const size = big ? "px-3 py-0.5 text-lg" : "px-2 py-0.5 text-[0.7em]";
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      <span
        className={`inline-flex items-center rounded-full bg-amber-400/15 font-bold tabular-nums text-amber-300 ring-1 ring-amber-300/40 ${size}`}
        title="Turnierpunkte für die Turnierserie"
      >
        +{tp - bonus} TP
      </span>
      {bonus > 0 ? (
        <span
          className={`inline-flex items-center rounded-full bg-orange-500/20 font-bold tabular-nums text-orange-300 ring-1 ring-orange-400/50 ${size}`}
          title="Bonus-Turnierpunkte für den Sieg im Superfinale"
        >
          +{bonus} 🔥
        </span>
      ) : null}
    </span>
  );
}

// "+6 +2 🔥" als Text (Serien-Tabelle / Heute-Liste)
function TpText({ tp, bonus = 0 }: { tp: number; bonus?: number }) {
  return (
    <>
      +{tp - bonus}
      {bonus > 0 ? <span className="ml-1 text-[0.8em] text-orange-300">+{bonus}🔥</span> : null}
    </>
  );
}

const SERIES_MAX_ROWS = 16;

/** 📊 Turnierserie (gleiche Kategorie) – nach Turnierende zusätzlich "Heute" + Auf-/Abstieg */
function SeriesView({ series: seriesIn, rows, isFinished }: { series: SeriesData; rows: Row[]; isFinished: boolean }) {
  // Innere Reiter: 🏆 Serie (exakt gleiche Kategorie) ⇄ 🏷️ Turniername (exakt gleicher Name)
  const hasCat = !!seriesIn.category;
  const hasName = !!seriesIn.name;
  const [sub, setSub] = useState<"category" | "name">(hasCat ? "category" : "name");
  const [subAuto, setSubAuto] = useState(true);
  const [subTimer, setSubTimer] = useState<TabTimer>(null);
  // am TV klickt niemand: zur Hälfte der Anzeigezeit automatisch umschalten
  useEffect(() => {
    if (!subAuto || !hasCat || !hasName) return;
    const ms = isFinished ? FINISHED_TAB_MS : TAB_DURATION_MS.series / 2;
    setSubTimer({ start: Date.now(), ms });
    const t = setTimeout(() => smoothSwitch(() => setSub((v) => (v === "category" ? "name" : "category"))), ms);
    return () => clearTimeout(t);
  }, [sub, subAuto, hasCat, hasName, isFinished]);
  useEffect(() => {
    if (!subAuto) setSubTimer(null);
  }, [subAuto]);
  const byName = !hasCat || (hasName && sub === "name");

  // gleiche Darstellung, nur andere Zeilen/Überschrift
  const series: SeriesData = byName
    ? { ...seriesIn, category: seriesIn.name ?? "", rows: seriesIn.nameRows ?? [] }
    : seriesIn;
  const subBtn = (v: "category" | "name", label: string, value: string) => {
    const active = (v === "name") === byName;
    return (
      <button
        type="button"
        onClick={() => {
          smoothSwitch(() => {
            setSub(v);
            setSubAuto(false);
          });
        }}
        className={
          "relative min-w-0 max-w-[420px] overflow-hidden rounded-xl px-4 py-1.5 text-left transition " +
          (active ? "bg-indigo-500 text-white shadow-lg" : "text-white/55 hover:bg-white/10")
        }
      >
        <span className="block text-sm font-semibold uppercase tracking-widest">{label}</span>
        <span className={"block truncate text-xl font-extrabold " + (active ? "text-white" : "text-white/60")}>
          {value || "—"}
        </span>
        {active && hasCat && hasName ? <TabProgress timer={subTimer} /> : null}
      </button>
    );
  };
  const rowByPlayer: Record<string, Row> = {};
  for (const r of rows) rowByPlayer[r.id] = r;

  // Turnierpunkte heute je Profil (für "+X heute" und Auf-/Abstieg)
  const todayByProfile: Record<string, number> = {};
  const todayBonusByProfile: Record<string, number> = {};
  if (isFinished)
    for (const t of series.today)
      if (t.profileId) {
        todayByProfile[t.profileId] = t.tournamentPoints;
        todayBonusByProfile[t.profileId] = t.superFinalBonus ?? 0;
      }

  // Platz jetzt (Competition-Ranking nach Turnierpunkten)
  const placeOf = (list: { pts: number }[]) => {
    const out: number[] = [];
    list.forEach((x, i) => out.push(i > 0 && x.pts === list[i - 1].pts ? out[i - 1] : i + 1));
    return out;
  };
  const now = series.rows.map((r) => ({ r, pts: r.tournamentPoints }));
  const nowPlaces = placeOf(now);

  // Platz vor heute (nur sinnvoll nach Turnierende)
  const beforeRank: Record<string, number> = {};
  if (isFinished) {
    const before = series.rows
      .map((r) => ({ key: r.profileId ?? r.name, pts: r.tournamentPoints - (r.profileId ? todayByProfile[r.profileId] ?? 0 : 0) }))
      .filter((x) => x.pts > 0)
      .sort((a, b) => b.pts - a.pts);
    const bp = placeOf(before);
    before.forEach((x, i) => (beforeRank[x.key] = bp[i]));
  }

  const shown = series.rows.slice(0, SERIES_MAX_ROWS);
  const hidden = series.rows.length - shown.length;
  const today = isFinished
    ? [...series.today].sort((a, b) => b.tournamentPoints - a.tournamentPoints)
    : [];

  return (
    <div className={`grid gap-6 ${today.length ? "grid-cols-[420px_minmax(0,1fr)]" : "grid-cols-1"}`}>
      {/* Heute */}
      {today.length ? (
        <div className="overflow-hidden rounded-3xl bg-amber-400/[0.06] shadow-2xl ring-1 ring-amber-300/30">
          <div className="px-5 pb-2 pt-4">
            <div className="text-sm font-semibold uppercase tracking-widest text-amber-300/80">Heute</div>
            <div className="text-2xl font-extrabold">Turnierpunkte</div>
          </div>
          {today.map((t) => {
            const r = rowByPlayer[t.playerId];
            const pod = t.finalRank != null ? podium(t.finalRank) : null;
            return (
              <div key={t.playerId} className="flex items-center gap-3 border-t border-white/[0.07] px-4 py-2 text-[20px]">
                <span
                  className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base font-extrabold ${
                    pod ? pod.badge : "bg-white/10 text-white/70"
                  }`}
                >
                  {t.finalRank ?? "–"}
                </span>
                {r ? <PlayerAvatar row={r} size="h-9 w-9 text-lg" /> : null}
                <span className="min-w-0 flex-1 truncate font-bold">{r?.name ?? "?"}</span>
                <span className="text-2xl font-extrabold tabular-nums text-amber-300">
                  <TpText tp={t.tournamentPoints} bonus={t.superFinalBonus ?? 0} />
                </span>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Serien-Tabelle */}
      <div className="overflow-hidden rounded-3xl bg-white/[0.04] shadow-2xl ring-1 ring-white/10">
        <div className="flex items-end justify-between px-6 pb-2 pt-4">
          <div className="flex min-w-0 gap-1 rounded-2xl bg-white/[0.06] p-1 ring-1 ring-white/10">
            {hasCat ? subBtn("category", "🏆 Serie", seriesIn.category) : null}
            {hasName ? subBtn("name", "🏷️ Turniername", seriesIn.name ?? "") : null}
          </div>
          <div className="text-sm text-white/40">
            {isFinished ? "inkl. heute" : "Stand vor heute"} · nur beendete Turniere
          </div>
        </div>
        {shown.length === 0 ? (
          <div className="px-6 pb-6 text-lg text-white/40">Noch keine beendeten Turniere {byName ? "mit diesem Namen" : "in dieser Kategorie"}.</div>
        ) : (
          <table className="w-full border-collapse text-[20px]">
            <thead>
              <tr className="text-sm uppercase tracking-widest text-white/40">
                <th className="px-4 py-2 text-left font-semibold">#</th>
                <th className="px-2 py-2 text-left font-semibold">Spieler</th>
                <th className="px-3 py-2 text-right font-semibold">Turniere</th>
                <th className="px-3 py-2 text-right font-semibold">Siege</th>
                {isFinished ? <th className="px-3 py-2 text-right font-semibold">Heute</th> : null}
                <th className="px-6 py-2 text-right font-semibold">TP</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => {
                const place = nowPlaces[i];
                const p = podium(place);
                const key = r.profileId ?? r.name;
                const todayTp = r.profileId ? todayByProfile[r.profileId] : undefined;
                const prev = beforeRank[key];
                const move = isFinished && prev != null ? prev - place : null;
                const isNew = isFinished && prev == null && (todayTp ?? 0) > 0;
                return (
                  <tr key={key} className={`border-t border-white/[0.07] ${p ? `bg-gradient-to-r ${p.row} to-transparent` : ""}`}>
                    <td className="px-4 py-1.5">
                      <span
                        className={`inline-flex h-9 w-9 items-center justify-center rounded-full text-base font-extrabold ${
                          p ? p.badge : "bg-white/10 text-white/70"
                        }`}
                      >
                        {place}
                      </span>
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-3">
                        <PlayerAvatar row={r} size="h-9 w-9 text-lg" />
                        <span className="truncate font-bold">{r.name}</span>
                        {move != null && move !== 0 ? (
                          <span className={`text-base font-bold ${move > 0 ? "text-emerald-300" : "text-rose-300"}`}>
                            {move > 0 ? `▲${move}` : `▼${-move}`}
                          </span>
                        ) : null}
                        {isNew ? <span className="text-xs font-bold text-sky-300">NEU</span> : null}
                      </div>
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-white/50">{r.tournamentsPlayed}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-white/50">{r.firstPlaces}</td>
                    {isFinished ? (
                      <td className="px-3 py-1.5 text-right tabular-nums font-bold text-amber-300">
                        {todayTp != null ? (
                          <TpText tp={todayTp} bonus={r.profileId ? todayBonusByProfile[r.profileId] ?? 0 : 0} />
                        ) : (
                          ""
                        )}
                      </td>
                    ) : null}
                    <td className="px-6 py-1.5 text-right text-[1.3em] font-extrabold tabular-nums">{r.tournamentPoints}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {hidden > 0 ? (
          <div className="border-t border-white/[0.07] px-6 py-2 text-base text-white/40">+ {hidden} weitere Spieler</div>
        ) : null}
      </div>
    </div>
  );
}

function LeaderboardOnly({ rows, eloOn }: { rows: Row[]; eloOn: boolean }) {
  return (
    <div className="w-[52rem] overflow-hidden rounded-3xl bg-white/[0.04] ring-1 ring-white/10 shadow-2xl">
      <table className="w-full border-collapse text-[26px]">
        <thead>
          <tr>
            <th className="px-4 pb-3 pt-4" />
            <th className="px-3 pb-3 pt-4 text-left text-sm font-semibold uppercase tracking-widest text-white/40">
              Spieler
            </th>
            <th className="px-6 pb-3 pt-4 text-right text-sm font-semibold uppercase tracking-widest text-white/40">
              Punkte
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const p = r.real > 0 ? podium(r.place) : null;
            return (
              <tr
                key={r.id}
                className={`border-t border-white/[0.07] ${r.placeholder ? "opacity-40 " : ""}${p ? `bg-gradient-to-r ${p.row} to-transparent` : ""}`}
              >
                <td className="relative py-2.5 pl-5 pr-2">
                  {p ? <span className={`absolute inset-y-1 left-0 w-1.5 rounded-r ${p.bar}`} /> : null}
                  <PlaceBadge place={r.place} total={r.real} />
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex items-center gap-3">
                    <PlayerAvatar row={r} size="h-11 w-11 text-xl" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-bold leading-tight">{r.name}</span>
                        <RankChangeBadge delta={r.rankDelta} variant="tv" />
                        <StreakFire n={r.streak} mode={r.streakMode} variant="tv" />
                        <PauseBadge count={r.pauses} dark />
                        <TpChip tp={r.tp} bonus={r.tpBonus} />
                      </div>
                      <EloLine row={r} eloOn={eloOn} />
                    </div>
                  </div>
                </td>
                <td className="px-6 py-2.5 text-right text-[1.2em] font-extrabold tabular-nums">{r.real}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * 📜 Ticker rechts neben der Tabelle: Liste so hoch, dass die Karte bis zum unteren Fensterrand reicht
 * (mindestens minPx). Rechnet bei Größenänderung des Fensters neu.
 */
function FillHeightTicker({
  minPx,
  scale,
  children,
}: {
  minPx: number;
  /** aktueller Zoom der TV-Seite (Einpassen per scale()) – Bildschirm-Pixel ≠ Inhalts-Pixel */
  scale: number;
  children: (px: number) => React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [px, setPx] = useState(minPx);
  useEffect(() => {
    const calc = () => {
      const el = ref.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top; // Bildschirm-Pixel (schon gezoomt)
      const s = scale > 0 ? scale : 1;
      // Kopf der Ticker-Karte + Innenabstand = Kartenhöhe minus Liste (Inhalts-Pixel, gemessen)
      const list = el.querySelector("ul");
      const chrome = list ? el.offsetHeight - list.offsetHeight : 100;
      // freier Platz bis zum unteren Rand (abzüglich Seitenrand) → in Inhalts-Pixel umrechnen,
      // sonst wird der Ticker zu hoch und die ganze Seite kleiner gezoomt (Ränder links/rechts)
      const free = Math.floor((window.innerHeight - FIT_PAD - top) / s - chrome - 2);
      const next = Math.max(minPx, free);
      setPx((prev) => (Math.abs(prev - next) < 2 ? prev : next));
    };
    calc();
    window.addEventListener("resize", calc);
    // Ticker-Inhalt geladen / Kopf verändert → neu rechnen
    const ro = new ResizeObserver(calc);
    if (ref.current) ro.observe(ref.current);
    const t = window.setTimeout(calc, 500); // nach dem Einblenden noch einmal (Layout steht dann)
    return () => {
      window.removeEventListener("resize", calc);
      ro.disconnect();
      window.clearTimeout(t);
    };
  }, [minPx, scale]);
  return (
    <div ref={ref} className="w-[400px] shrink-0">
      {children(px)}
    </div>
  );
}
