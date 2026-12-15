// 📈 Elo im Finale an/aus
// POST { code, enabled: boolean } → final_stages.elo_enabled setzen und die Elo des Turniers sofort neu rechnen
// (Buchungsprinzip: nur die Differenz kommt ins Profil). SQL: supabase_final_stages_elo.sql

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { recalcTournamentEloSafe } from "@/lib/eloRecalcServer";
import { loadStage, tournamentIdByCode } from "@/lib/finalStageServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const code = String(body.code ?? "").trim().toUpperCase();
  if (!code || typeof body.enabled !== "boolean") return fail("Code oder Schalter fehlt", 400);

  const sb = supabaseAdmin();
  const tid = await tournamentIdByCode(sb, code);
  if (!tid) return fail("Turnier nicht gefunden", 404);
  const loaded = await loadStage(sb, tid).catch(() => null);
  if (!loaded) return fail("Kein Finale gestartet", 400);

  const { error } = await sb.from("final_stages").update({ elo_enabled: body.enabled }).eq("id", loaded.stage.id);
  if (error) {
    if (/elo_enabled/.test(error.message)) return fail("Dafür fehlt noch die Datenbank-Ergänzung (supabase_final_stages_elo.sql).", 500);
    return fail(error.message, 500);
  }
  const elo = await recalcTournamentEloSafe(sb, { tournamentId: tid });
  return NextResponse.json({ ok: true, elo_enabled: body.enabled, ...(elo.status !== 200 ? { eloError: elo.body?.error ?? "Elo-Fehler" } : {}) });
}
