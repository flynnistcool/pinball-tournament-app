// 📊 Zusatz-Tabellen unter dem Turnier (Admin): GET /api/tournaments/extra-tables?code=XXXX&parts=elo,same,tips
//   elo  → 📈 Elo heute (Start → jetzt bzw. Turnierende)
//   same → 👥 Gleiche Runde (beendete Turniere mit genau denselben Spielern, Turnierpunkte summiert)
//   tips → 🔮 Tipp-Rangliste (Orakel-Wertung des Abends; nur abfragen, wenn angefordert)
// Nur lesen. Admin-Login nötig (middleware).
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { loadStatsExclusions } from "@/lib/statsExclusions";
import { loadEloToday, loadSamePlayers, loadTipsBoard } from "@/lib/adminExtraTablesServer";

export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = String(url.searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });
  const parts = new Set(
    String(url.searchParams.get("parts") ?? "elo,same")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );

  try {
    const sb = supabaseAdmin();
    const { data: t } = await sb.from("tournaments").select("id, status, format").eq("code", code).maybeSingle();
    if (!t) return NextResponse.json({ ok: false, error: "Turnier nicht gefunden" }, { status: 404 });
    const tt = t as { id: string; status: string | null; format: string | null };
    const info = { id: String(tt.id), status: tt.status ?? null };
    const ex = await loadStatsExclusions(sb);

    const [elo, same, tips] = await Promise.all([
      parts.has("elo") ? loadEloToday(sb, info, ex) : Promise.resolve(undefined),
      parts.has("same") ? loadSamePlayers(sb, info, ex) : Promise.resolve(undefined),
      parts.has("tips")
        ? loadTipsBoard(sb, { ...info, format: tt.format ?? null }).catch((e: unknown) => ({
            on: true,
            reason: null,
            done: false,
            rows: [],
            error: e instanceof Error ? e.message : String(e),
          }))
        : Promise.resolve(undefined),
    ]);
    return NextResponse.json({ ok: true, elo, same, tips }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
