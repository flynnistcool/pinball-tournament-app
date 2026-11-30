// 🌍 Ein beliebiger IFPA-Spieler (z. B. aus der Weltrangliste): GET ?ifpa=<Nummer> -> { ok, player: IfpaSummary }
// 6 h zwischengespeichert (lib/ifpaMore.ts)

import { NextResponse } from "next/server";
import { ifpaConfigured } from "@/lib/ifpa";
import { fetchIfpaPlayerCached } from "@/lib/ifpaMore";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  const ifpa = Math.round(Number(new URL(req.url).searchParams.get("ifpa") ?? 0)) || 0;
  if (!ifpa) return NextResponse.json({ ok: false, error: "IFPA-Nummer fehlt" }, { status: 400 });
  if (!ifpaConfigured()) return NextResponse.json({ ok: false, error: "IFPA_API_KEY fehlt" }, { status: 503 });
  try {
    const player = await fetchIfpaPlayerCached(ifpa);
    if (!player) return NextResponse.json({ ok: false, error: "Spieler nicht gefunden" }, { status: 404 });
    return NextResponse.json({ ok: true, player });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "IFPA nicht erreichbar" }, { status: 502 });
  }
}
