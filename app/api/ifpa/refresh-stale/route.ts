// 🔄 Beim Programmstart: Profile mit veralteten IFPA-Werten (älter als 24 h) auffrischen.
// GET (jeder angemeldete Login; ändert nur zwischengespeicherte IFPA-Werte) -> { ok, updated }
// Server-seitig höchstens alle 30 min (lib/ifpaMore.ts).

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { ifpaConfigured } from "@/lib/ifpa";
import { refreshStaleProfiles } from "@/lib/ifpaMore";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";
export const maxDuration = 60;

export async function GET() {
  if (!ifpaConfigured()) return NextResponse.json({ ok: true, updated: 0, skipped: "kein Schlüssel" });
  try {
    return NextResponse.json({ ok: true, ...(await refreshStaleProfiles(supabaseAdmin())) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "IFPA nicht erreichbar" }, { status: 502 });
  }
}
