// 🌐 Stern-Anfragen (nur Server!) – merkt sich das Token, verlängert es bei Bedarf
// und meldet sich nur neu an, wenn es nicht anders geht (schont das Stern-Konto).
//
// Das Token liegt im Speicher des Servers (globalThis, übersteht auch das Neuladen im
// Entwicklungsmodus) und zusätzlich in Supabase (stern_state 'auth'), damit nicht jede
// neue Vercel-Instanz sich neu bei Stern anmelden muss.

import { sternLogin, sternRefresh, type SternToken } from "./auth";
import { loadToken, saveToken } from "./store";

export const STERN_CMS = "https://cms.prd.sternpinball.io/api";
export const STERN_API = "https://api.prd.sternpinball.io/api";

/** Pause zwischen zwei Stern-Anfragen (ms) */
export const STERN_PAUSE_MS = 700;

const LOCATION_HEADER = JSON.stringify({
  country: process.env.STERN_COUNTRY || "DE",
  state: process.env.STERN_STATE || "BY",
  stateName: process.env.STERN_STATE_NAME || "Bayern",
  continent: process.env.STERN_CONTINENT || "EU",
});

type SternState = { token: SternToken | null; pending: Promise<SternToken> | null; requests: number };
const g = globalThis as typeof globalThis & { __sternState?: SternState };
const state: SternState = (g.__sternState ??= { token: null, pending: null, requests: 0 });

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Platzhalter wie „BITTE_AENDERN“ gelten als „nicht eingetragen“ → kein Anmeldeversuch bei Stern
 *  (falsche Anmeldungen könnten das Stern-Konto sperren). */
const isPlaceholder = (v: string | undefined) => !v || /bitte/i.test(v);

/** Ob echte Zugangsdaten in den Server-Umgebungsvariablen stehen */
export function sternConfigured(): boolean {
  return !isPlaceholder(process.env.STERN_USERNAME) && !isPlaceholder(process.env.STERN_PASSWORD);
}

/** Wie viele Anfragen dieser Server seit dem Start an Stern geschickt hat (ohne Anmeldung) */
export function sternRequestCount(): number {
  return state.requests;
}

async function freshToken(forceLogin = false): Promise<SternToken> {
  if (state.pending) return state.pending;
  state.pending = (async () => {
    const old = state.token;
    if (!forceLogin && old?.refreshToken) {
      try {
        return await sternRefresh(old.refreshToken);
      } catch {
        // dann eben neu anmelden
      }
    }
    if (!sternConfigured()) throw new SternError("Stern-Zugangsdaten fehlen: STERN_USERNAME und STERN_PASSWORD eintragen", 503);
    return sternLogin(process.env.STERN_USERNAME || "", process.env.STERN_PASSWORD || "");
  })();
  try {
    state.token = await state.pending;
    await saveToken(state.token);
    return state.token;
  } finally {
    state.pending = null;
  }
}

async function validToken(): Promise<SternToken> {
  if (!state.token) state.token = await loadToken();
  const t = state.token;
  if (t && Date.now() < t.expiresAt) return t;
  return freshToken();
}

export class SternError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** GET an Stern, liefert JSON. Bei 401/403 einmal Token erneuern und wiederholen. */
export async function sternGet<T = unknown>(url: string): Promise<T> {
  return sternRequest<T>("GET", url);
}

/** POST an Stern (z. B. Rangliste anlegen), liefert JSON. */
export async function sternPost<T = unknown>(url: string, body: unknown): Promise<T> {
  return sternRequest<T>("POST", url, body);
}

/** DELETE an Stern (z. B. Rangliste löschen). */
export async function sternDelete(url: string): Promise<void> {
  await sternRequest<unknown>("DELETE", url);
}

async function sternRequest<T>(method: "GET" | "POST" | "DELETE", url: string, body?: unknown): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const t = attempt === 0 ? await validToken() : await freshToken(true);
    state.requests += 1;
    const res = await fetch(url, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${t.token}`,
        Cookie: `spb-insider-token=${t.token}`,
        Accept: "application/json, text/plain, */*",
        "Content-Type": "application/json",
        Referer: "https://insider.sternpinball.com/",
        Origin: "https://insider.sternpinball.com",
        Location: LOCATION_HEADER,
        "User-Agent": "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0",
      },
    });
    if ((res.status === 401 || res.status === 403) && attempt === 0) continue;
    if (!res.ok) throw new SternError(`Stern antwortet mit ${res.status}`, res.status);
    const text = await res.text();
    try {
      return (text ? JSON.parse(text) : null) as T;
    } catch {
      return null as T; // z. B. leere Antwort beim Löschen
    }
  }
  throw new SternError("Stern-Anmeldung abgelehnt", 401);
}

const INSIDER = "https://insider.sternpinball.com";

/** Eine Seite von insider.sternpinball.com als Text holen (angemeldet). Bei Weiterleitung/401 einmal neu anmelden. */
export async function sternPage(path: string): Promise<string> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const t = attempt === 0 ? await validToken() : await freshToken(true);
    state.requests += 1;
    const res = await fetch(`${INSIDER}${path}`, {
      cache: "no-store",
      redirect: "manual",
      headers: { Cookie: `spb-insider-token=${t.token}`, "User-Agent": "Mozilla/5.0 stern-home-leaderboard" },
    });
    if (res.status === 200) return res.text();
    if (attempt === 0 && [301, 302, 303, 307, 308, 401, 403].includes(res.status)) continue;
    throw new SternError(`Stern-Seite ${path} antwortet mit ${res.status}`, res.status);
  }
  throw new SternError("Stern-Anmeldung abgelehnt", 401);
}
