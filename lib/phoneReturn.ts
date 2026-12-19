// ↩️ Rücksprung zur Handy-Seite des Spielers (/s/<code>/spieler/<token>), z. B. nach dem Registrieren über
// die 📲 App-Konto-Leiste, solange der Admin das neue Konto noch nicht freigeschaltet hat (Nutzer 2026-12-19).
// Gemerkt wird nur auf dem Gerät (localStorage) und nur eine echte Spieler-Seite – nie eine fremde Adresse.

export const PHONE_BACK_KEY = "pb_phone_back_v1";

// Token = "<playerId>.<signatur base64url>" (lib/playerLink.ts)
const PHONE_PATH = /^\/s\/[A-Za-z0-9_-]{1,32}\/spieler\/[A-Za-z0-9_-]{1,64}(\.[A-Za-z0-9_-]{1,64})?$/;

/** true nur für eine Handy-Seite /s/<code>/spieler/<token> (verhindert Weiterleitung auf fremde Seiten) */
export function isPhoneBackPath(p: unknown): p is string {
  return typeof p === "string" && PHONE_PATH.test(p);
}

export function rememberPhoneBack(p: unknown): void {
  if (!isPhoneBackPath(p)) return;
  try {
    localStorage.setItem(PHONE_BACK_KEY, p);
  } catch {}
}

export function readPhoneBack(): string | null {
  try {
    const p = localStorage.getItem(PHONE_BACK_KEY);
    return isPhoneBackPath(p) ? p : null;
  } catch {
    return null;
  }
}

// ⏳ „Schon registriert, wartet auf Freischaltung“ – ebenfalls nur auf diesem Gerät. Gilt für dieselbe Handy-Seite
// oder denselben Spielernamen (nächstes Turnier = neuer Link), bis das Profil verknüpft ist (dann verschwindet die
// 📲 Leiste ohnehin) – höchstens 60 Tage.
export const PHONE_REGISTERED_KEY = "pb_phone_registered_v1";
const REGISTERED_MAX_MS = 60 * 24 * 60 * 60 * 1000;

const normName = (s: unknown) => String(s ?? "").trim().toLowerCase();

export function rememberRegistered(path: string | null, name: string | null): void {
  try {
    localStorage.setItem(
      PHONE_REGISTERED_KEY,
      JSON.stringify({ path: isPhoneBackPath(path) ? path : null, name: normName(name) || null, at: Date.now() })
    );
  } catch {}
}

export function isRegisteredHere(path: string, name: string): boolean {
  try {
    const j = JSON.parse(localStorage.getItem(PHONE_REGISTERED_KEY) ?? "null");
    if (!j || typeof j !== "object" || !(Date.now() - Number(j.at) < REGISTERED_MAX_MS)) return false;
    return (!!j.path && j.path === path) || (!!j.name && j.name === normName(name));
  } catch {
    return false;
  }
}
