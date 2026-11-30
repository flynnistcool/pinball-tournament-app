// 🌍 IFPA-Nummer am Profil setzen/entfernen (nur Admin – die Middleware lässt POST für Zuschauer nicht durch)
// POST { id, ifpaId: number | null } -> { ok, ifpaId, data, fetchedAt }
// Holt die Werte sofort frisch von der IFPA (auch zum manuellen Aktualisieren: gleiche Nummer nochmal schicken).

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { checkOwnerOrAdmin } from "@/lib/ownerAuth";
import { countryRankFinder, fetchIfpaPlayer, ifpaConfigured, withChange, withCountryRank } from "@/lib/ifpa";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const id = String(body?.id ?? "").trim();
  if (!id) return NextResponse.json({ ok: false, error: "id fehlt" }, { status: 400 });
  const rawIfpa = body?.ifpaId;
  const ifpaId = rawIfpa === null || rawIfpa === "" || rawIfpa === undefined ? null : Math.round(Number(rawIfpa));
  if (ifpaId !== null && (!Number.isFinite(ifpaId) || ifpaId <= 0)) {
    return NextResponse.json({ ok: false, error: "Ungültige IFPA-Nummer" }, { status: 400 });
  }

  const sb = supabaseAdmin();
  const own = await checkOwnerOrAdmin(sb, id);
  if (!own.ok) return NextResponse.json({ ok: false, error: own.error }, { status: own.status });
  if (!own.isAdmin) return NextResponse.json({ ok: false, error: "Nur Admin" }, { status: 403 });

  if (ifpaId === null) {
    const { error } = await sb.from("profiles").update({ ifpa_id: null, ifpa_data: null, ifpa_fetched_at: null }).eq("id", id);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, ifpaId: null, data: null, fetchedAt: null });
  }

  if (!ifpaConfigured()) return NextResponse.json({ ok: false, error: "IFPA_API_KEY fehlt" }, { status: 503 });
  let data;
  try {
    data = await fetchIfpaPlayer(ifpaId);
    if (data) {
      data = await withCountryRank(data, countryRankFinder());
      // 📰 gleiche Nummer = Aktualisieren → Änderung erkennen; neue Nummer → ohne Vergleich
      const { data: oldRow } = await sb.from("profiles").select("ifpa_id, ifpa_data").eq("id", id).maybeSingle();
      const old = oldRow as { ifpa_id?: number | null; ifpa_data?: unknown } | null;
      data = withChange(old?.ifpa_id === ifpaId ? old?.ifpa_data : null, data);
    }
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "IFPA nicht erreichbar" }, { status: 502 });
  }
  if (!data) return NextResponse.json({ ok: false, error: `IFPA-Nummer ${ifpaId} nicht gefunden` }, { status: 404 });
  const fetchedAt = new Date().toISOString();
  const { error } = await sb.from("profiles").update({ ifpa_id: ifpaId, ifpa_data: data, ifpa_fetched_at: fetchedAt }).eq("id", id);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, ifpaId, data, fetchedAt });
}
