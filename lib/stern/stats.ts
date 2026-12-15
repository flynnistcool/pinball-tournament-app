// 📊 „Meine Statistiken“: Score-Statistik je Spiel + Trophy Room → Supabase (nur Server!)
//
// Alles liegt in stern_state (supabase_stern.sql), keine eigene Tabelle:
//   my_stats          Profil (nur unkritische Felder), Spiele mit Score-Statistik, Abzeichen
//   my_stats_job      Zwischenstand, solange die Spiele einzeln abgefragt werden
//   trophy_summary    XP/Serien, Achievement-Zahlen je Spiel, Bestwerte je Ausführung
//   trophy_index      wann welche Achievement-Seite zuletzt geladen wurde
//   trophy_detail:<id> alle Achievements eines Spiels
//   trophy_highlights seltenste Erfolge, nächste Ziele, zuletzt freigeschaltet
//
// Abgleich in Etappen (≤ ~40 s je Aufruf, wegen Vercel). Anfragen-Budget wie in der alten App:
//   Übersicht höchstens stündlich (mit „Aktualisieren“ frühestens nach 5 Min.),
//   Achievement-Seiten je Spiel höchstens alle 20 Std. – oder sofort, wenn sich die Zahl geändert hat.

import { supabaseAdmin } from "@/lib/supabaseServer";
import { STERN_API, STERN_CMS, sleep, sternGet, sternPage, sternRequestCount } from "./client";
import { flightText } from "./flight";
import { deleteState, readState, writeState } from "./store";
import {
  computeHighlights,
  parseEditionBests,
  parseGameDetail,
  parseGames,
  parseProfile,
  type EditionBest,
  type TrophyDetail,
  type TrophyGame,
  type TrophyHighlights,
  type TrophyProfile,
} from "./trophy";
import { ingestFullStats } from "./history";

const HOUR = 60 * 60 * 1000;
const SUMMARY_MAX_AGE = HOUR;
const STATS_MAX_AGE = HOUR;
const MIN_REFRESH = 5 * 60 * 1000;
const DETAIL_MAX_AGE = 20 * HOUR;
const DETAIL_PAUSE_MS = 3000;
const STATS_PAUSE_MS = 500;
const BUDGET_MS = 40 * 1000;

export const USER_DETAIL_URL = `${STERN_API}/v2/portal/user_detail/`;

export type TitleScoreStats = {
  max_score: number | null;
  avg_score: number | null;
  most_recent_score: number | null;
  most_recent_date: string | null;
  score_percentile: number | null;
};
export type TitleStat = {
  id: string;
  name: string;
  squareLogo: string | null;
  wideLogo: string | null;
  gradientStart: string | null;
  gradientStop: string | null;
  machineCount: number;
  homeEditions: string[];
  stats: TitleScoreStats | null;
  error?: string;
};
export type SternUser = { username: string | null; initials: string | null; avatarUrl: string | null; backgroundColorHex: string | null; joinedDate: string | null };
export type Badge = { name: string; url: string; count: number };
export type MyStats = { user: SternUser; titles: TitleStat[]; badges: Badge[]; badgeTotal: number; fetchedAt: string };
type StatsJob = Omit<MyStats, "fetchedAt"> & { startedAt: string; userId: string; next: number };
export type TrophySummary = { profile: TrophyProfile; games: TrophyGame[]; editionBests: EditionBest[]; fetchedAt: string };
type TrophyIndex = Record<string, { fetchedAt: string; earned: number | null }>;
export type StoredDetail = TrophyDetail & { fetchedAt: string; earned: number | null };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Obj = Record<string, any>;

const ageOf = (iso: string | null | undefined) => (iso ? Date.now() - Date.parse(iso) : Infinity);

// ---------- Stern-Zugriffe ----------

export async function fetchUserId(): Promise<{ userId: string; detail: Obj }> {
  const detail = await sternGet<{ user?: Obj }>(USER_DETAIL_URL);
  const user = detail.user || {};
  const userId = user.pk ?? user.id;
  if (userId === null || userId === undefined) throw new Error("Keine Benutzer-Nummer im Stern-Profil");
  await writeState("stern_user", { userId: String(userId) });
  return { userId: String(userId), detail: user };
}

export async function knownUserId(): Promise<string> {
  const s = await readState<{ userId: string }>("stern_user");
  return s?.userId || (await fetchUserId()).userId;
}

export async function fetchTitleStats(userId: string, titleId: string): Promise<TitleScoreStats> {
  const s = await sternGet<Obj>(
    `${STERN_API}/v1/portal/user_title_stats/?user_id=${encodeURIComponent(userId)}&title_id=${encodeURIComponent(titleId)}`
  );
  const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
  return {
    max_score: num(s.max_score),
    avg_score: num(s.avg_score),
    most_recent_score: num(s.most_recent_score),
    most_recent_date: s.most_recent_date || null,
    score_percentile: num(s.score_percentile),
  };
}

