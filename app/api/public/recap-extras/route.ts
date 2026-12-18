// 🎬 Rückblick-Zusätze (öffentlich): GET /api/public/recap-extras?code=XXXX
//   tips → 🔮 Orakel des Abends = Platz 1 der Tipp-Rangliste (bei Gleichstand alle; nur wenn Tippspiel an + Punkte > 0)
//   xp   → ⭐ Meiste XP = Platz 1 bei „XP heute“ (bei Gleichstand alle; nicht bei Abenteuer/Arcade)
// Nur lesen. Je Server-Instanz zwischengespeichert (beendet 10 Min., laufend 1 Min.), da der Rückblick öffentlich ist.
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { loadTipsBoard } from "@/lib/adminExtraTablesServer";
import { computeTournamentXp } from "@/lib/xpTournamentServer";
import { XP_KIND_INFO, type XpKind } from "@/lib/xpRules";

export const revalidate = 0;
export const fetchCache = "force-no-store";
export const maxDuration = 60;

type Body = {
  tips: { playerId: string; name: string; points: number; hits: number; tips: number }[] | null;
  xp: { playerId: string; name: string; total: number; top: { icon: string; label: string; xp: number }[] }[] | null;
};
const cache = new Map<string, { at: number; ttl: number; body: Body }>();

export async function GET(req: Request) {
  const code = String(new URL(req.url).searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });
  const hit = cache.get(code);
  if (hit && Date.now() - hit.at < hit.ttl) return NextResponse.json({ ok: true, ...hit.body }, { headers: { "Cache-Control": "no-store" } });

  try {
    const sb = supabaseAdmin();
    const { data: t } = await sb.from("tournaments").select("id, status, format").eq("code", code).maybeSingle();
    if (!t) return NextResponse.json({ ok: false, error: "Turnier nicht gefunden" }, { status: 404 });
    const tt = t as { id: string; status: string | null; format: string | null };

    const [board, xp] = await Promise.all([
      loadTipsBoard(sb, { id: String(tt.id), status: tt.status ?? null, format: tt.format ?? null }).catch(() => null),
      computeTournamentXp(sb, { id: String(tt.id) }).catch(() => null),
    ]);

    let tips: Body["tips"] = null;
    if (board?.on && board.rows.length) {
      const best = board.rows.reduce((mx, r) => Math.max(mx, r.points), 0);
      if (best > 0)
        tips = board.rows
          .filter((r) => r.points === best)
          .map((r) => ({ playerId: String(r.playerId), name: r.name, points: Math.round(r.points), hits: r.hits, tips: r.tips }));
    }

    let xpTop: Body["xp"] = null;
    if (xp && !xp.solo && xp.rows.length) {
      const best = xp.rows.reduce((mx, r) => Math.max(mx, r.total), 0);
      if (best > 0)
        xpTop = xp.rows
          .filter((r) => r.total === best)
          .map((r) => ({
            playerId: r.playerId,
            name: r.name,
            total: r.total,
            top: (Object.keys(r.byKind) as XpKind[])
              .map((k) => ({ icon: XP_KIND_INFO[k].icon, label: XP_KIND_INFO[k].label, xp: r.byKind[k] ?? 0 }))
              .sort((a, b) => b.xp - a.xp)
              .slice(0, 3),
          }));
    }

    const body: Body = { tips, xp: xpTop };
    cache.set(code, { at: Date.now(), ttl: tt.status === "finished" ? 10 * 60_000 : 60_000, body });
    return NextResponse.json({ ok: true, ...body }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
