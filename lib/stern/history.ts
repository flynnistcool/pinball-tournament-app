// 🕒 Spielverlauf (nur Server!) – Tabelle stern_history aus supabase_stern_statistik.sql, Zustand in stern_state "history"
//
// Stern merkt sich je Spiel nur den LETZTEN Score (user_title_stats). Diese Logik bemerkt, wenn sich
// der Wert ändert, und schreibt einen Eintrag in den eigenen Verlauf.
//
// Nichts wird von selbst abgefragt, außer „Spielen“ ist an. Dann:
//  - Zu Hause: alle 5 Min. eine kleine Anfrage (Liste der Heimgeräte). Hat sich „zuletzt gespielt“ eines
//    Geräts geändert, wird die Statistik dieses Spiels geprüft.
//  - Unterwegs: die gewählten Spiele werden bei jeder Prüfung abgefragt.
//  - Stündlich: alle Spiele einmal (über „Meine Statistiken“) – erwischt auch Spiele unterwegs.
//  „Spielen“ schaltet sich nach der gewählten Zeit selbst ab; beim Beenden wird ein letztes Mal geprüft.
// Die stündliche Aktualisierung von „Meine Statistiken“ läuft auch ohne „Spielen“ (Statistik-/TV-Seite).
// Was sie dann findet, wird als source "hourly" + Ort "unknown" gespeichert und getrennt angezeigt
// („zufällig entdeckt“) – der echte Verlauf zeigt nur Funde während „Spielen“ (Wunsch des Nutzers).
//
// Anders als in der alten App gibt es keinen Server-Timer (geht auf Vercel nicht): Die geöffnete
// Stern-Seite ruft alle 5 Min. tickHistory() auf – und/oder der Supabase-Wecker (/api/public/stern-cron).
// Die feste Sperre claimGate("gate:history_fast") sorgt dafür, dass trotzdem höchstens alle ~5 Min. geprüft wird.
// Ort: „Zu Hause“, wenn ein Heimgerät dieses Titels höchstens 10 Min. vor/nach dem Score gespielt wurde.

import { supabaseAdmin } from "@/lib/supabaseServer";
import { STERN_CMS, sleep, sternGet, sternRequestCount } from "./client";
import { claimGate, readState, SternTablesMissing, writeState } from "./store";
import { fetchTitleStats, knownUserId, syncStats, type MyStats, type TitleScoreStats, type TrophySummary } from "./stats";

export const FAST_MINUTES = 5;
const FAST_GAP_MS = 4 * 60 * 1000; // mehrere offene Fenster + Wecker → trotzdem höchstens alle ~5 Min.
const HISTORY_GATE = "gate:history_fast";
const FULL_MS = 60 * 60 * 1000;
const HOME_MATCH_MS = 10 * 60 * 1000;
const MAX_PLAY_TIMES = 30;
const TITLE_PAUSE_MS = 500;

export type Play = { startedAt: string; until: string; away: { titleIds: string[]; location: string } | null };
type HistoryState = {
  lastSeen: Record<string, { date: string; score: number }>;
  machines: Record<string, { titleId: string; name: string; edition: string | null; playTimes: string[] }>;
  play: Play | null;
  baselineDone: boolean;
  recordingSince: string | null;
  status: { lastFastCheck: string | null; lastFullCheck: string | null; lastError: string | null };
};
export type HistoryEntry = {
  id: string;
  title_id: string;
  game: string;
  score: number;
  played_at: string;
  record: boolean;
  where_played: "home" | "away" | "unknown"; // "unknown": ohne „Spielen“ entdeckt, Ort nicht beobachtet
  location: string | null;
  edition: string | null;
  source: string;
  imported: boolean;
  detected_at: string;
};

function check(error: { code?: string; message?: string } | null): void {
  if (!error) return;
  if (error.code === "42P01" || error.code === "PGRST205" || /does not exist|could not find the table/i.test(error.message || "")) {
    throw new SternTablesMissing("supabase_stern_statistik.sql");
  }
  throw new Error(error.message || "Datenbankfehler");
}

async function loadState(): Promise<HistoryState> {
  const s = await readState<Partial<HistoryState>>("history");
  return {
    lastSeen: s?.lastSeen || {},
    machines: s?.machines || {},
    play: s?.play || null,
    baselineDone: Boolean(s?.baselineDone),
    recordingSince: s?.recordingSince || null,
    status: { lastFastCheck: null, lastFullCheck: null, lastError: null, ...(s?.status || {}) },
  };
}

const isPlaying = (st: HistoryState) => Boolean(st.play) && Date.parse(st.play!.until) > Date.now();

