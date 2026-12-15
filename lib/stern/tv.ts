// 📺 Stern-TV (öffentliche Wand-Anzeige, ohne Login): /s/stern/tv (Highscores deiner Heimgeräte) und /s/stern/statistik
// Bewusst NUR die eigenen Flipper – keine Ranglisten anderer Orte.
// Liest NUR aus Supabase und gibt nur Anzeige-Felder heraus (Namen/Initialen, Punkte, Logos) –
// keine E-Mail, Adresse, QR-Daten, Tokens oder Stern-IDs.
// Frisch gehalten über refreshForTv(): höchstens 1 Etappe alle 5 Min. (egal wie viele Fernseher),
// darin gelten zusätzlich die Bremsen der einzelnen Abgleiche (Highscores 30 Min., Statistik 1 h).

import { supabaseAdmin } from "@/lib/supabaseServer";
import { sternConfigured } from "./client";
import { readState, writeState, loadHomeMachines, loadRecentHighScores, type HomeSyncInfo } from "./store";
import type { TitleLook } from "./homeMachines";
import type { MyStats, TrophySummary } from "./stats";
import type { TrophyHighlights } from "./trophy";

// ---------- Spiel-Hintergrundbilder (Artwork) ----------
// Stern liefert sie in den Erfolgs-Details je Spiel mit (trophy_detail:<id> → game.background, vom Statistik-Abgleich).

const norm = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

async function loadBackgrounds(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const r = await supabaseAdmin().from("stern_state").select("bg:value->game->background, name:value->game->name").like("key", "trophy_detail:%");
  if (r.error) return out;
  for (const row of (r.data || []) as { bg: unknown; name: unknown }[]) {
    if (typeof row.bg === "string" && row.bg && typeof row.name === "string") out.set(norm(row.name), row.bg);
  }
  return out;
}

const bgOf = (bgs: Map<string, string>, name: string) => bgs.get(norm(name)) || null;

// ---------- Einstellungen (Stern-Reiter → 📺 TV) ----------

export type TvSettings = { perSlide: 2 | 4 | 6 };
const SETTINGS_KEY = "tv_settings";
const PER_SLIDE = [2, 4, 6] as const;

export async function loadTvSettings(): Promise<TvSettings> {
  const v = await readState<Partial<TvSettings>>(SETTINGS_KEY).catch(() => null);
  const n = Number(v?.perSlide);
  return { perSlide: (PER_SLIDE as readonly number[]).includes(n) ? (n as TvSettings["perSlide"]) : 4 };
}

export async function saveTvSettings(input: { perSlide?: unknown }): Promise<TvSettings> {
  const n = Number(input.perSlide);
  if (!(PER_SLIDE as readonly number[]).includes(n)) throw new Error("Kacheln je Bild: 2, 4 oder 6");
  const next: TvSettings = { perSlide: n as TvSettings["perSlide"] };
  await writeState(SETTINGS_KEY, next);
  return next;
}

// ---------- Highscores ----------

export type TvMachine = {
  title: string;
  online: boolean;
  lastPlayed: string | null;
  look: TitleLook | null;
  background: string | null;
  scores: { rank: number; label: string; score: number; name: string }[];
};
export type TvNews = { title: string; score: number; name: string; rank: number | null; at: string };
export type SternTvData = { machines: TvMachine[]; news: TvNews[]; fetchedAt: string | null; settings: TvSettings };

const RANK_LABEL = ["Grand Champion", "1.", "2.", "3.", "4."];

export async function loadSternTv(): Promise<SternTvData> {
  const [rows, sync, looks, stats, recent, bgs, settings] = await Promise.all([
    loadHomeMachines(),
    readState<HomeSyncInfo>("home_sync"),
    readState<Record<string, TitleLook>>("title_looks"),
    readState<MyStats>("my_stats"),
    loadRecentHighScores(30),
    loadBackgrounds(),
    loadTvSettings(),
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
      background: bgOf(bgs, m.title),
      scores: (m.highScores || [])
        .slice()
        .sort((a, b) => a.rank - b.rank)
        .slice(0, 5)
        .map((h, i) => ({ rank: h.rank, label: RANK_LABEL[i] || `${h.rank}.`, score: h.score, name: h.name || h.initials || "?" })),
    };
  });

  // Neu: Highscores der letzten 7 Tage
  const weekAgo = Date.now() - 7 * 86400 * 1000;
  const news: TvNews[] = recent
    .filter((r) => Date.parse(r.first_seen_at) >= weekAgo)
    .slice(0, 8)
    .map((r) => ({ title: r.title, score: r.score, name: r.name, rank: r.rank_when_seen ?? null, at: r.first_seen_at }));

  return { machines, news, fetchedAt: sync?.at || null, settings };
}

// ---------- Meine Statistik ----------

export type SternTvStats = {
  user: { username: string | null; initials: string | null; avatarUrl: string | null; color: string | null } | null;
  profile: { xp: number | null; achievements: number | null; gamesPlayed: number | null; daysPlayed: number | null; dayStreak: number | null; bestDayStreak: number | null; weekStreak: number | null } | null;
  badges: { name: string; url: string; count: number }[];
  titles: { name: string; logo: string | null; background: string | null; from: string | null; to: string | null; best: number | null; avg: number | null; last: number | null; lastDate: string | null; percentile: number | null }[];
  trophies: { name: string; logo: string | null; background: string | null; earned: number | null; total: number | null }[];
  rarest: { name: string; game: string; rarity: number; icon: string | null }[];
  recent: { name: string; game: string; date: string | null; icon: string | null }[];
  nextGoals: { name: string; game: string; rarity: number }[];
  fetchedAt: string | null;
};

export async function loadSternTvStats(): Promise<SternTvStats> {
  const [stats, summary, highlights, bgs] = await Promise.all([
    readState<MyStats>("my_stats"),
    readState<TrophySummary>("trophy_summary"),
    readState<TrophyHighlights>("trophy_highlights"),
    loadBackgrounds(),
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
        background: bgOf(bgs, t.name),
        from: t.gradientStart,
        to: t.gradientStop,
        best: t.stats?.max_score ?? null,
        avg: t.stats?.avg_score ?? null,
        last: t.stats?.most_recent_score ?? null,
        lastDate: t.stats?.most_recent_date ?? null,
        percentile: t.stats?.score_percentile ?? null,
      }))
      .sort((a, b) => (b.lastDate || "").localeCompare(a.lastDate || "")),
    trophies: (summary?.games || []).filter((g) => g.total).map((g) => ({ name: g.name, logo: g.logo, background: bgOf(bgs, g.name), earned: g.earned, total: g.total })),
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
  if (home && Date.now() - Date.parse(home.at) < HOME_MAX_AGE_MS) return "noch frisch";
  const { syncHome } = await import("./sync");
  await syncHome();
  return "Highscores";
}
