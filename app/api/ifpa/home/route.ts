// 🏠 Heimatort für die Entfernung im IFPA-Kalender (nur Admin) – Tabelle app_settings, key "ifpa_home".
// GET  -> { ok, home: { label, lat, lng } | null }   (nur Admin: lib/authRoles.ts ADMIN_ONLY_GET)
// POST { label, lat, lng } | { clear: true } -> { ok, home }   (nur Admin – middleware.ts)
// Es wird KEINE Adresse an fremde Dienste geschickt: Koordinaten trägt der Admin selbst ein.

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const KEY = "ifpa_home";

type Home = { label: string; lat: number; lng: number };

function clean(v: unknown): Home | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const rawLat = String(o.lat ?? "").trim().replace(",", ".");
  const rawLng = String(o.lng ?? "").trim().replace(",", ".");
  if (!rawLat || !rawLng) return null; // leer ≠ 0 (sonst landet "Zuhause" bei 0/0 im Atlantik)
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { label: String(o.label ?? "").trim().slice(0, 60) || "Zuhause", lat, lng };
}

export async function GET() {
  const sb = supabaseAdmin();
  const { data } = await sb.from("app_settings").select("value").eq("key", KEY).maybeSingle();
  return NextResponse.json({ ok: true, home: clean((data as { value?: unknown } | null)?.value) });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const sb = supabaseAdmin();
  if (body?.clear === true) {
    const { error } = await sb.from("app_settings").delete().eq("key", KEY);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, home: null });
  }
  const home = clean(body);
  if (!home)
    return NextResponse.json({ ok: false, error: "Bitte Koordinaten als zwei Zahlen eintragen, z. B. 50.0175, 10.9367" }, { status: 400 });
  const { error } = await sb
    .from("app_settings")
    .upsert({ key: KEY, value: home, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, home });
}
