// 🏅 IFPA-Meisterschafts-Serien
// GET                               -> { ok, series: IfpaSeries[] }
// GET ?code=XX&year=2026            -> { ok, regions: IfpaRegion[] }
// GET ?code=XX&year=2026&region=YY  -> { ok, regionName, standings: IfpaStanding[] }

import { NextResponse } from "next/server";
import { ifpaConfigured } from "@/lib/ifpa";
import { fetchIfpaSeriesList, fetchIfpaSeriesRegions, fetchIfpaSeriesStandings } from "@/lib/ifpaMore";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const code = (sp.get("code") ?? "").trim().slice(0, 20);
  const region = (sp.get("region") ?? "").trim().slice(0, 20);
  const year = Math.round(Number(sp.get("year") ?? new Date().getFullYear())) || new Date().getFullYear();
  if (!ifpaConfigured()) return NextResponse.json({ ok: false, error: "IFPA_API_KEY fehlt" }, { status: 503 });
  try {
    if (!code) return NextResponse.json({ ok: true, series: await fetchIfpaSeriesList() });
    if (!region) return NextResponse.json({ ok: true, regions: await fetchIfpaSeriesRegions(code, year) });
    return NextResponse.json({ ok: true, ...(await fetchIfpaSeriesStandings(code, year, region)) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "IFPA nicht erreichbar" }, { status: 502 });
  }
}
