import { NextResponse } from "next/server";
import { addLocationFromLink } from "@/lib/stern/leaderboardsSync";
import { SternTablesMissing } from "@/lib/stern/store";

// ➕ POST /api/stern/leaderboards/locations  { link } – Ort per Stern-Link verfolgen. Nur Admins (POST).

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { link?: string };
  if (!body.link?.trim()) return NextResponse.json({ ok: false, error: "Bitte einen Stern-Link einfügen" }, { status: 400 });
  try {
    const location = await addLocationFromLink(body.link);
    return NextResponse.json({ ok: true, location });
  } catch (err) {
    const status = err instanceof SternTablesMissing ? 409 : 400;
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg }, { status });
  }
}
