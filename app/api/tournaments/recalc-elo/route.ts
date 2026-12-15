import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { recalcTournamentElo } from "@/lib/eloRecalcServer";

// ✅ no-store (verhindert Next/Vercel Caching)
export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

// Rechnung: lib/eloRecalcServer.ts (auch von Finale-Aktionen genutzt)
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const r = await recalcTournamentElo(supabaseAdmin(), { code: String(body.code ?? "") });
  return NextResponse.json(r.body, { status: r.status, headers: NO_STORE_HEADERS });
}