// ---------- Etappe: Trophy-Übersicht ----------

async function refreshSummary(prev: TrophySummary | null): Promise<TrophySummary> {
  const profile = parseProfile(flightText(await sternPage("/trophy-room/badges")));
  await sleep(1000);
  const games = parseGames(await sternPage("/trophy-room/achievements"));
  let editionBests = prev?.editionBests || [];
  try {
    await sleep(1000);
    editionBests = parseEditionBests(flightText(await sternPage("/trophy-room/scores")));
  } catch {
    // Bestwerte je Ausführung bleiben dann auf dem letzten Stand
  }
  const summary = { profile, games, editionBests, fetchedAt: new Date().toISOString() };
  await writeState("trophy_summary", summary);
  return summary;
}

// ---------- Etappe: Score-Statistik je Spiel ----------

async function startStatsJob(summary: TrophySummary | null): Promise<StatsJob> {
  const { userId, detail: user } = await fetchUserId();
  const profile: Obj = user.profile || {};
  await sleep(STATS_PAUSE_MS);
  const list = await sternGet<{ user?: { machines?: Obj[] } }>(`${STERN_CMS}/v1/portal/user_registered_machines/?group_type=home`);

  // Ein Eintrag je Titel (mehrere Geräte können denselben Titel haben)
  const titles = new Map<string, TitleStat>();
  for (const m of list.user?.machines || []) {
    if (m.archived) continue;
    const t: Obj | undefined = m.model?.title;
    if (!t || t.id === null || t.id === undefined) continue;
    const id = String(t.id);
    const entry: TitleStat = titles.get(id) || {
      id,
      name: t.name,
      squareLogo: t.square_logo || null,
      wideLogo: t.variable_width_logo || null,
      gradientStart: t.gradient_start || null,
      gradientStop: t.gradient_stop || null,
      machineCount: 0,
      homeEditions: [],
      stats: null,
    };
    entry.machineCount += 1;
    const ed = m.model?.type_name;
    if (ed && !entry.homeEditions.includes(ed)) entry.homeEditions.push(ed);
    titles.set(id, entry);
  }
  // Auch alle anderen gespielten Spiele (bekannt aus dem Trophy Room)
  const add = (id: string, name: string, info: Obj = {}) => {
    if (titles.has(id) || !/^\d+$/.test(id)) return;
    titles.set(id, {
      id,
      name,
      squareLogo: info.squareLogo || null,
      wideLogo: info.wideLogo || null,
      gradientStart: info.gradientStart || null,
      gradientStop: info.gradientStop || null,
      machineCount: 0,
      homeEditions: [],
      stats: null,
    });
  };
  for (const g of summary?.games || []) add(g.titleId, g.name, { wideLogo: g.logo });
  for (const b of summary?.editionBests || []) add(b.titleId, b.name, b.info);

  // Abzeichen kommen als Liste mit Wiederholungen → nach Name zählen
  const badgeMap = new Map<string, Badge>();
  for (const b of (profile.badges || []) as Obj[]) {
    const e = badgeMap.get(b.name);
    if (e) e.count += 1;
    else badgeMap.set(b.name, { name: b.name, url: b.badge_url, count: 1 });
  }
  const job: StatsJob = {
    startedAt: new Date().toISOString(),
    userId,
    next: 0,
    // Nur unkritische Profilfelder (keine E-Mail, Adresse, QR-Daten)
    user: {
      username: user.username || null,
      initials: profile.initials || null,
      avatarUrl: profile.avatar_url || null,
      backgroundColorHex: profile.background_color_hex || null,
      joinedDate: profile.joined_date || null,
    },
    titles: [...titles.values()],
    badges: [...badgeMap.values()],
    badgeTotal: (profile.badges || []).length,
  };
  await writeState("my_stats_job", job);
  return job;
}

// ---------- ein Abgleich-Schritt ----------

export type StatsSyncResult = { remaining: number; requests: number; summaryRan: boolean; statsDone: boolean; detailsFetched: number };

