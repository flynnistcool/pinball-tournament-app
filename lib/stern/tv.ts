// 📺 Stern-TV (öffentliche Wand-Anzeige, ohne Login): /s/stern/tv und /s/stern/statistik
// Liest NUR aus Supabase und gibt nur Anzeige-Felder heraus (Namen/Initialen, Punkte, Logos) –
// keine E-Mail, Adresse, QR-Daten, Tokens oder Stern-IDs.
// Frisch gehalten über refreshForTv(): höchstens 1 Etappe alle 5 Min. (egal wie viele Fernseher),
// darin gelten zusätzlich die Bremsen der einzelnen Abgleiche (Highscores 30 Min., Ranglisten 30 Min., Statistik 1 h).

import { supabaseAdmin } from "@/lib/supabaseServer";
import { sternConfigured } from "./client";
import { readState, writeState, loadHomeMachines, loadRecentHighScores, type HomeSyncInfo } from "./store";
import type { TitleLook } from "./homeMachines";
import type { LbGame } from "./leaderboards";
import type { MyStats, TrophySummary } from "./stats";
import type { TrophyHighlights } from "./trophy";

// ---------- Highscores + Ranglisten ----------

export type TvMachine = {
  title: string;
  online: boolean;
  lastPlayed: string | null;
  look: TitleLook | null;
  scores: { rank: number; label: string; score: number; name: string }[];
};
export type TvBoard = { name: string; city: string | null; stop: string | null; games: { name: string; entries: { rank: number; name: string; score: number; me: boolean }[] }[] };
export type TvNews = { title: string; score: number; name: string; rank: number | null; at: string };
export type SternTvData = { machines: TvMachine[]; boards: TvBoard[]; news: TvNews[]; fetchedAt: string | null };

const RANK_LABEL = ["Grand Champion", "1.", "2.", "3.", "4."];

export async function loadSternTv(): Promise<SternTvData> {
  const sb = supabaseAdmin();
  const [rows, sync, looks, stats, recent] = await Promise.all([
    loadHomeMachines(),
    readState<HomeSyncInfo>("home_sync"),
    readState<Record<string, TitleLook>>("title_looks"),
    readState<MyStats>("my_stats"),
    loadRecentHighScores(30),
  ]);
  const fromStats = new Map((stats?.titles || []).map((t) => [t.name, t]));
  const machines: TvMachine[] = rows.map((m) => {
    const s = fromStats.get(m.title);
    const look = looks?.[m.title] || (s ? { wideLogo: s.wideLogo, gradientStart: s.gradientStart, gradientStop: s.gradientStop } : null);
    return {
      title: m.title,
      online: m.online,
      lastPlayed: m.lastPlayed,
      look,
      scores: (m.highScores || [])
        .slice()
        .sort((a, b) => a.rank - b.rank)
        .slice(0, 5)
        .map((h, i) => ({ rank: h.rank, label: RANK_LABEL[i] || `${h.rank}.`, score: h.score, name: h.name || h.initials || "?" })),
    };
  });

  // laufende Stern-Ranglisten (ohne die Turnier-Listen der App)
  const tb = await sb.from("stern_tournament_boards").select("suite_id");
  const tournamentSuites = new Set(((tb.data || []) as { suite_id: string }[]).map((x) => String(x.suite_id)));
  const ev = await sb.from("stern_events").select("code,name,city,stop_at,games").eq("running", true).order("stop_at");
  const boards: TvBoard[] = ((ev.error ? [] : ev.data || []) as { code: string; name: string; city: string | null; stop_at: string | null; games: LbGame[] }[])
    .filter((e) => !tournamentSuites.has(String(e.code)) && !/ · Liste \d+$/.test(e.name || ""))
    .map((e) => ({
      name: e.name,
      city: e.city,
      stop: e.stop_at,
      games: (e.games || [])
        .filter((g) => g.entries?.length)
        .map((g) => ({ name: g.name, entries: g.entries.slice(0, 5).map((x) => ({ rank: x.rank, name: x.username, score: x.score, me: x.me })) })),
    }))
    .filter((b) => b.games.length);

  // Neu: Highscores der letzten 7 Tage
  const weekAgo = Date.now() - 7 * 86400 * 1000;
  const news: TvNews[] = recent
    .filter((r) => Date.parse(r.first_seen_at) >= weekAgo)
    .slice(0, 8)
    .map((r) => ({ title: r.title, score: r.score, name: r.name, rank: r.rank_when_seen ?? null, at: r.first_seen_at }));

  return { machines, boards, news, fetchedAt: sync?.at || null };
}

// ---------- Meine Statistik ----------

