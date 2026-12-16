// 💡 LED-Licht für die Brücke im WLAN (Matrix Portal S3 → WLED): welches Preset soll gerade laufen?
// GET /api/public/light?location=Flo
//   → { ok: true, preset: 11 | null, situation: "timerGreen" | "manual" | …, name: "Timer grün", poll: 3, now }
// Öffentlich (ohne Login, wie die Display-Abfrage) – liefert nur eine Preset-Nummer.
// Logik: lib/lightScene.ts (Entscheidung) + lib/lightServer.ts (Lage)

import { NextResponse } from "next/server";
import { supabaseDeviceRead } from "@/lib/supabaseDeviceCache";
import { currentLight, findLocation } from "@/lib/lightServer";
import { lightPresetName } from "@/lib/lightScene";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const NO_STORE = { "Cache-Control": "no-store" } as const;
/** so oft soll die Brücke nachfragen (Sekunden) */
const POLL_SEC = 3;

export async function GET(req: Request) {
  try {
    const location = String(new URL(req.url).searchParams.get("location") ?? "").trim();
    if (!location) return NextResponse.json({ ok: false, error: "location fehlt" }, { status: 400, headers: NO_STORE });
    const sb = supabaseDeviceRead(); // 💡 kurz gemeinsamer Zwischenspeicher (lib/supabaseDeviceCache.ts)
    const loc = await findLocation(sb, location);
    if (!loc) return NextResponse.json({ ok: false, error: "Location nicht gefunden" }, { status: 404, headers: NO_STORE });
    const { settings, decision } = await currentLight(sb, loc);
    return NextResponse.json(
      {
        ok: true,
        preset: decision.preset,
        situation: decision.situation,
        name: decision.preset != null ? lightPresetName(settings, decision.preset) : null,
        poll: POLL_SEC,
        now: Date.now(),
      },
      { headers: NO_STORE }
    );
  } catch (e: unknown) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500, headers: NO_STORE });
  }
}