async function runStep(force: boolean): Promise<StatsSyncResult> {
  const startedAt = Date.now();
  const before = sternRequestCount();
  const left = () => BUDGET_MS - (Date.now() - startedAt);

  // 1) Trophy-Übersicht
  let summary = await readState<TrophySummary>("trophy_summary");
  let summaryRan = false;
  if (ageOf(summary?.fetchedAt) > (force ? MIN_REFRESH : SUMMARY_MAX_AGE)) {
    try {
      summary = await refreshSummary(summary);
      summaryRan = true;
    } catch (err) {
      if (!summary) throw err;
    }
  }

  // 2) Score-Statistik je Spiel
  let job = await readState<StatsJob>("my_stats_job");
  const stats = await readState<MyStats>("my_stats");
  let statsDone = false;
  if (!job && ageOf(stats?.fetchedAt) > (force ? MIN_REFRESH : STATS_MAX_AGE)) job = await startStatsJob(summary);
  if (job) {
    while (job.next < job.titles.length && left() > 5000) {
      const t = job.titles[job.next];
      try {
        t.stats = await fetchTitleStats(job.userId, t.id);
        delete t.error;
      } catch {
        t.stats = null;
        t.error = "Statistik nicht verfügbar";
      }
      job.next += 1;
      await sleep(STATS_PAUSE_MS);
    }
    if (job.next >= job.titles.length) {
      const done: MyStats = { user: job.user, titles: job.titles, badges: job.badges, badgeTotal: job.badgeTotal, fetchedAt: new Date().toISOString() };
      await writeState("my_stats", done);
      await deleteState("my_stats_job");
      await ingestFullStats(done.titles); // 🕒 Spielverlauf: Änderungen seit der letzten Prüfung
      statsDone = true;
      job = null;
    } else {
      await writeState("my_stats_job", job);
    }
  }

  // 3) Achievement-Seiten je Spiel
  const index = (await readState<TrophyIndex>("trophy_index")) || {};
  const stale = (summary?.games || []).filter((g) => {
    const d = index[g.titleId];
    return !d || ageOf(d.fetchedAt) > DETAIL_MAX_AGE || d.earned !== g.earned;
  });
  let detailsFetched = 0;
  for (const g of stale) {
    if (left() < 8000) break;
    try {
      const detail = parseGameDetail(flightText(await sternPage(`/trophy-room/achievements/${g.titleId}`)));
      const at = new Date().toISOString();
      await writeState(`trophy_detail:${g.titleId}`, { ...detail, fetchedAt: at, earned: g.earned });
      index[g.titleId] = { fetchedAt: at, earned: g.earned };
    } catch {
      // nicht lesbar → in 20 Std. erneut versuchen, statt jedes Mal
      index[g.titleId] = { fetchedAt: new Date().toISOString(), earned: g.earned };
    }
    detailsFetched += 1;
    await sleep(DETAIL_PAUSE_MS);
  }
  if (detailsFetched) {
    await writeState("trophy_index", index);
    if (summary) await writeState("trophy_highlights", computeHighlights(summary.games, await loadAllDetails(summary.games)));
  } else if (summaryRan && summary) {
    await writeState("trophy_highlights", computeHighlights(summary.games, await loadAllDetails(summary.games)));
  }

  const remaining = (job ? job.titles.length - job.next : 0) + (stale.length - detailsFetched);
  return { remaining, requests: sternRequestCount() - before, summaryRan, statsDone, detailsFetched };
}

async function loadAllDetails(games: TrophyGame[]): Promise<Record<string, TrophyDetail>> {
  const keys = games.map((g) => `trophy_detail:${g.titleId}`);
  const out: Record<string, TrophyDetail> = {};
  if (!keys.length) return out;
  const { data, error } = await supabaseAdmin().from("stern_state").select("key,value").in("key", keys);
  if (error) throw new Error(error.message);
  for (const r of (data || []) as { key: string; value: TrophyDetail | null }[]) {
    if (r.value) out[r.key.slice("trophy_detail:".length)] = r.value;
  }
  return out;
}

const g = globalThis as typeof globalThis & { __sternStatsSync?: Promise<StatsSyncResult> | null };

/** Ein Abgleich-Schritt; parallele Aufrufe teilen sich einen. Solange "remaining" > 0: erneut aufrufen. */
export function syncStats(force = false): Promise<StatsSyncResult> {
  if (!g.__sternStatsSync) {
    g.__sternStatsSync = runStep(force).finally(() => {
      g.__sternStatsSync = null;
    });
  }
  return g.__sternStatsSync;
}

// ---------- Lesen für die Anzeige (keine Stern-Anfrage) ----------

export async function loadStatsOverview() {
  const [stats, summary, highlights, job] = await Promise.all([
    readState<MyStats>("my_stats"),
    readState<TrophySummary>("trophy_summary"),
    readState<TrophyHighlights>("trophy_highlights"),
    readState<StatsJob>("my_stats_job"),
  ]);
  return {
    stats,
    trophies: summary ? { profile: summary.profile, games: summary.games, editionBests: summary.editionBests, fetchedAt: summary.fetchedAt } : null,
    highlights,
    job: job ? { done: job.next, total: job.titles.length } : null,
  };
}

export async function loadTrophyDetail(titleId: string): Promise<StoredDetail | null> {
  return readState<StoredDetail>(`trophy_detail:${titleId}`);
}
