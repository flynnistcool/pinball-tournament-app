// 🔢 Üblicher Score je Flipper eines Turniers (für die Tippfehler-Prüfung in Admin + Handy)
// GET ?code=XXXX → { ok, typical: { machineId: median }, details: [...] } – wird einmal je Turnier-Ansicht geladen.
// GET ?code=XXXX&view=1 → lesbare Übersicht (Flipper · üblicher Score · Anzahl · Rückfrage-Grenzen) zum Nachschauen.

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { typicalScoresForTournament } from "@/lib/typicalScoresServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  const code = String(new URL(req.url).searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });
  const sb = supabaseAdmin();
  const { data: t } = await sb.from("tournaments").select("id").eq("code", code).maybeSingle();
  if (!t) return NextResponse.json({ ok: false, error: "Turnier nicht gefunden" }, { status: 404 });
  try {
    const { typical, details } = await typicalScoresForTournament(sb, String(t.id));
    if (new URL(req.url).searchParams.get("view")) {
      const f = (n: number | null) => (n == null ? "–" : n.toLocaleString("de-DE"));
      const lines = details.map((d) =>
        d.typical
          ? `${d.name} · üblich ${f(d.typical)} · ${d.count} Scores · Rückfrage unter ${f(d.low)} / über ${f(d.high)}`
          : `${d.name} · nur ${d.count} Scores → keine Prüfung`
      );
      return new NextResponse(`🔢 Tippfehler-Prüfung · Turnier ${code}\n\n${lines.join("\n")}\n`, {
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    return NextResponse.json({ ok: true, typical, details });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message ?? e) }, { status: 500 });
  }
}
