// 🌍 IFPA-Werte eines Spielerprofils: GET ?id=<profileId> -> { ok, configured, ifpaId, data, fetchedAt, error? }
// Holt höchstens einmal am Tag neu von der IFPA (sonst gespeicherte Werte aus profiles.ifpa_data).

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { countryRankFinder, fetchIfpaPlayer, ifpaConfigured, IFPA_CACHE_MS, withChange, withCountryRank, type IfpaSummary } from "@/lib/ifpa";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

type Row = { ifpa_id: number | null; ifpa_data: IfpaSummary | null; ifpa_fetched_at: string | null };

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id")?.trim() ?? "";
  if (!id) return NextResponse.json({ ok: false, error: "id fehlt" }, { status: 400 });

  const sb = supabaseAdmin();
  const { data, error } = await sb.from("profiles").select("ifpa_id, ifpa_data, ifpa_fetched_at").eq("id", id).maybeSingle();
  if (error) {
    const missing = /ifpa_/.test(error.message);
    return NextResponse.json(
      { ok: false, error: missing ? "SQL supabase_profiles_ifpa.sql noch nicht ausgeführt" : error.message },
      { status: 500 }
    );
  }
  if (!data) return NextResponse.json({ ok: false, error: "Profil nicht gefunden" }, { status: 404 });
  const row = data as Row;
  const configured = ifpaConfigured();
  let ifpaData = row.ifpa_data;
  let fetchedAt = row.ifpa_fetched_at;
  let warn: string | null = null;

  const stale = !fetchedAt || Date.now() - new Date(fetchedAt).getTime() > IFPA_CACHE_MS;
  if (row.ifpa_id && configured && stale) {
    try {
      const got = await fetchIfpaPlayer(row.ifpa_id);
      const fresh = got ? withChange(row.ifpa_data, await withCountryRank(got, countryRankFinder())) : null;
      if (fresh) {
        ifpaData = fresh;
        fetchedAt = new Date().toISOString();
        await sb.from("profiles").update({ ifpa_data: fresh, ifpa_fetched_at: fetchedAt }).eq("id", id);
      }
    } catch (e) {
      warn = e instanceof Error ? e.message : "IFPA nicht erreichbar";
    }
  }
  return NextResponse.json({ ok: true, configured, ifpaId: row.ifpa_id, data: ifpaData, fetchedAt, warn });
}
