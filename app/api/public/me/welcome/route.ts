// 📱 Begrüßungskarte fürs Handy: GET /api/public/me/welcome?code=XXXX&t=<QR-Token> → { ok, card | null }
// card = null → keine Karte (Turnier beendet, Abenteuer/Arcade, Bot, kein Profil). Rechnung: lib/welcomeCardServer.ts.
// Das Handy fragt höchstens einmal je Turnier (danach „gesehen“ im Gerät) – kleiner Zwischenspeicher gegen Doppel-Abrufe.
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { readPlayerToken } from "@/lib/playerLink";
import { loadWelcomeCard } from "@/lib/welcomeCardServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";
export const maxDuration = 30;

const CACHE_MS = 5 * 60_000;
const cache = new Map<string, { at: number; body: Record<string, unknown> }>();

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = String(url.searchParams.get("code") ?? "").trim().toUpperCase();
  const playerId = readPlayerToken(url.searchParams.get("t"));
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });
  if (!playerId) return NextResponse.json({ ok: false, error: "Ungültiger QR-Code" }, { status: 403 });

  const key = `${code}|${playerId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return NextResponse.json(hit.body, { headers: { "Cache-Control": "no-store" } });
  try {
    const card = await loadWelcomeCard(supabaseAdmin(), code, playerId);
    const body = { ok: true, card };
    if (cache.size > 300) cache.clear();
    cache.set(key, { at: Date.now(), body });
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
