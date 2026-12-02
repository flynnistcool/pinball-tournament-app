// 🏆 Best-Score: Aktion am Flipper (Admin/iPad)
// POST { code, action, matchId?, playerId?, score?, locked?, gameId? }
//   queue / unqueue / start / score / abort / lock / fixGame / deleteGame  (Regeln: lib/bestScore.ts)
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { applyBestScoreAction, loadBestScore, type BsAction } from "@/lib/bestScoreServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

function parseAction(b: Record<string, unknown>): BsAction | null {
  const matchId = String(b.matchId ?? "").trim();
  const playerId = String(b.playerId ?? "").trim();
  const gameId = String(b.gameId ?? "").trim();
  const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(String(v).replace(/[^\d-]/g, "")));
  switch (b.action) {
    case "queue":
    case "unqueue":
    case "start":
      return matchId && playerId ? { action: b.action, matchId, playerId } : null;
    case "score": {
      const s = num(b.score);
      return matchId && s != null && Number.isFinite(s) ? { action: "score", matchId, score: s } : null;
    }
    case "abort":
      return matchId ? { action: "abort", matchId } : null;
    case "lock":
      return matchId ? { action: "lock", matchId, locked: b.locked === true } : null;
    case "fixGame":
      return gameId ? { action: "fixGame", gameId, score: num(b.score) } : null;
    case "extend": {
      const m = Number(b.minutes);
      return Number.isFinite(m) ? { action: "extend", minutes: m } : null;
    }
    case "setEnd": {
      if (b.endAt === null || b.endAt === "") return { action: "setEnd", endAt: null };
      const d = new Date(String(b.endAt ?? ""));
      return Number.isFinite(d.getTime()) ? { action: "setEnd", endAt: d.toISOString() } : null;
    }
    case "deleteGame":
      return gameId ? { action: "deleteGame", gameId } : null;
    default:
      return null;
  }
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const code = String(body.code ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ ok: false, error: "code fehlt" }, { status: 400 });
  const a = parseAction(body);
  if (!a) return NextResponse.json({ ok: false, error: "Unbekannte oder unvollständige Aktion" }, { status: 400 });
  const sb = supabaseAdmin();
  const st = await loadBestScore(sb, code);
  if (!st.ok) return NextResponse.json({ ok: false, error: st.error }, { status: st.status });
  const r = await applyBestScoreAction(sb, st.data, a);
  if (!r.ok) {
    // Datenbank-Sperre (zwei Geräte gleichzeitig) verständlich melden
    const msg = /duplicate key|unique/i.test(r.error) ? "Gerade belegt – jemand anderes war schneller. Bitte neu laden." : r.error;
    return NextResponse.json({ ok: false, error: msg }, { status: r.status === 500 && msg !== r.error ? 409 : r.status });
  }
  return NextResponse.json({ ok: true, message: r.data.message });
}