export type SternTvStats = {
  user: { username: string | null; initials: string | null; avatarUrl: string | null; color: string | null } | null;
  profile: { xp: number | null; achievements: number | null; gamesPlayed: number | null; daysPlayed: number | null; dayStreak: number | null; bestDayStreak: number | null; weekStreak: number | null } | null;
  badges: { name: string; url: string; count: number }[];
  titles: { name: string; logo: string | null; from: string | null; to: string | null; best: number | null; avg: number | null; last: number | null; lastDate: string | null; percentile: number | null }[];
  trophies: { name: string; logo: string | null; earned: number | null; total: number | null }[];
  rarest: { name: string; game: string; rarity: number; icon: string | null }[];
  recent: { name: string; game: string; date: string | null; icon: string | null }[];
  nextGoals: { name: string; game: string; rarity: number }[];
  fetchedAt: string | null;
};

export async function loadSternTvStats(): Promise<SternTvStats> {
  const [stats, summary, highlights] = await Promise.all([
    readState<MyStats>("my_stats"),
    readState<TrophySummary>("trophy_summary"),
    readState<TrophyHighlights>("trophy_highlights"),
  ]);
  const p = summary?.profile;
  return {
    user: stats?.user
      ? { username: stats.user.username, initials: stats.user.initials, avatarUrl: stats.user.avatarUrl, color: stats.user.backgroundColorHex }
      : null,
    profile: p
      ? { xp: p.xp, achievements: p.achievements, gamesPlayed: p.gamesPlayed, daysPlayed: p.daysPlayed, dayStreak: p.dayStreak, bestDayStreak: p.bestDayStreak, weekStreak: p.weekStreak }
      : null,
    badges: (stats?.badges || []).slice(0, 24).map((b) => ({ name: b.name, url: b.url, count: b.count })),
    titles: (stats?.titles || [])
      .filter((t) => t.stats?.max_score)
      .map((t) => ({
        name: t.name,
        logo: t.wideLogo || t.squareLogo,
        from: t.gradientStart,
        to: t.gradientStop,
        best: t.stats?.max_score ?? null,
        avg: t.stats?.avg_score ?? null,
        last: t.stats?.most_recent_score ?? null,
        lastDate: t.stats?.most_recent_date ?? null,
        percentile: t.stats?.score_percentile ?? null,
      }))
      .sort((a, b) => (b.lastDate || "").localeCompare(a.lastDate || "")),
    trophies: (summary?.games || []).filter((g) => g.total).map((g) => ({ name: g.name, logo: g.logo, earned: g.earned, total: g.total })),
    rarest: (highlights?.rarest || []).slice(0, 6).map((l) => ({ name: l.name, game: l.game, rarity: l.rarity, icon: l.icon })),
    recent: (highlights?.recent || []).slice(0, 6).map((l) => ({ name: l.name, game: l.game, date: l.date, icon: l.icon })),
    nextGoals: (highlights?.nextGoals || []).slice(0, 5).map((l) => ({ name: l.name, game: l.game, rarity: l.rarity })),
    fetchedAt: stats?.fetchedAt || summary?.fetchedAt || null,
  };
}

// ---------- Frisch halten (öffentlich aufrufbar → streng gebremst) ----------

const GATE_MS = 5 * 60 * 1000;
const HOME_MAX_AGE_MS = 30 * 60 * 1000;
const g = globalThis as typeof globalThis & { __sternTvRefresh?: Promise<string> | null };

/** eine Etappe Abgleich mit Stern, höchstens alle 5 Min. je Seite (TV / Statistik) für alle Fernseher zusammen */
export function refreshForTv(what: "tv" | "stats"): Promise<string> {
  if (!g.__sternTvRefresh) {
    g.__sternTvRefresh = runRefresh(what).finally(() => {
      g.__sternTvRefresh = null;
    });
  }
  return g.__sternTvRefresh;
}

async function runRefresh(what: "tv" | "stats"): Promise<string> {
  if (!sternConfigured()) return "keine Stern-Zugangsdaten";
  const gateKey = `tv_refresh:${what}`; // TV und Statistik je eigene Bremse
  const last = await readState<{ at: string }>(gateKey);
  if (last && Date.now() - Date.parse(last.at) < GATE_MS) return "gerade erst";
  await writeState(gateKey, { at: new Date().toISOString() });
  if (what === "stats") {
    const { syncStats } = await import("./stats");
    await syncStats(false);
    return "Statistik";
  }
  const home = await readState<HomeSyncInfo>("home_sync");
  if (!home || Date.now() - Date.parse(home.at) > HOME_MAX_AGE_MS) {
    const { syncHome } = await import("./sync");
    await syncHome();
    return "Highscores";
  }
  const { syncLeaderboards } = await import("./leaderboardsSync");
  await syncLeaderboards(false);
  return "Ranglisten";
}
