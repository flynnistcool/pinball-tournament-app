import { NextResponse } from "next/server";
import { loadLeaderboards } from "@/lib/stern/leaderboardsStore";
import { readState, SternTablesMissing } from "@/lib/stern/store";
import type { LbSyncState } from "@/lib/stern/leaderboardsSync";

// 📋 GET /api/stern/leaderboards[?all=1] – Ranglisten aus Supabase (keine Stern-Anfrage).
// Nur Admins (lib/authRoles.ts ADMIN_ONLY_GET). Ohne all=1 nur die Listen der Ranglisten, in denen du stehst.

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const all = new URL(req.url).searchParams.get("all") === "1";
  try {
    const [data, st] = await Promise.all([loadLeaderboards(all), readState<LbSyncState>("lb_sync")]);
    return NextResponse.json({ ok: true, ...data, overviewAt: st?.overviewAt ?? null, username: st?.username ?? null });
  } catch (err) {
    if (err instanceof SternTablesMissing) {
      return NextResponse.json({ ok: false, error: err.message, tablesMissing: true }, { status: 409 });
    }
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: `Datenbank: ${msg}` }, { status: 500 });
  }
}
