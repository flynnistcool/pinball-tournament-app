// 🌍 IFPA – Turnierergebnisse, Kalender, Serien, Auffrischen beim Programmstart (nur Server).
// Felder laut API-Beschreibung (api.ifpapinball.com/docs/api.json, Version 2.1) – defensiv gelesen.

import {
  countryRankFinder,
  fetchIfpaPlayer,
  fetchIfpaPlayersBatch,
  ifpaGet,
  IFPA_CACHE_MS,
  isObj,
  numOrNull,
  strOrNull,
  withChange,
  withCountryRank,
  type IfpaSummary,
  type Obj,
} from "@/lib/ifpa";
import type { supabaseAdmin } from "@/lib/supabaseServer";

type Sb = ReturnType<typeof supabaseAdmin>;

// Kleiner Zwischenspeicher je Server-Instanz (Kalender/Serien ändern sich selten)
const memo = new Map<string, { at: number; value: unknown }>();
async function cached<T>(key: string, ms: number, load: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.value as T;
  const value = await load();
  memo.set(key, { at: Date.now(), value });
  if (memo.size > 200) {
    const first = memo.keys().next().value;
    if (first !== undefined) memo.delete(first);
  }
  return value;
}
const HOURS = 60 * 60 * 1000;

// ─────────────────────────────────────────────────────────────────────────────
// 🏅 Turnierergebnisse eines Spielers (/player/{id}/results/MAIN/{ACTIVE|NONACTIVE|INACTIVE})

export type IfpaResult = {
  tournamentId: number;
  name: string;
  event: string | null;
  date: string;
  country: string | null;
  countryCode: string | null;
  position: number | null;
  points: number | null;
  originalPoints: number | null;
  /** ACTIVE = zählt aktuell für den Rang */
  type: "ACTIVE" | "NONACTIVE" | "INACTIVE";
};

