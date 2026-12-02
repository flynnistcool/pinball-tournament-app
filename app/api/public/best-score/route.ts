// 🏆 Best-Score fürs Handy (öffentlich, Schreiben nur mit gültigem QR-Token)
// GET  ?code=…                       → aktueller Stand (wie /api/best-score/state)
// POST { code, t, action, matchId, score? }
//   Das Handy handelt NUR für den eigenen Spieler (aus dem QR-Token):
//   queue / unqueue / start → für sich selbst · score / abort → nur das eigene laufende Spiel.
//   Sperren, Korrigieren, Löschen gibt es nur am iPad (Admin).
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { readPlayerToken } from "@/lib/playerLink";
import { applyBestScoreAction, loadBestScore, type BsAction } from "@/lib/bestScoreServer";
import { playingAt } from "@/lib/bestScore";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function GET(req: Request) {
  const code = (new URL(req.url).searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) return fail("code fehlt", 400);
  const r = await loadBestScore(supabaseAdmin(), code);
  if (!r.ok) return fail(r.error, r.status);
  const { tournamentId: _t, ...state } = r.data;
  return NextResponse.json({ ok: true, state, now: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const code = String(body.code ?? "").trim().toUpperCase();
  const me = readPlayerToken(String(body.t ?? ""));
  const matchId = String(body.matchId ?? "").trim();
  if (!code) return fail("code fehlt", 400);
  if (!me) return fail("Ungültiger QR-Code", 403);
  if (!matchId) return fail("matchId fehlt", 400);

  const sb = supabaseAdmin();
  const st = await loadBestScore(sb, code);
  if (!st.ok) return fail(st.error, st.status);
  if (!st.data.playerIds.includes(me)) return fail("Spieler gehört nicht (aktiv) zu diesem Turnier", 403);

  let a: BsAction;
  switch (body.action) {
    case "queue":
    case "unqueue":
    case "start":
      a = { action: body.action, matchId, playerId: me };
      break;
    case "score":
    case "abort": {
      const g = playingAt(st.data.games, matchId);
      if (!g) return fail("An diesem Flipper läuft gerade kein Spiel", 400);
      if (String(g.player_id) !== me) return fail("Das ist nicht dein Spiel", 403);
      if (body.action === "abort") a = { action: "abort", matchId };
      else {
        const s = Number(String(body.score ?? "").replace(/\D/g, ""));
        if (!String(body.score ?? "").replace(/\D/g, "") || !Number.isFinite(s)) return fail("Ungültiger Score", 400);
        a = { action: "score", matchId, score: s };
      }
      break;
    }
    default:
      return fail("Unbekannte Aktion", 400);
  }

  const r = await applyBestScoreAction(sb, st.data, a);
  if (!r.ok) {
    const msg = /duplicate key|unique/i.test(r.error) ? "Gerade belegt – jemand anderes war schneller." : r.error;
    return fail(msg, msg !== r.error ? 409 : r.status);
  }
  return NextResponse.json({ ok: true, message: r.data.message });
}
