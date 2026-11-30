// 🌍 IFPA-API (api.ifpapinball.com, Version 2.1) – nur Server.
// Schlüssel aus der Umgebungsvariable IFPA_API_KEY, wird als Header X-API-Key geschickt (nie in der Adresse/Logs).
// Die Antworten werden defensiv gelesen (Felder können fehlen) und auf eine kleine Zusammenfassung reduziert.

const BASE = "https://api.ifpapinball.com";

export type IfpaSummary = {
  id: number;
  name: string;
  country: string | null;
  countryCode: string | null;
  photo: string | null;
  wpprRank: number | null;
  wpprPoints: number | null;
  ratingValue: number | null;
  ratingRank: number | null;
  highestRank: number | null;
  lastMonthRank: number | null;
  lastYearRank: number | null;
  events: number | null;
  /** 🇩🇪 Platz im eigenen Land (Position in /rankings/country) – null = nicht ermittelt */
  countryRank?: number | null;
  /** 📰 letzte Rang-Änderung (bei einer Aktualisierung erkannt); announced = schon im Turnier-Ticker gemeldet */
  change?: IfpaChange | null;
};

export type IfpaChange = {
  from: number | null;
  to: number | null;
  countryFrom: number | null;
  countryTo: number | null;
  at: string;
  announced?: boolean;
};

export type IfpaSearchHit = { id: number; name: string; country: string | null; wpprRank: number | null; rating: number | null; photo: string | null };

export function ifpaConfigured(): boolean {
  return Boolean(process.env.IFPA_API_KEY);
}

/** 24 h – öfter fragen wir die IFPA je Spieler nicht */
export const IFPA_CACHE_MS = 24 * 60 * 60 * 1000;

export type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
export const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
export const strOrNull = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

