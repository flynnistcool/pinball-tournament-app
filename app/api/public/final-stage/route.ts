// 🏆 Finale – Stand für TV + Handy (öffentlich, NUR LESEN).
// GET ?code=XXXX → { ok, exists, stage?, overall?, elo? } – gleiche Daten wie /api/final-stage/state (Admin),
// aber ohne Schreiben (keine ⏸️ kampflos-Einträge – das erledigt die Admin-Seite).
// Abgefragt wird nur, wenn /api/public/tournament „final_stage“ meldet (spart Server-Rechenzeit).

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { finalistElo } from "@/lib/finalistEloServer";
import { loadStage, stageOverall, stageView, tournamentIdByCode, tournamentMachines } from "@/lib/finalStageServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function GET(req: Request) {
  const code = String(new URL(req.url).searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400, headers: NO_STORE });

  const sb = supabaseAdmin();
  const tid = await tournamentIdByCode(sb, code);
  if (!tid) return NextResponse.json({ ok: false, error: "Turnier nicht gefunden" }, { status: 404, headers: NO_STORE });

  try {
    const loaded = await loadStage(sb, tid);
    if (!loaded) return NextResponse.json({ ok: true, exists: false }, { headers: NO_STORE });
    const all = await tournamentMachines(sb, tid);
    const blocked = new Set(loaded.stage.blocked_machine_ids ?? []);
    const machines = all.filter((m) => !blocked.has(m.id));
    const elo = await finalistElo(sb, tid, loaded.players.map((p) => p.player_id)).catch(() => ({}));
    return NextResponse.json(
      { ok: true, exists: true, stage: stageView(loaded, machines), overall: stageOverall(loaded), elo },
      { headers: NO_STORE }
    );
  } catch (e: unknown) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500, headers: NO_STORE });
  }
}
