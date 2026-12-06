// 🏆 Vereins-Weltrangliste: alle Profile mit IFPA-Nummer + zwischengespeicherte Werte (keine IFPA-Abfrage)
// GET -> { ok, players: [{ id, name, icon, color, avatar_url, ifpa_id, ifpa_data, ifpa_fetched_at }] }

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { avatarOrIfpa } from "@/lib/ifpaShared";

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
  // 📸 kein eigenes Bild → IFPA-Foto (wie im Reiter Spieler und auf der öffentlichen IFPA-Seite)
  const players = ((data ?? []) as { is_bot?: boolean | null; avatar_url?: string | null; ifpa_data?: unknown }[])
    .filter((p) => p.is_bot !== true)
    .map((p) => ({ ...p, avatar_url: avatarOrIfpa(p.avatar_url, p.ifpa_data) }));
  return NextResponse.json({ ok: true, players });
}
