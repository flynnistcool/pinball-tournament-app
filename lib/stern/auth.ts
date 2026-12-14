// 🔑 Stern Insider Connected – Anmeldung (nur Server!)
//
// Übernommen aus "stern-api-client" (Projekt brombomb/stern-home-leaderboard, GPL-3.0) und nach
// TypeScript übertragen. Ablauf: Descope-OIDC mit PKCE (S256), wie die Stern-Webseite selbst.
// Eine volle Anmeldung kostet ca. 6 Anfragen bei Stern → Token wird gemerkt und per
// refresh_token verlängert (1 Anfrage).
//
// Zugangsdaten kommen NUR aus den Server-Umgebungsvariablen STERN_USERNAME (E-Mail) und
// STERN_PASSWORD. Nie an den Browser geben, nie loggen.

import crypto from "crypto";

const PROJECT_ID = "P3HEU9eRz5zrjI8c28n88adIDzyI";
const AUTH_HOST = "https://auth.sternpinball.com";
const REDIRECT_URI = "https://insider.sternpinball.com/auth/callback";
const FLOW_ID = "prd-sign-in-or-up";
const DEFAULT_FLOW_VERSION = 4;
const DEFAULT_COMPONENTS_VERSION = "3.27.2";
const DEFAULT_INTERACTION_ID = "AMeyg_7npF";
const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

export type SternToken = {
  token: string;
  refreshToken: string | null;
  /** Zeitpunkt (ms), ab dem das Token als abgelaufen gilt (1 Minute Puffer) */
  expiresAt: number;
};

function setCookies(res: Response): string {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof h.getSetCookie === "function") return h.getSetCookie().join("; ");
  return res.headers.get("set-cookie") || "";
}

async function flowConfig(): Promise<{ flowVersion: number; componentsVersion: string }> {
  let flowVersion = DEFAULT_FLOW_VERSION;
  let componentsVersion = DEFAULT_COMPONENTS_VERSION;
  try {
    const res = await fetch(`${AUTH_HOST}/pages/${PROJECT_ID}/v2-beta/config.json`, {
      headers: { "User-Agent": USER_AGENT },
      cache: "no-store",
    });
    if (res.ok) {
      const cfg = (await res.json()) as {
        flows?: Record<string, { version?: number | null }>;
        componentsVersion?: string;
      };
      const v = cfg.flows?.[FLOW_ID]?.version;
      if (v !== undefined && v !== null) flowVersion = v;
      if (cfg.componentsVersion) componentsVersion = cfg.componentsVersion;
    }
  } catch {
    // Standardwerte verwenden
  }
  return { flowVersion, componentsVersion };
}

async function interactionIdFor(screenId: string | undefined): Promise<string> {
  if (!screenId) return DEFAULT_INTERACTION_ID;
  try {
    const res = await fetch(`${AUTH_HOST}/pages/${PROJECT_ID}/v2-beta/${screenId}.html`, {
      headers: { "User-Agent": USER_AGENT },
      cache: "no-store",
    });
    if (res.ok) {
      const html = await res.text();
      const btn = html.match(/<descope-button\b[^>]*\bauto-submit="true"[^>]*>/i);
      const id = btn?.[0].match(/\bid="([^"]+)"/i)?.[1];
      if (id) return id;
    }
  } catch {
    // Standardwert verwenden
  }
  return DEFAULT_INTERACTION_ID;
}

function tokenFrom(data: { access_token?: string; refresh_token?: string; expires_in?: number }, oldRefresh: string | null): SternToken {
  if (!data.access_token) throw new Error("Stern hat kein Token geliefert");
  const expiresIn = data.expires_in || 3600;
  return {
    token: data.access_token,
    refreshToken: data.refresh_token || oldRefresh,
    expiresAt: Date.now() + (expiresIn - 60) * 1000,
  };
}

