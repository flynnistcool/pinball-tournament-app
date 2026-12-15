// 🏆 Finale „Jeder gegen jeden“ abbrechen (löscht Finale + Felder + Duelle dieses Turniers)
// POST { code }

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { recalcTournamentEloSafe } from "@/lib/eloRecalcServer";
import { tournamentIdByCode } from "@/lib/finalStageServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const code = String(body.code ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });

  const sb = supabaseAdmin();
  const tid = await tournamentIdByCode(sb, code);
  if (!tid) return NextResponse.json({ ok: false, error: "Turnier nicht gefunden" }, { status: 404 });

  // Spieler + Duelle gehen per „on delete cascade“ mit
  const { error } = await sb.from("final_stages").delete().eq("tournament_id", tid);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  // 📈 Elo der Finale-Spiele wieder herausrechnen (Buchungsprinzip)
  const elo = await recalcTournamentEloSafe(sb, { tournamentId: tid });
  return NextResponse.json({ ok: true, ...(elo.status !== 200 ? { eloError: elo.body?.error ?? "Elo-Fehler" } : {}) });
}
