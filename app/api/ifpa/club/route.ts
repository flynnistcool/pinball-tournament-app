// 🏆 Vereins-Weltrangliste: alle Profile mit IFPA-Nummer + zwischengespeicherte Werte (keine IFPA-Abfrage)
// GET -> { ok, players: [{ id, name, icon, color, avatar_url, ifpa_id, ifpa_data, ifpa_fetched_at }] }

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET() {
  const sb = supabaseAdmin();
  const { data, error } = await sb
    .from("profiles")
    .select("id, name, icon, color, avatar_url, is_bot, ifpa_id, ifpa_data, ifpa_fetched_at")
    .not("ifpa_id", "is", null)
    .order("name");
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  const players = ((data ?? []) as { is_bot?: boolean | null }[]).filter((p) => p.is_bot !== true);
  return NextResponse.json({ ok: true, players });
}