/** Volle Anmeldung mit E-Mail + Passwort (ca. 6 Anfragen). */
export async function sternLogin(email: string, password: string): Promise<SternToken> {
  if (!email || !password) throw new Error("Stern-Zugangsdaten fehlen (STERN_USERNAME / STERN_PASSWORD)");

  const { flowVersion, componentsVersion } = await flowConfig();
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const state = crypto.randomBytes(16).toString("hex");

  // 1. Authorize
  const authUrl =
    `${AUTH_HOST}/oauth2/v1/${PROJECT_ID}/authorize?client_id=${PROJECT_ID}` +
    `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&response_type=code&scope=openid&state=${state}` +
    `&code_challenge=${challenge}&code_challenge_method=S256&flow=${FLOW_ID}`;
  const resAuth = await fetch(authUrl, { headers: { "User-Agent": USER_AGENT }, redirect: "manual", cache: "no-store" });
  const loc = resAuth.headers.get("location");
  if (!loc) throw new Error("Stern-Anmeldung: keine Weiterleitung erhalten");
  const stateId = new URL(loc).searchParams.get("state_id");
  if (!stateId) throw new Error("Stern-Anmeldung: state_id fehlt");
  let cookies = setCookies(resAuth);

  const flowHeaders = (extra: Record<string, string> = {}): Record<string, string> => ({
    "Content-Type": "application/json",
    Authorization: `Bearer ${PROJECT_ID}`,
    "x-descope-project-id": PROJECT_ID,
    "x-descope-auth-hosting": "1",
    Referer: loc,
    "User-Agent": USER_AGENT,
    ...(cookies ? { Cookie: cookies } : {}),
    ...extra,
  });

  // 2. Flow starten
  const startRes = await fetch(`${AUTH_HOST}/v1/flow/start`, {
    method: "POST",
    headers: flowHeaders(),
    cache: "no-store",
    body: JSON.stringify({
      flowId: FLOW_ID,
      options: {
        baseUrl: AUTH_HOST,
        oidcIdpStateId: stateId,
        ssoAppId: "descope-default-oidc",
        oidcErrorRedirectUri: REDIRECT_URI,
      },
      flowVersions: { [FLOW_ID]: flowVersion },
      componentsVersion,
      input: { origin: AUTH_HOST },
    }),
  });
  if (!startRes.ok) throw new Error(`Stern-Anmeldung: Start fehlgeschlagen (${startRes.status})`);
  const startData = (await startRes.json()) as { executionId?: string; stepId?: string; screen?: { id?: string } };
  const interactionId = await interactionIdFor(startData.screen?.id);
  const nonce = startRes.headers.get("x-descope-flow-nonce");
  cookies = setCookies(startRes) || cookies;

  // 3. Zugangsdaten senden
  const nextRes = await fetch(`${AUTH_HOST}/v1/flow/next`, {
    method: "POST",
    headers: flowHeaders(nonce ? { "x-descope-flow-nonce": nonce } : {}),
    cache: "no-store",
    body: JSON.stringify({
      executionId: startData.executionId,
      stepId: startData.stepId || "1",
      interactionId,
      version: flowVersion,
      componentsVersion,
      input: { email, password, origin: AUTH_HOST },
    }),
  });
  const nextData = (await nextRes.json()) as {
    error?: { message?: string; description?: string };
    screen?: { state?: { errorText?: string } };
    redirect?: { url?: string };
  };
  if (nextData.error || !nextRes.ok) {
    const msg = nextData.screen?.state?.errorText || nextData.error?.message || nextData.error?.description || "Anmeldung fehlgeschlagen";
    if (!email.includes("@")) throw new Error(`Stern braucht die E-Mail-Adresse als Benutzername (${msg})`);
    throw new Error(`Stern-Anmeldung: ${msg}`);
  }
  const redirectUrl = nextData.redirect?.url;
  const code = redirectUrl ? new URL(redirectUrl).searchParams.get("code") : null;
  if (!code) throw new Error("Stern-Anmeldung: kein Code erhalten");

  // 4. Code gegen Token tauschen
  const tokenRes = await fetch(`${AUTH_HOST}/oauth2/v1/${PROJECT_ID}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": USER_AGENT },
    cache: "no-store",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: PROJECT_ID,
      redirect_uri: REDIRECT_URI,
      code,
      code_verifier: verifier,
    }),
  });
  if (!tokenRes.ok) throw new Error(`Stern-Anmeldung: Token-Tausch fehlgeschlagen (${tokenRes.status})`);
  return tokenFrom(await tokenRes.json(), null);
}

/** Token verlängern (1 Anfrage). Wirft bei Fehler – dann neu anmelden. */
export async function sternRefresh(refreshToken: string): Promise<SternToken> {
  const res = await fetch(`${AUTH_HOST}/oauth2/v1/${PROJECT_ID}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": USER_AGENT },
    cache: "no-store",
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: PROJECT_ID, refresh_token: refreshToken }),
  });
  if (!res.ok) throw new Error(`Stern-Token-Verlängerung fehlgeschlagen (${res.status})`);
  return tokenFrom(await res.json(), refreshToken);
}
