// 📋 Stern-Ranglisten (Insider Connected Leaderboards) – Abrufen und Auswerten (nur Server!)
//
// Quellen (nur lesen):
//  - Seite insider.sternpinball.com/playnow/leaderboards: laufende Ranglisten, in denen du stehst
//    (+ dein Stern-Name) → so werden neue Orte automatisch gefunden
//  - JSON (api.prd / cms.prd …/portal):
//      v1 leaderboards/<code>/                          Details (Geräte) → Ort einer Rangliste
//      v1 game_machines/<id>                            Ort eines Geräts
//      v2 game_locations_with_games/?location=<id>      Ortsname
//      v2 leaderboard_events/?event_state=all&location= alle Ranglisten eines Ortes
//      v1 leaderboards/?event_code=<code>&event_state=all  komplette Liste je Spiel
//
// Die Auswertung (parse…) ist rein und ohne Stern-Zugriff; das Speichern liegt in leaderboardsStore.ts.

import { STERN_API, STERN_CMS, STERN_PAUSE_MS, sleep, sternGet, sternPage } from "./client";
import { enclosingObject, flightText } from "./flight";

export type LbEntry = { rank: number; username: string; score: number; avatar: string | null; color: string | null; me: boolean };
export type LbGame = { name: string; entries: LbEntry[] };
export type LbEvent = {
  code: string;
  name: string;
  locationId: string;
  city: string | null;
  start: string | null;
  stop: string | null;
  running: boolean;
  past: boolean;
  sternEvent: boolean;
  type: string | null;
};
export type LbLocationInfo = { id: string; name: string | null; city: string | null };

// ---------- Auswerten (rein) ----------

/** Laufende Ranglisten (Code + dein Stern-Name) aus der Seite /playnow/leaderboards */
export function parseRunningFromPage(html: string): { code: string; username: string | null }[] {
  const text = flightText(html);
  const out: { code: string; username: string | null }[] = [];
  const seen = new Set<string>();
  let i = -1;
  while ((i = text.indexOf('"currentUsername"', i + 1)) >= 0) {
    const o = enclosingObject(text, i);
    const slug = o?.slug ? String(o.slug) : null;
    if (slug && !seen.has(slug)) {
      seen.add(slug);
      out.push({ code: slug, username: o?.currentUsername ? String(o.currentUsername) : null });
    }
  }
  return out;
}

type RawScore = { title_name: string; username: string; score: number; avatar_path?: string; background_color_hex?: string };
type RawScores = { leaderboard?: { titles?: { title_name: string }[]; scores?: RawScore[] } };

/** Komplette Liste je Spiel, sortiert, mit Markierung "das bist du" */
export function parseScores(json: RawScores, username: string | null): LbGame[] {
  const lb = json.leaderboard || {};
  const byGame = new Map<string, RawScore[]>();
  for (const t of lb.titles || []) byGame.set(t.title_name, []);
  for (const s of lb.scores || []) {
    if (!byGame.has(s.title_name)) byGame.set(s.title_name, []);
    byGame.get(s.title_name)!.push(s);
  }
  const me = (username || "").toLowerCase();
  return [...byGame.entries()].map(([name, list]) => ({
    name,
    entries: [...list]
      .sort((a, b) => b.score - a.score)
      .map((s, idx) => ({
        rank: idx + 1,
        username: s.username,
        score: Number(s.score) || 0,
        avatar: s.avatar_path || null,
        color: s.background_color_hex || null,
        me: Boolean(me) && String(s.username).toLowerCase() === me,
      })),
  }));
}

type RawEvent = {
  code: string;
  name?: string;
  start_date?: string | null;
  stop_date?: string | null;
  active?: boolean;
  is_live_event?: boolean;
  is_past_event?: boolean;
  stern_event?: boolean;
  type?: string | null;
  location?: string | null;
};

export function parseLocationEvents(json: { data?: RawEvent[] }, locationId: string, fallbackCity: string | null): LbEvent[] {
  return (json.data || []).map((e) => ({
    code: e.code,
    name: String(e.name || "").trim(),
    locationId,
    city: e.location || fallbackCity,
    start: e.start_date || null,
    stop: e.stop_date || null,
    running: Boolean(e.is_live_event || (e.active && !e.is_past_event)),
    past: Boolean(e.is_past_event),
    sternEvent: Boolean(e.stern_event),
    type: e.type || null,
  }));
}

/** Orts-Nummer aus einem eingefügten Stern-Link (oder nur die Zahl) */
export function locationIdFromInput(input: string): string | null {
  const s = String(input || "").trim();
  const m = s.match(/[?&]location=(\d+)/) || s.match(/\/locations\/(\d+)/) || s.match(/^(\d+)$/);
  return m ? m[1] : null;
}

/** Ranglisten-Code aus einem eingefügten Stern-Link */
export function eventCodeFromInput(input: string): string | null {
  const m = String(input || "").match(/leaderboards\/([A-Za-z0-9-]{6,})/);
  return m ? m[1] : null;
}

// ---------- Abrufen (Stern) ----------

async function get<T>(url: string): Promise<T> {
  const data = await sternGet<T>(url);
  await sleep(STERN_PAUSE_MS);
  return data;
}

export async function fetchRunning(): Promise<{ code: string; username: string | null }[]> {
  const html = await sternPage("/playnow/leaderboards");
  await sleep(STERN_PAUSE_MS);
  return parseRunningFromPage(html);
}

/** Ort einer Rangliste über ihr erstes Gerät (2 Anfragen) */
export async function fetchLocationOfEvent(code: string): Promise<LbLocationInfo | null> {
  const detail = await get<{ data?: { machines?: number[] } }>(`${STERN_API}/v1/portal/leaderboards/${encodeURIComponent(code)}/`);
  const machineId = detail.data?.machines?.[0];
  if (!machineId) return null;
  const machine = await get<{ location?: { pk?: number; name?: string; city?: string; state?: string } }>(
    `${STERN_CMS}/v1/portal/game_machines/${machineId}`
  );
  const loc = machine.location;
  if (!loc?.pk) return null;
  return { id: String(loc.pk), name: loc.name || null, city: [loc.city, loc.state].filter(Boolean).join(", ") || null };
}

export async function fetchLocationInfo(id: string): Promise<LbLocationInfo | null> {
  const json = await get<{ locations?: { location?: { name?: string; city?: string; state?: string } }[] }>(
    `${STERN_CMS}/v2/portal/game_locations_with_games/?location=${encodeURIComponent(id)}`
  );
  const loc = json.locations?.[0]?.location;
  return loc ? { id, name: loc.name || null, city: [loc.city, loc.state].filter(Boolean).join(", ") || null } : null;
}

export async function fetchLocationEvents(id: string, city: string | null): Promise<LbEvent[]> {
  const json = await get<{ data?: RawEvent[] }>(
    `${STERN_API}/v2/portal/leaderboard_events/?event_state=all&location=${encodeURIComponent(id)}`
  );
  return parseLocationEvents(json, id, city);
}

export async function fetchEventScores(code: string, username: string | null): Promise<LbGame[]> {
  const json = await get<RawScores>(`${STERN_API}/v1/portal/leaderboards/?event_code=${encodeURIComponent(code)}&event_state=all`);
  return parseScores(json, username);
}