function classify(st: HistoryState, titleId: string, playedAt: string): Pick<HistoryEntry, "where_played" | "location" | "edition"> {
  const t = Date.parse(playedAt);
  for (const m of Object.values(st.machines)) {
    if (m.titleId === titleId && m.playTimes.some((p) => Math.abs(Date.parse(p) - t) <= HOME_MATCH_MS)) {
      return { where_played: "home", location: "Zu Hause", edition: m.edition };
    }
  }
  if (!isPlaying(st)) return { where_played: "unknown", location: null, edition: null }; // ohne „Spielen“ nicht beobachtet
  const away = st.play?.away;
  if (away && away.titleIds.includes(titleId)) return { where_played: "away", location: away.location || null, edition: null };
  return { where_played: "away", location: null, edition: null };
}

/** Vergleicht die aktuelle Statistik eines Spiels mit dem letzten Stand; bei Änderung → neuer Eintrag */
function ingest(st: HistoryState, titleId: string, name: string, stats: TitleScoreStats | null, source: string): HistoryEntry | null {
  const id = String(titleId);
  if (!stats || !stats.most_recent_date || stats.most_recent_score === null) return null;
  const prev = st.lastSeen[id];
  if (prev && prev.date === stats.most_recent_date) return null;
  st.lastSeen[id] = { date: stats.most_recent_date, score: stats.most_recent_score };
  if (!st.recordingSince) st.recordingSince = new Date().toISOString();
  const imported = !prev && (!st.baselineDone || Date.parse(stats.most_recent_date) < Date.parse(st.recordingSince));
  return {
    id: `${id}-${stats.most_recent_date}`,
    title_id: id,
    game: name,
    score: stats.most_recent_score,
    played_at: stats.most_recent_date,
    record: stats.max_score !== null && stats.most_recent_score >= stats.max_score,
    ...classify(st, id, stats.most_recent_date),
    source: imported ? "start" : source,
    imported,
    detected_at: new Date().toISOString(),
  };
}

async function saveEntries(entries: HistoryEntry[]): Promise<void> {
  if (!entries.length) return;
  check((await supabaseAdmin().from("stern_history").upsert(entries, { onConflict: "id", ignoreDuplicates: true })).error);
}

/** Komplettes Ergebnis von „Meine Statistiken“ einspeisen (ohne weitere Stern-Anfragen) */
export async function ingestFullStats(titles: { id: string; name: string; stats: TitleScoreStats | null }[]): Promise<number> {
  try {
    const st = await loadState();
    // Während „Spielen“ zählt ein Fund zum echten Verlauf ("play-hourly"), sonst „zufällig entdeckt“ ("hourly")
    const source = isPlaying(st) ? "play-hourly" : "hourly";
    const entries = titles.map((t) => ingest(st, t.id, t.name, t.stats, source)).filter((e): e is HistoryEntry => Boolean(e));
    await saveEntries(entries);
    st.baselineDone = true;
    st.status.lastFullCheck = new Date().toISOString();
    await writeState("history", st);
    return entries.length;
  } catch {
    return 0; // Tabelle fehlt noch → Statistik trotzdem speichern
  }
}

async function titleName(titleId: string): Promise<string> {
  const stats = await readState<MyStats>("my_stats");
  const known = stats?.titles.find((t) => t.id === titleId)?.name;
  if (known) return known;
  const summary = await readState<TrophySummary>("trophy_summary");
  return summary?.games.find((g) => g.titleId === titleId)?.name || summary?.editionBests.find((b) => b.titleId === titleId)?.name || `Spiel ${titleId}`;
}

export type TickResult = { checked: boolean; newEntries: number; requests: number; play: Play | null; skipped?: string };

