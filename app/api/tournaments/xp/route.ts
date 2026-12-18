// ⭐ XP heute (Admin): GET /api/tournaments/xp?code=XXXX → XP je Spieler in DIESEM Turnier (auch laufend, nur lesen)
//   + before (XP je Profil OHNE dieses Turnier → Rang vorher/nachher) + booked (schon gebuchte XP dieses Turniers)
//   + theme (🎭 Rang-Thema des Abends).
// POST { code, action: "book" }            → XP dieses (beendeten) Turniers neu buchen
// POST { code, action: "theme", theme }    → 🎭 Rang-Thema für diesen Abend setzen ("" / "standard" = normal)
// Rechnung: lib/xpTournamentServer.ts + lib/xpBookingServer.ts. Admin-Login nötig (middleware).
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { computeTournamentXp } from "@/lib/xpTournamentServer";
import { XP_SQL_HINT, bookTournamentXp, loadBookedTotals, loadXpTotals } from "@/lib/xpBookingServer";
import { XP_RANK_THEMES } from "@/lib/xpRanks";

export const revalidate = 0;
export const fetchCache = "force-no-store";
export const maxDuration = 60;

type Sb = ReturnType<typeof supabaseAdmin>;

async function loadT(sb: Sb, code: string) {
  const r = await sb.from("tournaments").select("id, status, xp_rank_theme").eq("code", code).maybeSingle();
  if (!r.error) return { t: r.data as { id: string; status: string | null; xp_rank_theme: string | null } | null, themeMissing: false };
  const r2 = await sb.from("tournaments").select("id, status").eq("code", code).maybeSingle();
  if (r2.error) throw new Error(r2.error.message);
  return { t: r2.data ? { ...(r2.data as { id: string; status: string | null }), xp_rank_theme: null } : null, themeMissing: true };
}

export async function GET(req: Request) {
  const code = String(new URL(req.url).searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });
  try {
    const sb = supabaseAdmin();
    const { t, themeMissing } = await loadT(sb, code);
    if (!t) return NextResponse.json({ ok: false, error: "Turnier nicht gefunden" }, { status: 404 });
    const res = await computeTournamentXp(sb, { id: String(t.id) });
    if (!res) return NextResponse.json({ ok: false, error: "Turnier nicht gefunden" }, { status: 404 });

    // Rang vorher/nachher: alle XP OHNE dieses Turnier (+ was davon schon gebucht ist)
    const profs = res.rows.map((r) => r.profileId);
    let before: Record<string, number> = {};
    let booked: Record<string, number> = {};
    let missingTable = false;
    if (!res.solo && profs.length) {
      const [tot, mine] = await Promise.all([
        loadXpTotals(sb, profs, { excludeTournamentId: String(t.id) }),
        loadBookedTotals(sb, profs),
      ]);
      missingTable = tot.missingTable || mine.missingTable;
      before = Object.fromEntries(Array.from(tot.totals.entries()));
      booked = Object.fromEntries(profs.map((id) => [id, mine.perTournament.get(id)?.get(String(t.id)) ?? 0]));
    }
    return NextResponse.json(
      {
        ok: true,
        ...res,
        before,
        booked,
        missingTable,
        theme: t.xp_rank_theme ?? null,
        themeMissing,
        ...(missingTable ? { hint: XP_SQL_HINT } : {}),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { code?: unknown; action?: unknown; theme?: unknown };
  const code = String(body.code ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });
  try {
    const sb = supabaseAdmin();
    const { t, themeMissing } = await loadT(sb, code);
    if (!t) return NextResponse.json({ ok: false, error: "Turnier nicht gefunden" }, { status: 404 });

    if (body.action === "book") {
      if (t.status !== "finished") return NextResponse.json({ ok: false, error: "Erst nach dem Turnierende buchen" }, { status: 400 });
      const r = await bookTournamentXp(sb, String(t.id));
      if (!r.ok) return NextResponse.json({ ok: false, error: r.missingTable ? XP_SQL_HINT : r.error }, { status: r.missingTable ? 409 : 500 });
      return NextResponse.json({ ok: true, rows: r.rows, total: r.total });
    }

    if (body.action === "theme") {
      if (themeMissing) return NextResponse.json({ ok: false, error: XP_SQL_HINT }, { status: 409 });
      const id = String(body.theme ?? "").trim();
      if (id && !XP_RANK_THEMES.some((x) => x.id === id)) return NextResponse.json({ ok: false, error: "Unbekanntes Thema" }, { status: 400 });
      const { error } = await sb
        .from("tournaments")
        .update({ xp_rank_theme: id && id !== "standard" ? id : null })
        .eq("id", t.id);
      if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true, theme: id && id !== "standard" ? id : null });
    }

    return NextResponse.json({ ok: false, error: "Unbekannte Aktion" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
