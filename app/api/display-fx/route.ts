// 🌊 Effekte über alle Displays einer Location (nur Admin – POST lässt die Middleware für Zuschauer nicht durch)
// GET  ?location=Name                     -> { ok, order: string[], fx }
// POST { location, order: string[] }       -> Reihenfolge der Flipper im Raum speichern
// POST { location, start: "ola"|"olaBack"|"flash" } -> Effekt in ~15 s starten

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { FX_KEY, ORDER_KEY, newFx, type DisplayFxKind, type DisplayFxState } from "@/lib/displayFx";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

async function getSetting<T>(sb: ReturnType<typeof supabaseAdmin>, key: string): Promise<T | null> {
  const { data } = await sb.from("app_settings").select("value").eq("key", key).maybeSingle();
  return ((data as { value?: unknown } | null)?.value as T) ?? null;
}

export async function GET(req: Request) {
  const location = (new URL(req.url).searchParams.get("location") ?? "").trim();
  if (!location) return NextResponse.json({ ok: false, error: "location fehlt" }, { status: 400 });
  const sb = supabaseAdmin();
  const order = (await getSetting<string[]>(sb, ORDER_KEY(location))) ?? [];
  const fx = await getSetting<DisplayFxState>(sb, FX_KEY(location));
  return NextResponse.json({ ok: true, order: Array.isArray(order) ? order : [], fx });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const location = String(body?.location ?? "").trim();
  if (!location) return NextResponse.json({ ok: false, error: "location fehlt" }, { status: 400 });
  const sb = supabaseAdmin();
  const now = new Date().toISOString();

  if (Array.isArray(body?.order)) {
    const order = (body.order as unknown[]).map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, 40);
    const { error } = await sb.from("app_settings").upsert({ key: ORDER_KEY(location), value: order, updated_at: now }, { onConflict: "key" });
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, order });
  }

  const kind = String(body?.start ?? "") as DisplayFxKind;
  if (!["ola", "olaBack", "flash"].includes(kind)) return NextResponse.json({ ok: false, error: "Unbekannter Effekt" }, { status: 400 });
  const fx = newFx(kind, Date.now());
  const { error } = await sb.from("app_settings").upsert({ key: FX_KEY(location), value: fx, updated_at: now }, { onConflict: "key" });
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, fx, startsInSec: Math.round((fx.startAt - Date.now()) / 1000) });
}
