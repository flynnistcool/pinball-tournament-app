// 🌍 Aktuelle IFPA-Weltrangliste: GET ?count=30 -> { ok, rows: IfpaWorldRow[] } (6 h zwischengespeichert)

import { NextResponse } from "next/server";
import { ifpaConfigured } from "@/lib/ifpa";
import { fetchIfpaWorldTop } from "@/lib/ifpaMore";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  const count = Number(new URL(req.url).searchParams.get("count") ?? 30) || 30;
  if (!ifpaConfigured()) return NextResponse.json({ ok: false, error: "IFPA_API_KEY fehlt" }, { status: 503 });
  try {
    return NextResponse.json({ ok: true, rows: await fetchIfpaWorldTop(count) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "IFPA nicht erreichbar" }, { status: 502 });
  }
}
