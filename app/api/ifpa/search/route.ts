// 🔎 IFPA-Spielersuche: GET ?name=... -> { ok, results: IfpaSearchHit[] }

import { NextResponse } from "next/server";
import { ifpaConfigured, searchIfpaPlayers } from "@/lib/ifpa";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  const name = (new URL(req.url).searchParams.get("name") ?? "").trim().slice(0, 80);
  if (name.length < 2) return NextResponse.json({ ok: false, error: "Mindestens 2 Buchstaben" }, { status: 400 });
  if (!ifpaConfigured()) return NextResponse.json({ ok: false, error: "IFPA_API_KEY fehlt" }, { status: 503 });
  try {
    return NextResponse.json({ ok: true, results: await searchIfpaPlayers(name) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "IFPA nicht erreichbar" }, { status: 502 });
  }
}