export async function ifpaGet(path: string): Promise<unknown> {
  const key = process.env.IFPA_API_KEY;
  if (!key) throw new Error("IFPA_API_KEY fehlt (in Vercel bzw. .env.local eintragen)");
  const res = await fetch(BASE + path, {
    headers: { "X-API-Key": key, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`IFPA antwortet mit Fehler ${res.status}`);
  return res.json();
}

/** Einen Spieler aus einer IFPA-Antwort lesen (player[0] bzw. das Objekt selbst) */
export function summarizeIfpaPlayer(raw: unknown): IfpaSummary | null {
  const p = isObj(raw) && Array.isArray(raw.player) ? raw.player[0] : raw;
  if (!isObj(p)) return null;
  const id = numOrNull(p.player_id);
  if (!id) return null;
  const stats = isObj(p.player_stats) ? p.player_stats : {};
  const system = isObj(stats.system) ? stats.system : {};
  const open: Obj = isObj(system.open) ? system.open : isObj(stats.open) ? stats.open : stats;
  const name = [strOrNull(p.first_name), strOrNull(p.last_name)].filter(Boolean).join(" ") || `IFPA ${id}`;
  return {
    id,
    name,
    country: strOrNull(p.country_name),
    countryCode: strOrNull(p.country_code),
    photo: strOrNull(p.profile_photo) ?? strOrNull(p.profile_photo_url),
    wpprRank: numOrNull(open.current_rank),
    wpprPoints: numOrNull(open.current_points),
    ratingValue: numOrNull(open.ratings_value),
    ratingRank: numOrNull(open.ratings_rank),
    highestRank: numOrNull(open.highest_rank),
    lastMonthRank: numOrNull(open.last_month_rank),
    lastYearRank: numOrNull(open.last_year_rank),
    events: numOrNull(open.total_events_all_time),
  };
}

export async function fetchIfpaPlayer(id: number): Promise<IfpaSummary | null> {
  return summarizeIfpaPlayer(await ifpaGet(`/player/${encodeURIComponent(String(id))}`));
}

/** 🔎 Suche nach Name (Treffer-Liste, max. 25) */
export async function searchIfpaPlayers(name: string): Promise<IfpaSearchHit[]> {
  const raw = await ifpaGet(`/player/search?name=${encodeURIComponent(name)}`);
  // laut Beschreibung: { search_filter, count, total_results, results: [...] }
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : isObj(raw) && Array.isArray(raw.results)
      ? raw.results
      : isObj(raw)
      ? ((Object.values(raw).find((v) => Array.isArray(v)) as unknown[] | undefined) ?? [])
      : [];
  return list
    .filter(isObj)
    .map((r) => {
      const id = numOrNull(r.player_id);
      if (!id) return null;
      return {
        id,
        name: [strOrNull(r.first_name), strOrNull(r.last_name)].filter(Boolean).join(" ") || `IFPA ${id}`,
        country: strOrNull(r.country_name),
        wpprRank: numOrNull(r.wppr_rank ?? r.current_rank),
        rating: numOrNull(r.rating_value ?? r.ratings_value),
        photo: strOrNull(r.profile_photo_url) ?? strOrNull(r.profile_photo),
      };
    })
    .filter((x): x is IfpaSearchHit => x !== null)
    .slice(0, 25);
}

// ─────────────────────────────────────────────────────────────────────────────
// Mehrere Spieler auf einmal (bis 50 je Abruf)

export async function fetchIfpaPlayersBatch(ids: number[]): Promise<IfpaSummary[]> {
  const out: IfpaSummary[] = [];
  const uniq = Array.from(new Set(ids.filter((x) => Number.isFinite(x) && x > 0)));
  for (let i = 0; i < uniq.length; i += 50) {
    const raw = await ifpaGet(`/player?players=${uniq.slice(i, i + 50).join(",")}`);
    const list: unknown[] = isObj(raw) && Array.isArray(raw.player) ? raw.player : Array.isArray(raw) ? raw : [];
    for (const p of list) {
      const s = summarizeIfpaPlayer(p);
      if (s) out.push(s);
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// 🇩🇪 Landes-Rang: Position in /rankings/country (seitenweise, bis der Spieler gefunden ist).
// Eine Instanz je Anfrage → die Länderliste wird nur einmal geladen, auch für viele Spieler.

const COUNTRY_PAGE = 250;
const COUNTRY_MAX_PAGES = 8; // höchstens 2.000 Plätze je Land

export function countryRankFinder() {
  const pages = new Map<string, { ids: number[]; done: boolean }>();
  return async function find(countryCode: string | null, playerId: number): Promise<number | null> {
    if (!countryCode) return null;
    const code = countryCode.toUpperCase();
    let st = pages.get(code);
    if (!st) {
      st = { ids: [], done: false };
      pages.set(code, st);
    }
    for (;;) {
      const idx = st.ids.indexOf(playerId);
      if (idx >= 0) return idx + 1;
      if (st.done || st.ids.length >= COUNTRY_PAGE * COUNTRY_MAX_PAGES) return null;
      const raw = await ifpaGet(`/rankings/country?country=${encodeURIComponent(code)}&start_pos=${st.ids.length + 1}&count=${COUNTRY_PAGE}`);
      const list: unknown[] = isObj(raw) && Array.isArray(raw.rankings) ? raw.rankings : [];
      const ids = list.map((r) => (isObj(r) ? numOrNull(r.player_id) ?? 0 : 0));
      st.ids.push(...ids);
      if (ids.length < COUNTRY_PAGE) st.done = true;
    }
  };
}

/** Zusammenfassung + Landes-Rang (Fehler beim Landes-Rang sind nicht schlimm → null) */
export async function withCountryRank(s: IfpaSummary, find: ReturnType<typeof countryRankFinder>): Promise<IfpaSummary> {
  if (!s.wpprRank) return { ...s, countryRank: null };
  try {
    return { ...s, countryRank: await find(s.countryCode, s.id) };
  } catch {
    return { ...s, countryRank: null };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 📈 Rang-Verlauf (/player/{id}/rank_history, ganze Geschichte), alt → neu

export type IfpaHistory = {
  rank: { date: string; rank: number; points: number | null }[];
  rating: { date: string; rating: number }[];
};

export async function fetchIfpaHistory(id: number): Promise<IfpaHistory> {
  const raw = await ifpaGet(`/player/${encodeURIComponent(String(id))}/rank_history?active_flag=N`);
  const o: Obj = isObj(raw) ? raw : {};
  const rank = (Array.isArray(o.rank_history) ? (o.rank_history as unknown[]) : [])
    .filter(isObj)
    .map((r) => ({ date: String(r.rank_date ?? ""), rank: numOrNull(r.rank_position) ?? 0, points: numOrNull(r.wppr_points) }))
    .filter((r) => r.date && r.rank > 0);
  const rating = (Array.isArray(o.rating_history) ? (o.rating_history as unknown[]) : [])
    .filter(isObj)
    .map((r) => ({ date: String(r.rating_date ?? ""), rating: numOrNull(r.rating) ?? 0 }))
    .filter((r) => r.date && r.rating > 0);
  rank.sort((a, b) => a.date.localeCompare(b.date));
  rating.sort((a, b) => a.date.localeCompare(b.date));
  return { rank, rating };
}

// ─────────────────────────────────────────────────────────────────────────────
// 📰 Rang-Änderung erkennen: neue Werte mit den gespeicherten vergleichen.
// Hat sich WPPR- oder Landes-Rang geändert → neue Änderung (noch nicht gemeldet); sonst bleibt die alte stehen.

export function withChange(old: unknown, fresh: IfpaSummary): IfpaSummary {
  const o = isObj(old) ? old : null;
  const oldChange = o && isObj(o.change) ? (o.change as IfpaChange) : null;
  if (!o) return { ...fresh, change: null };
  const from = numOrNull(o.wpprRank);
  const cFrom = numOrNull(o.countryRank);
  const wChanged = from !== null && fresh.wpprRank !== null && from !== fresh.wpprRank;
  // Landes-Rang nur vergleichen, wenn beide bekannt sind (sonst fehlende Werte als "Änderung")
  const cChanged = cFrom !== null && fresh.countryRank != null && cFrom !== fresh.countryRank;
  if (!wChanged && !cChanged) return { ...fresh, change: oldChange };
  return {
    ...fresh,
    change: {
      from,
      to: fresh.wpprRank,
      countryFrom: cFrom,
      countryTo: fresh.countryRank ?? null,
      at: new Date().toISOString(),
      announced: false,
    },
  };
}
