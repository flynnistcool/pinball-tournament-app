// 🔄 Alle Profile mit IFPA-Nummer auf einmal aktualisieren (nur Admin – POST lässt die Middleware für Zuschauer nicht durch)
// POST {} -> { ok, updated, missing: number[] }
// Je 50 Spieler ein Abruf (/player?players=…), Landes-Rang je Land nur einmal geladen.

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { currentLogin } from "@/lib/ownerAuth";
import { countryRankFinder, fetchIfpaPlayersBatch, ifpaConfigured, withChange, withCountryRank } from "@/lib/ifpa";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

export async function POST() {
  const sb = supabaseAdmin();
  const me = await currentLogin(sb);
  if (!me) return NextResponse.json({ ok: false, error: "Bitte anmelden" }, { status: 401 });
  if (!me.isAdmin) return NextResponse.json({ ok: false, error: "Nur Admin" }, { status: 403 });
  if (!ifpaConfigured()) return NextResponse.json({ ok: false, error: "IFPA_API_KEY fehlt" }, { status: 503 });

  const { data, error } = await sb.from("profiles").select("id, ifpa_id, ifpa_data").not("ifpa_id", "is", null);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  const rows = ((data ?? []) as { id: string; ifpa_id: number | null; ifpa_data: unknown }[]).filter((r) => r.ifpa_id);
  if (!rows.length) return NextResponse.json({ ok: true, updated: 0, missing: [] });

  let fresh;
  try {
    fresh = await fetchIfpaPlayersBatch(rows.map((r) => Number(r.ifpa_id)));
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "IFPA nicht erreichbar" }, { status: 502 });
  }
  const byId = new Map(fresh.map((s) => [s.id, s]));
  const find = countryRankFinder();
  const now = new Date().toISOString();
  let updated = 0;
  let changed = 0; // 📰 Rang-Änderungen bei diesem Abruf
  const missing: number[] = [];
  for (const r of rows) {
    const s = byId.get(Number(r.ifpa_id));
    if (!s) {
      missing.push(Number(r.ifpa_id));
      continue;
    }
    const full = withChange(r.ifpa_data, await withCountryRank(s, find));
    if (full.change && full.change.announced === false && full.change.at.slice(0, 16) === now.slice(0, 16)) changed++;
    const { error: uErr } = await sb.from("profiles").update({ ifpa_data: full, ifpa_fetched_at: now }).eq("id", r.id);
    if (!uErr) updated++;
  }
  return NextResponse.json({ ok: true, updated, missing, changed });
}
