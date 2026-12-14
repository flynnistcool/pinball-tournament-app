import { NextResponse } from "next/server";
import { setPlayerSternName } from "@/lib/stern/links";
import { SternTablesMissing } from "@/lib/stern/store";

// 🔗 POST /api/stern/links/player { profileId, sternUsername } – Stern-Name eines Spielers setzen (leer = löschen). Nur Admins (POST).

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { profileId?: string; sternUsername?: string | null };
  const profileId = String(body.profileId || "");
  if (!profileId) return NextResponse.json({ ok: false, error: "profileId fehlt" }, { status: 400 });
  try {
    await setPlayerSternName(profileId, body.sternUsername ?? null);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const status = err instanceof SternTablesMissing ? 409 : 500;
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status });
  }
}