async function runTick(force: boolean): Promise<TickResult> {
  const before = sternRequestCount();
  await supabaseAdmin().from("stern_history").select("id").limit(1).then((r) => check(r.error)); // Tabelle da?
  const st = await loadState();
  if (!st.play) return { checked: false, newEntries: 0, requests: 0, play: null, skipped: "Spielen ist aus" };
  if (force) await writeState(HISTORY_GATE, { at: new Date().toISOString() });
  else if (!(await claimGate(HISTORY_GATE, FAST_GAP_MS))) {
    return { checked: false, newEntries: 0, requests: 0, play: st.play, skipped: "gerade erst geprüft" };
  }
  const finalCheck = !isPlaying(st);
  const entries: HistoryEntry[] = [];
  try {
    const list = await sternGet<{ user?: { machines?: Record<string, any>[] } }>( // eslint-disable-line @typescript-eslint/no-explicit-any
      `${STERN_CMS}/v1/portal/user_registered_machines/?group_type=home`
    );
    const changed = new Set<string>();
    for (const m of list.user?.machines || []) {
      if (m.archived) continue;
      const titleId = String(m.model?.title?.id ?? "");
      const lastPlayed: string | null = m.last_played || null;
      const known = st.machines[m.id];
      if (known && lastPlayed && !known.playTimes.includes(lastPlayed)) changed.add(titleId);
      const playTimes = known ? [...known.playTimes] : [];
      if (lastPlayed && !playTimes.includes(lastPlayed)) playTimes.push(lastPlayed);
      st.machines[m.id] = {
        titleId,
        name: m.model?.title?.name || `Gerät ${m.id}`,
        edition: m.model?.type_name || null,
        playTimes: playTimes.slice(-MAX_PLAY_TIMES),
      };
    }
    const toCheck = new Map<string, string>([...changed].map((id) => [id, "home-trigger"]));
    for (const id of st.play.away?.titleIds || []) if (!toCheck.has(id)) toCheck.set(id, "away-mode");
    if (toCheck.size) {
      const userId = await knownUserId();
      for (const [titleId, source] of toCheck) {
        await sleep(TITLE_PAUSE_MS);
        const stats = await fetchTitleStats(userId, titleId);
        const e = ingest(st, titleId, await titleName(titleId), stats, source);
        if (e) entries.push(e);
      }
    }
    st.status.lastFastCheck = new Date().toISOString();
    st.status.lastError = null;
  } catch (err) {
    st.status.lastError = `${new Date().toISOString()}: ${err instanceof Error ? err.message : String(err)}`;
  }
  if (finalCheck) st.play = null;
  await saveEntries(entries);
  await writeState("history", st);

  // Stündlich alle Spiele (läuft über „Meine Statistiken“; speist den Verlauf am Ende selbst ein)
  if (!finalCheck && Date.now() - Date.parse(st.status.lastFullCheck || "1970-01-01") >= FULL_MS) {
    await syncStats(false).catch(() => undefined);
  }
  return { checked: true, newEntries: entries.length, requests: sternRequestCount() - before, play: st.play };
}

const g = globalThis as typeof globalThis & { __sternHistoryTick?: Promise<TickResult> | null };

/** Eine Prüfung (nie zwei gleichzeitig). Ohne "force" höchstens alle ~5 Min. */
export function tickHistory(force = false): Promise<TickResult> {
  if (!g.__sternHistoryTick) {
    g.__sternHistoryTick = runTick(force).finally(() => {
      g.__sternHistoryTick = null;
    });
  }
  return g.__sternHistoryTick;
}

/** „Spielen“ einschalten. away = { titleIds, location } beim Spielen woanders. */
export async function startPlay(hours: number, away: { titleIds?: unknown; location?: unknown } | null): Promise<TickResult> {
  const h = Math.min(Math.max(Number(hours) || 3, 0.5), 12);
  const titleIds = (Array.isArray(away?.titleIds) ? away!.titleIds : []).map(String).filter((id) => /^\d+$/.test(id));
  const st = await loadState();
  st.play = {
    startedAt: new Date().toISOString(),
    until: new Date(Date.now() + h * 3600 * 1000).toISOString(),
    away: away ? { titleIds, location: String(away.location || "").slice(0, 80).trim() } : null,
  };
  await writeState("history", st);
  return tickHistory(true); // gleich einmal prüfen (merkt sich den Ausgangsstand der Heimgeräte)
}

/** „Spielen“ beenden; eine letzte Prüfung erwischt das letzte Spiel. */
export async function stopPlay(): Promise<TickResult> {
  const st = await loadState();
  if (!st.play) return { checked: false, newEntries: 0, requests: 0, play: null };
  st.play.until = new Date().toISOString();
  await writeState("history", st);
  return tickHistory(true);
}

export async function loadHistory() {
  const st = await loadState();
  const { data, error } = await supabaseAdmin().from("stern_history").select("*").order("played_at", { ascending: false }).limit(2000);
  check(error);
  const stats = await readState<MyStats>("my_stats");
  const summary = await readState<TrophySummary>("trophy_summary");
  const titles = new Map<string, string>();
  for (const g of summary?.games || []) titles.set(g.titleId, g.name);
  for (const t of stats?.titles || []) titles.set(t.id, t.name);
  return {
    entries: (data || []) as HistoryEntry[],
    play: st.play ? { ...st.play, active: isPlaying(st) } : null,
    status: { ...st.status, fastMinutes: FAST_MINUTES, homeMachines: Object.keys(st.machines).length, baselineDone: st.baselineDone },
    titles: [...titles].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "de")),
    // 📋 Tagesstand: Sterns aktuelle Liste je Spiel (aus „Meine Statistiken“, keine eigene Stern-Anfrage)
    daily: stats
      ? {
          fetchedAt: stats.fetchedAt,
          titles: stats.titles
            .filter((t) => t.stats?.most_recent_date)
            .map((t) => ({ id: t.id, name: t.name, logo: t.squareLogo, ...t.stats! }))
            .sort((a, b) => Date.parse(b.most_recent_date || "") - Date.parse(a.most_recent_date || "")),
        }
      : null,
  };
}
