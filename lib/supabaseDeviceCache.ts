// 📟💡 Gemeinsamer Kurzzeit-Zwischenspeicher für die Geräte-Abfragen (Flipper-Displays + LED-Brücke)
//
// 14 Displays fragen alle 10 s – fast immer dieselben Turnierdaten (Runden, Spiele, Scores, Spieler, Flipper).
// Statt jede Abfrage einzeln an Supabase zu schicken, merkt sich der Server gleiche Lese-Anfragen DEVICE_CACHE_MS
// lang und gibt sie an alle Displays weiter (gleichzeitige gleiche Anfragen warten auf dieselbe Antwort).
// → Supabase wird pro Turnier etwa alle 5 s einmal gefragt statt 14× in 10 s (weniger Egress + weniger Logs).
//
// Nur 2 s (Timer/Status, La-Ola-Effekte, welches Turnier – die Displays fragen eh nur alle 10 s): tournaments,
// app_settings. Gar nicht: tournament_feed (frische Rekord-Meldungen fürs LED-Licht).
// Schreibt die Route selbst etwas (upsert/update/…), wird der Speicher dieser Tabelle sofort verworfen.
// Neue Scores erscheinen dadurch höchstens DEVICE_CACHE_MS später am Display.

import { createClient } from "@supabase/supabase-js";

export const DEVICE_CACHE_MS = 5_000;
const SHORT_CACHE_MS = 2_000;
const SHORT_TABLES = new Set(["tournaments", "app_settings"]);
const NO_CACHE_TABLES = new Set(["tournament_feed"]);
const MAX_ENTRIES = 300;

type Hit = { at: number; status: number; statusText: string; headers: [string, string][]; body: ArrayBuffer };
const cache = new Map<string, Hit>();
const inflight = new Map<string, Promise<Hit>>();

function tableOf(url: string): string {
  const p = new URL(url).pathname;
  const i = p.indexOf("/rest/v1/");
  return i >= 0 ? p.slice(i + 9).split("/")[0] : "";
}

function toResponse(h: Hit): Response {
  return new Response(h.body.slice(0), { status: h.status, statusText: h.statusText, headers: h.headers });
}

function prune(now: number) {
  cache.forEach((h, k) => {
    if (now - h.at >= DEVICE_CACHE_MS) cache.delete(k);
  });
  while (cache.size > MAX_ENTRIES) {
    const first = cache.keys().next().value;
    if (first === undefined) break;
    cache.delete(first);
  }
}

async function cachedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const method = String(init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const table = tableOf(url);
  const plain = () => fetch(input, { ...init, cache: "no-store" });

  if (method !== "GET") {
    // eigener Schreibzugriff → gemerkte Antworten dieser Tabelle verwerfen
    if (table) cache.forEach((_h, k) => k.includes(`/rest/v1/${table}`) && cache.delete(k));
    return plain();
  }
  if (!table || NO_CACHE_TABLES.has(table)) return plain();

  const h = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  const key = [url, h.get("accept") ?? "", h.get("prefer") ?? "", h.get("range") ?? "", h.get("accept-profile") ?? ""].join("|");
  const now = Date.now();
  const ttl = SHORT_TABLES.has(table) ? SHORT_CACHE_MS : DEVICE_CACHE_MS;
  const hit = cache.get(key);
  if (hit && now - hit.at < ttl) return toResponse(hit);

  let p = inflight.get(key);
  if (!p) {
    p = (async () => {
      const res = await plain();
      const body = await res.arrayBuffer();
      const entry: Hit = { at: Date.now(), status: res.status, statusText: res.statusText, headers: Array.from(res.headers.entries()), body };
      if (res.ok) {
        prune(entry.at);
        cache.set(key, entry);
      }
      return entry;
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return toResponse(await p);
}

/** Wie supabaseAdmin(), aber gleiche Lese-Anfragen der Geräte werden kurz gemeinsam benutzt (siehe oben) */
export function supabaseDeviceRead() {
  const url = process.env.SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  if (!url || !key) throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  return createClient(url, key, {
    auth: { persistSession: false },
    global: { fetch: cachedFetch },
  });
}
