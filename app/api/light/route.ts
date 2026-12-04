// 💡 LED-Licht – Admin (Login nötig; POST lässt die Middleware für Zuschauer nicht durch)
// GET  ?location=Flo → { ok, settings, decision, name }
// POST { location, manual: { preset, sec | null } }   → Preset von Hand (sec = für so lange, null = fest)
// POST { location, auto: true }                        → zurück zur Automatik
// POST { location, map, names }                        → Zuordnung Situation → Preset + eigene Namen speichern
// POST { location, leadSec }                            → Vorlauf (s) für Timer-Wechsel/La-Ola speichern
// Logik: lib/lightScene.ts, Lage: lib/lightServer.ts

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { machineKey } from "@/lib/machineStats";
import { currentLight, findLocation, loadLightSettings, setSetting } from "@/lib/lightServer";
import { LIGHT_KEY, LIGHT_MAX_PRESET, lightPresetName, normalizeLeadSec, normalizeLightSettings } from "@/lib/lightScene";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const NO_STORE = { "Cache-Control": "no-store" } as const;

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });
}

export async function GET(req: Request) {
  try {
    const location = String(new URL(req.url).searchParams.get("location") ?? "").trim();
    const sb = supabaseAdmin();
    const loc = await findLocation(sb, location);
    if (!loc) return fail("Location nicht gefunden", 404);
    const { settings, decision } = await currentLight(sb, loc);
    return NextResponse.json(
      { ok: true, settings, decision, name: decision.preset != null ? lightPresetName(settings, decision.preset) : null, now: Date.now() },
      { headers: NO_STORE }
    );
  } catch (e: unknown) {
    return fail(e instanceof Error ? e.message : String(e), 500);
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const sb = supabaseAdmin();
    const loc = await findLocation(sb, String(body.location ?? ""));
    if (!loc) return fail("Location nicht gefunden", 404);
    const settings = await loadLightSettings(sb, loc.name);

    if (body.manual && typeof body.manual === "object") {
      const m = body.manual as { preset?: unknown; sec?: unknown };
      const preset = Math.floor(Number(m.preset));
      if (!Number.isFinite(preset) || preset < 1 || preset > LIGHT_MAX_PRESET) return fail("Ungültiges Preset", 400);
      const sec = m.sec == null ? null : Math.floor(Number(m.sec));
      if (sec != null && (!Number.isFinite(sec) || sec < 1 || sec > 24 * 3600)) return fail("Ungültige Dauer", 400);
      settings.manual = { preset, until: sec == null ? null : Date.now() + sec * 1000 };
    } else if (body.auto === true) {
      settings.manual = null;
    } else if (body.map && typeof body.map === "object") {
      const next = normalizeLightSettings({ map: body.map, names: body.names ?? settings.names, manual: settings.manual });
      settings.map = next.map;
      settings.names = next.names;
    } else if (body.leadSec !== undefined && body.leadSec !== null && body.leadSec !== "") {
      settings.leadSec = normalizeLeadSec(body.leadSec);
    } else {
      return fail("Nichts zu tun", 400);
    }

    const err = await setSetting(sb, LIGHT_KEY(machineKey(loc.name)), settings);
    if (err) return fail(err, 500);
    const { decision } = await currentLight(sb, loc);
    return NextResponse.json(
      { ok: true, settings, decision, name: decision.preset != null ? lightPresetName(settings, decision.preset) : null },
      { headers: NO_STORE }
    );
  } catch (e: unknown) {
    return fail(e instanceof Error ? e.message : String(e), 500);
  }
}
