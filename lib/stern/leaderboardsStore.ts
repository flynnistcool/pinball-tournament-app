// 💾 Stern-Ranglisten in Supabase (nur Server!) – Tabellen aus supabase_stern_ranglisten.sql

import { supabaseAdmin } from "@/lib/supabaseServer";
import { SternTablesMissing } from "./store";
import type { LbEvent, LbGame, LbLocationInfo } from "./leaderboards";

function check(error: { code?: string; message?: string } | null): void {
  if (!error) return;
  if (error.code === "42P01" || error.code === "PGRST205" || /does not exist|could not find the table/i.test(error.message || "")) {
    throw new SternTablesMissing("supabase_stern_ranglisten.sql");
  }
  throw new Error(error.message || "Datenbankfehler");
}

export type LbLocationRow = {
  id: string;
  name: string | null;
  city: string | null;
  source: "auto" | "manual";
  added_at: string;
  last_fetched: string | null;
};

export type LbEventRow = {
  code: string;
  name: string;
  location_id: string | null;
  city: string | null;
  start_at: string | null;
  stop_at: string | null;
  running: boolean;
  past: boolean;
  stern_event: boolean;
  event_type: string | null;
  games: LbGame[];
  with_me: boolean;
  scores_fetched_at: string | null;
};

export type MyRankRow = { at: string; code: string; game: string; rank: number; score: number };

// ---------- Orte ----------

export async function listLocations(): Promise<LbLocationRow[]> {
  const { data, error } = await supabaseAdmin().from("stern_locations").select("*").order("added_at");
  check(error);
  return (data || []) as LbLocationRow[];
}

/** Ort anlegen (falls neu) bzw. Name/Ort ergänzen. "source" wird bei bestehenden Orten nicht geändert. */
export async function addLocation(loc: LbLocationInfo, source: "auto" | "manual"): Promise<void> {
  const sb = supabaseAdmin();
  const { data, error } = await sb.from("stern_locations").select("id").eq("id", loc.id).maybeSingle();
  check(error);
  if (data) {
    const patch: Record<string, string> = {};
    if (loc.name) patch.name = loc.name;
    if (loc.city) patch.city = loc.city;
    if (Object.keys(patch).length) check((await sb.from("stern_locations").update(patch).eq("id", loc.id)).error);
    return;
  }
  check((await sb.from("stern_locations").insert({ id: loc.id, name: loc.name, city: loc.city, source })).error);
}

export async function setLocationFetched(id: string, at: string, info?: LbLocationInfo | null): Promise<void> {
  const patch: Record<string, string> = { last_fetched: at };
  if (info?.name) patch.name = info.name;
  if (info?.city) patch.city = info.city;
  check((await supabaseAdmin().from("stern_locations").update(patch).eq("id", id)).error);
}

/** Ort nicht mehr verfolgen: Ort + seine Ranglisten löschen (dein Platz-Verlauf bleibt) */
export async function removeLocation(id: string): Promise<void> {
  const sb = supabaseAdmin();
  check((await sb.from("stern_events").delete().eq("location_id", id)).error);
  check((await sb.from("stern_locations").delete().eq("id", id)).error);
}

// ---------- Ranglisten ----------

/** Stammdaten speichern; Spiele/Scores bleiben dabei unverändert */
export async function upsertEvents(events: LbEvent[], at: string): Promise<void> {
  if (!events.length) return;
  const rows = events.map((e) => ({
    code: e.code,
    name: e.name,
    location_id: e.locationId,
    city: e.city,
    start_at: e.start,
    stop_at: e.stop,
    running: e.running,
    past: e.past,
    stern_event: e.sternEvent,
    event_type: e.type,
    updated_at: at,
  }));
  check((await supabaseAdmin().from("stern_events").upsert(rows, { onConflict: "code" })).error);
}

/** Ranglisten, deren Scores (neu) geladen werden müssen: noch nie geladen, oder laufend und älter als "since" */
export async function eventsToFetch(since: string): Promise<{ code: string; running: boolean }[]> {
  const { data, error } = await supabaseAdmin()
    .from("stern_events")
    .select("code,running,start_at")
    .or(`scores_fetched_at.is.null,and(running.eq.true,scores_fetched_at.lt."${since}")`)
    .order("running", { ascending: false })
    .order("start_at", { ascending: false });
  check(error);
  return (data || []) as { code: string; running: boolean }[];
}

export async function saveEventScores(code: string, games: LbGame[], at: string): Promise<void> {
  const withMe = games.some((g) => g.entries.some((x) => x.me));
  check(
    (await supabaseAdmin().from("stern_events").update({ games, with_me: withMe, scores_fetched_at: at, updated_at: at }).eq("code", code))
      .error
  );
  if (withMe) await recordMyRanks(code, games, at);
}

async function recordMyRanks(code: string, games: LbGame[], at: string): Promise<void> {
  const sb = supabaseAdmin();
  const { data, error } = await sb.from("stern_my_ranks").select("game,rank,score,at").eq("code", code).order("at", { ascending: false });
  check(error);
  const last = new Map<string, { rank: number; score: number }>();
  for (const r of (data || []) as MyRankRow[]) if (!last.has(r.game)) last.set(r.game, r);
  const rows = games
    .map((g) => ({ g, mine: g.entries.find((x) => x.me) }))
    .filter(({ g, mine }) => mine && (last.get(g.name)?.rank !== mine.rank || Number(last.get(g.name)?.score) !== mine.score))
    .map(({ g, mine }) => ({ at, code, game: g.name, rank: mine!.rank, score: mine!.score }));
  if (rows.length) check((await sb.from("stern_my_ranks").insert(rows)).error);
}

/** Alles für die Anzeige. Spiele/Listen nur für Ranglisten mit dir – außer "allGames". */
export async function loadLeaderboards(allGames: boolean): Promise<{ events: LbEventRow[]; locations: LbLocationRow[]; myRanks: MyRankRow[] }> {
  const sb = supabaseAdmin();
  const [ev, loc, ranks] = await Promise.all([
    sb.from("stern_events").select("code,name,location_id,city,start_at,stop_at,running,past,stern_event,event_type,with_me,scores_fetched_at"),
    sb.from("stern_locations").select("*").order("added_at"),
    sb.from("stern_my_ranks").select("at,code,game,rank,score").order("at"),
  ]);
  check(ev.error);
  check(loc.error);
  check(ranks.error);
  const events = ((ev.data || []) as Omit<LbEventRow, "games">[]).map((e) => ({ ...e, games: [] as LbGame[] }));
  const wanted = events.filter((e) => allGames || e.with_me).map((e) => e.code);
  for (let i = 0; i < wanted.length; i += 100) {
    const part = wanted.slice(i, i + 100);
    const g = await sb.from("stern_events").select("code,games").in("code", part);
    check(g.error);
    const byCode = new Map(((g.data || []) as { code: string; games: LbGame[] }[]).map((x) => [x.code, x.games]));
    for (const e of events) if (byCode.has(e.code)) e.games = byCode.get(e.code) || [];
  }
  return { events, locations: (loc.data || []) as LbLocationRow[], myRanks: (ranks.data || []) as MyRankRow[] };
}
