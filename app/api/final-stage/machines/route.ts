// 🎰 Flipper fürs Finale sperren / freigeben (z. B. damit Ausgeschiedene dort frei spielen können)
// POST { code, machineId, blocked: boolean }
//   Gesperrte Flipper werden im Finale nicht mehr angeboten/zugelost. Ein Flipper, auf dem gerade ein
//   Finale-Spiel läuft, kann nicht gesperrt werden. machines.active und die Vorrunde bleiben unverändert.

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { busyMachineIds } from "@/lib/finalStage";
import { loadStage, tournamentIdByCode, tournamentMachines } from "@/lib/finalStageServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const code = String(body.code ?? "").trim().toUpperCase();
  const machineId = String(body.machineId ?? "").trim();
  const blocked = body.blocked === true;
  if (!code || !machineId) return fail("Code oder Flipper fehlt", 400);

  const sb = supabaseAdmin();
  const tid = await tournamentIdByCode(sb, code);
  if (!tid) return fail("Turnier nicht gefunden", 404);

  const loaded = await loadStage(sb, tid).catch(() => null);
  if (!loaded) return fail("Kein Finale gestartet", 400);
  const machines = await tournamentMachines(sb, tid);
  if (!machines.some((m) => m.id === machineId)) return fail("Flipper nicht gefunden", 404);

  if (blocked && busyMachineIds(loaded.duels, loaded.games).has(machineId))
    return fail("Auf diesem Flipper läuft gerade ein Finale-Spiel – erst danach sperren.", 409);

  const cur = new Set(loaded.stage.blocked_machine_ids ?? []);
  if (blocked) cur.add(machineId);
  else cur.delete(machineId);

  const { error } = await sb
    .from("final_stages")
    .update({ blocked_machine_ids: Array.from(cur) })
    .eq("id", loaded.stage.id);
  if (error) {
    if (/blocked_machine_ids/.test(error.message))
      return fail("Dafür fehlt noch die Datenbank-Ergänzung (supabase_final_stages_machines.sql).", 500);
    return fail(error.message, 500);
  }
  return NextResponse.json({ ok: true, blocked_machine_ids: Array.from(cur) });
}
