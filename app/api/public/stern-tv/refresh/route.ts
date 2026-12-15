import { NextResponse } from "next/server";
import { refreshForTv } from "@/lib/stern/tv";

// 📺 GET /api/public/stern-tv/refresh?what=tv|stats – eine Etappe Abgleich mit Stern, damit die TV-Seiten frisch bleiben.
// Öffentlich, aber streng gebremst: höchstens 1 Etappe alle 5 Min. für alle zusammen (lib/stern/tv.ts).

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const what = new URL(req.url).searchParams.get("what") === "stats" ? "stats" : "tv";
  try {
    return NextResponse.json({ ok: true, did: await refreshForTv(what) });
  } catch {
    return NextResponse.json({ ok: false, error: "Abgleich mit Stern hat nicht geklappt" }); // Details nur im Server-Log
  }
}
