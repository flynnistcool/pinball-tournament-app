// 📅 Kommende IFPA-Turniere: GET ?country=Germany&days=180 -> { ok, events: IfpaEvent[] }

import { NextResponse } from "next/server";
import { ifpaConfigured } from "@/lib/ifpa";
import { searchIfpaEvents } from "@/lib/ifpaMore";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const country = (sp.get("country") ?? "Germany").trim().slice(0, 60) || "Germany";
  const days = Math.min(365, Math.max(7, Math.round(Number(sp.get("days") ?? 180) || 180)));
  if (!ifpaConfigured()) return NextResponse.json({ ok: false, error: "IFPA_API_KEY fehlt" }, { status: 503 });
  try {
    const r = await searchIfpaEvents({ country, days });
    return NextResponse.json({ ok: true, country, days, events: r.events, tries: r.tries });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "IFPA nicht erreichbar" }, { status: 502 });
  }
}
