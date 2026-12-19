// 📲 Handy: soll unten die Leiste „App-Konto anlegen“ stehen? GET /api/public/me/app-invite?code=XXXX&t=<QR-Token>
// → { ok, invite, name }  invite = Spielerprofil mit keinem App-Login verknüpft (lib/appInviteServer).
// Das Handy fragt beim Öffnen und beim Zurückkehren zur Seite (höchstens 1×/Min.); Zwischenspeicher je Spieler:
// 5 Min. ohne Leiste, 1 Min. mit Leiste (damit sie nach dem Verknüpfen im 👥 Admin bald verschwindet).
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { readPlayerToken } from "@/lib/playerLink";
import { needsAppInvite } from "@/lib/appInviteServer";
import { isExcludedProfile, loadStatsExclusions } from "@/lib/statsExclusions";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const CACHE_MS = 5 * 60_000;
const CACHE_INVITE_MS = 60_000;
const cache = new Map<string, { at: number; body: Record<string, unknown> }>();

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = String(url.searchParams.get("code") ?? "").trim().toUpperCase();
  const playerId = readPlayerToken(url.searchParams.get("t"));
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });
  if (!playerId) return NextResponse.json({ ok: false, error: "Ungültiger QR-Code" }, { status: 403 });

  const key = `${code}|${playerId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.body.invite ? CACHE_INVITE_MS : CACHE_MS)) return NextResponse.json(hit.body, { headers: { "Cache-Control": "no-store" } });
  try {
    const sb = supabaseAdmin();
    const { data: t, error: tErr } = await sb.from("tournaments").select("id").eq("code", code).maybeSingle();
    if (tErr) throw new Error(tErr.message);
    if (!t) return NextResponse.json({ ok: false, error: "Turnier nicht gefunden" }, { status: 404 });
    const { data: p, error: pErr } = await sb
      .from("players")
      .select("name, profile_id")
      .eq("id", playerId)
      .eq("tournament_id", String((t as { id: string }).id))
      .maybeSingle();
    if (pErr) throw new Error(pErr.message);
    const row = p as { name: string | null; profile_id: string | null } | null;
    let invite = false;
    if (row?.profile_id) {
      const ex = await loadStatsExclusions(sb);
      invite = !isExcludedProfile(ex, String(row.profile_id)) && (await needsAppInvite(sb, String(row.profile_id)));
    }
    const body = { ok: true, invite, name: String(row?.name ?? "") };
    if (cache.size > 300) cache.clear();
    cache.set(key, { at: Date.now(), body });
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