export async function fetchIfpaResults(id: number): Promise<IfpaResult[]> {
  return cached(`results:${id}`, 6 * HOURS, async () => {
    const out: IfpaResult[] = [];
    for (const type of ["ACTIVE", "NONACTIVE", "INACTIVE"] as const) {
      let raw: unknown;
      try {
        raw = await ifpaGet(`/player/${encodeURIComponent(String(id))}/results/MAIN/${type}`);
      } catch {
        continue; // 404 = keine Ergebnisse dieser Art
      }
      const list: unknown[] = isObj(raw) && Array.isArray(raw.results) ? raw.results : [];
      for (const r of list) {
        if (!isObj(r)) continue;
        const tid = numOrNull(r.tournament_id);
        if (!tid) continue;
        out.push({
          tournamentId: tid,
          name: strOrNull(r.tournament_name) ?? `Turnier ${tid}`,
          event: strOrNull(r.event_name),
          date: String(r.event_date ?? ""),
          country: strOrNull(r.country_name),
          countryCode: strOrNull(r.country_code),
          position: numOrNull(r.position),
          points: numOrNull(r.current_points),
          originalPoints: numOrNull(r.original_points),
          type,
        });
      }
    }
    out.sort((a, b) => b.date.localeCompare(a.date));
    return out;
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 📅 Kommende Turniere (/tournament/search, future_flag=Y)

export type IfpaEvent = {
  id: number;
  name: string;
  event: string | null;
  type: string | null;
  start: string;
  end: string | null;
  city: string | null;
  location: string | null;
  country: string | null;
  countryCode: string | null;
  director: string | null;
  website: string | null;
  players: number | null;
  qualifying: string | null;
  finals: string | null;
  lat: number | null;
  lng: number | null;
};

/** Versuch je Abfrage-Variante (zur Fehlersuche im Kalender sichtbar) */
export type IfpaEventTry = { label: string; status: string; count: number };

const COUNTRY_CODE: Record<string, string> = {
  Germany: "DE",
  Austria: "AT",
  Switzerland: "CH",
  Netherlands: "NL",
  Belgium: "BE",
  Denmark: "DK",
  "Czech Republic": "CZ",
  Poland: "PL",
  France: "FR",
  "United Kingdom": "GB",
};

function toEvent(t: Obj): IfpaEvent {
  return {
    id: numOrNull(t.tournament_id) ?? 0,
    name: strOrNull(t.tournament_name) ?? "?",
    event: strOrNull(t.event_name),
    type: strOrNull(t.event_type),
    start: String(t.event_start_date ?? ""),
    end: strOrNull(t.event_end_date),
    city: strOrNull(t.city),
    location: strOrNull(t.location_name),
    country: strOrNull(t.country_name),
    countryCode: strOrNull(t.country_code),
    director: strOrNull(t.director_name),
    website: strOrNull(t.website),
    players: numOrNull(t.player_count),
    qualifying: strOrNull(t.qualifying_format),
    finals: strOrNull(t.finals_format),
    lat: numOrNull(t.latitude),
    lng: numOrNull(t.longitude),
  };
}

/**
 * 📅 Kommende Turniere. Die Beschreibung lässt offen, ob "country" Name oder Kürzel erwartet und wie
 * future_flag genau filtert → mehrere Varianten nacheinander, die erste mit Treffern gewinnt.
 * Immer selbst nachgefiltert: Start (bzw. Ende) ab heute und Start bis Zeitraum-Ende, gewünschtes Land.
 */
export async function searchIfpaEvents(opts: { country: string; days: number }): Promise<{ events: IfpaEvent[]; tries: IfpaEventTry[] }> {
  const today = new Date();
  const end = new Date(today.getTime() + opts.days * 24 * HOURS);
  const d = (x: Date) => x.toISOString().slice(0, 10);
  const code = COUNTRY_CODE[opts.country] ?? (opts.country.length === 2 ? opts.country.toUpperCase() : null);
  const key = `events3:${opts.country}:${opts.days}:${d(today)}`;
  const res = await cached(key, 3 * HOURS, async () => {
    const base = { sort_mode: "START_DATE", total: "250" };
    const variants: { label: string; q: Record<string, string> }[] = [
      { label: `Name + Zeitraum`, q: { ...base, country: opts.country, start_date: d(today), end_date: d(end), sort_order: "ASC" } },
      ...(code ? [{ label: `Kürzel ${code} + Zeitraum`, q: { ...base, country: code, start_date: d(today), end_date: d(end), sort_order: "ASC" } }] : []),
      { label: `Name + nur Zukunft`, q: { ...base, country: opts.country, start_date: d(today), end_date: d(end), future_flag: "Y", sort_order: "ASC" } },
      { label: `Name, neueste zuerst`, q: { ...base, country: opts.country, sort_order: "DESC" } },
      ...(code ? [{ label: `Kürzel ${code}, neueste zuerst`, q: { ...base, country: code, sort_order: "DESC" } }] : []),
    ];
    const tries: IfpaEventTry[] = [];
    const startMin = d(today);
    const startMax = d(end);
    const wantCountry = (e: IfpaEvent) =>
      !e.countryCode && !e.country
        ? true
        : (code && e.countryCode?.toUpperCase() === code) || e.country?.toLowerCase() === opts.country.toLowerCase();
    for (const v of variants) {
      let raw: unknown;
      try {
        raw = await ifpaGet(`/tournament/search?${new URLSearchParams(v.q).toString()}`);
      } catch (e) {
        tries.push({ label: v.label, status: e instanceof Error ? e.message.replace("IFPA antwortet mit Fehler ", "Fehler ") : "Fehler", count: 0 });
        continue;
      }
      const list: unknown[] = isObj(raw) && Array.isArray(raw.tournaments) ? raw.tournaments : [];
      const all = list.filter(isObj).map(toEvent).filter((t) => t.id > 0 && t.start);
      const events = all
        .filter((t) => (t.end ?? t.start).slice(0, 10) >= startMin && t.start.slice(0, 10) <= startMax && wantCountry(t))
        .sort((a, b) => a.start.localeCompare(b.start));
      tries.push({ label: v.label, status: `${all.length} gefunden`, count: events.length });
      if (events.length) return { events, tries };
    }
    return { events: [], tries };
  });
  if (!res.events.length) memo.delete(key); // leeres Ergebnis nicht merken → nächstes Mal neu fragen
  return res;
}

// ─────────────────────────────────────────────────────────────────────────────
// 🏅 Meisterschafts-Serien (/series/*)

export type IfpaSeries = { code: string; title: string; hasRegions: boolean; years: number[] };
export type IfpaRegion = { code: string; name: string };
export type IfpaStanding = {
  rank: number | null;
  playerId: number;
  name: string;
  city: string | null;
  countryCode: string | null;
  points: number | null;
  events: number | null;
  wins: number | null;
};

export async function fetchIfpaSeriesList(): Promise<IfpaSeries[]> {
  return cached("series:list", 24 * HOURS, async () => {
    const raw = await ifpaGet(`/series/list?all=Y`);
    const list: unknown[] = isObj(raw) && Array.isArray(raw.series) ? raw.series : [];
    return list
      .filter(isObj)
      .map((x) => ({
        code: String(x.code ?? ""),
        title: strOrNull(x.title) ?? String(x.code ?? ""),
        hasRegions: x.has_regions_flag === true || x.has_regions_flag === "Y",
        years: (Array.isArray(x.years) ? x.years : []).map((y) => Number(y)).filter((y) => Number.isFinite(y)),
      }))
      .filter((x) => x.code);
  });
}

export async function fetchIfpaSeriesRegions(code: string, year: number): Promise<IfpaRegion[]> {
  return cached(`series:regions:${code}:${year}`, 24 * HOURS, async () => {
    const raw = await ifpaGet(`/series/${encodeURIComponent(code)}/regions?year=${year}`);
    const list: unknown[] = isObj(raw) && Array.isArray(raw.active_regions) ? raw.active_regions : [];
    return list
      .filter(isObj)
      .map((r) => ({ code: String(r.region_code ?? ""), name: strOrNull(r.region_name) ?? String(r.region_code ?? "") }))
      .filter((r) => r.code);
  });
}

export async function fetchIfpaSeriesStandings(
  code: string,
  year: number,
  region: string
): Promise<{ regionName: string | null; standings: IfpaStanding[] }> {
  return cached(`series:standings:${code}:${year}:${region}`, 6 * HOURS, async () => {
    const q = new URLSearchParams({ year: String(year), region_code: region });
    const raw = await ifpaGet(`/series/${encodeURIComponent(code)}/standings?${q.toString()}`);
    const o: Obj = isObj(raw) ? raw : {};
    const list: unknown[] = Array.isArray(o.standings) ? o.standings : [];
    return {
      regionName: strOrNull(o.region_name),
      standings: list
        .filter(isObj)
        .map((r) => ({
          rank: numOrNull(r.series_rank),
          playerId: numOrNull(r.player_id) ?? 0,
          name: strOrNull(r.player_name) ?? "?",
          city: strOrNull(r.city),
          countryCode: strOrNull(r.country_code),
          points: numOrNull(r.wppr_points),
          events: numOrNull(r.event_count),
          wins: numOrNull(r.win_count),
        }))
        .filter((r) => r.playerId > 0),
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 🔄 Veraltete Profile auffrischen (beim Programmstart): nur, was älter als IFPA_CACHE_MS ist.
// Höchstens einmal je 30 min je Server-Instanz.

let lastStaleRun = 0;

export async function refreshStaleProfiles(sb: Sb): Promise<{ updated: number; skipped?: string }> {
  if (Date.now() - lastStaleRun < 30 * 60 * 1000) return { updated: 0, skipped: "eben erst" };
  lastStaleRun = Date.now();
  const { data } = await sb.from("profiles").select("id, ifpa_id, ifpa_data, ifpa_fetched_at").not("ifpa_id", "is", null);
  const cutoff = Date.now() - IFPA_CACHE_MS;
  const rows = ((data ?? []) as { id: string; ifpa_id: number | null; ifpa_data: unknown; ifpa_fetched_at: string | null }[]).filter(
    (r) => r.ifpa_id && (!r.ifpa_fetched_at || new Date(r.ifpa_fetched_at).getTime() < cutoff)
  );
  if (!rows.length) return { updated: 0 };
  const fresh = await fetchIfpaPlayersBatch(rows.map((r) => Number(r.ifpa_id)));
  const byId = new Map(fresh.map((s) => [s.id, s]));
  const find = countryRankFinder();
  const now = new Date().toISOString();
  let updated = 0;
  for (const r of rows) {
    const s = byId.get(Number(r.ifpa_id));
    if (!s) continue;
    const full = withChange(r.ifpa_data, await withCountryRank(s, find));
    const { error } = await sb.from("profiles").update({ ifpa_data: full, ifpa_fetched_at: now }).eq("id", r.id);
    if (!error) updated++;
  }
  return { updated };
}

// ─────────────────────────────────────────────────────────────────────────────
// 🌍 Aktuelle Weltrangliste (/rankings/wppr) – die ersten N Plätze

export type IfpaWorldRow = {
  playerId: number;
  rank: number | null;
  lastMonthRank: number | null;
  name: string;
  photo: string | null;
  country: string | null;
  countryCode: string | null;
  points: number | null;
  rating: number | null;
  events: number | null;
};

export async function fetchIfpaWorldTop(count: number): Promise<IfpaWorldRow[]> {
  const n = Math.min(100, Math.max(1, Math.round(count)));
  return cached(`world:${n}`, 6 * HOURS, async () => {
    const raw = await ifpaGet(`/rankings/wppr?start_pos=1&count=${n}`);
    const list: unknown[] = isObj(raw) && Array.isArray(raw.rankings) ? raw.rankings : [];
    return list
      .filter(isObj)
      .map((r) => ({
        playerId: numOrNull(r.player_id) ?? 0,
        rank: numOrNull(r.current_rank),
        lastMonthRank: numOrNull(r.last_month_rank),
        name: strOrNull(r.name) ?? "?",
        photo: strOrNull(r.profile_photo),
        country: strOrNull(r.country_name),
        countryCode: strOrNull(r.country_code),
        points: numOrNull(r.wppr_points),
        rating: numOrNull(r.rating_value),
        events: numOrNull(r.event_count),
      }))
      .filter((r) => r.playerId > 0)
      .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 🌍 Einzelner Spieler (Weltrangliste anklicken) inkl. Landes-Rang – 6 h zwischengespeichert

export async function fetchIfpaPlayerCached(id: number): Promise<IfpaSummary | null> {
  return cached(`player:${id}`, 6 * HOURS, async () => {
    const s = await fetchIfpaPlayer(id);
    return s ? withCountryRank(s, countryRankFinder()) : null;
  });
}
