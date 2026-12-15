// 🏆 Finale „Jeder gegen jeden“ – Stand (Admin)
// GET ?code=XXXX → { ok, exists, stage?, overall? } (stage = Felder, Tabellen, Duelle …; overall = 🏆 Leaderboard Finale)

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { finalistElo } from "@/lib/finalistEloServer";
import { applyPauses, loadStage, refreshStage, stageOverall, stageView, tournamentIdByCode, tournamentMachines } from "@/lib/finalStageServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  const code = String(new URL(req.url).searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });

  const sb = supabaseAdmin();
  const tid = await tournamentIdByCode(sb, code);
  if (!tid) return NextResponse.json({ ok: false, error: "Turnier nicht gefunden" }, { status: 404 });

  try {
    let loaded = await loadStage(sb, tid);
    if (!loaded) return NextResponse.json({ ok: true, exists: false });
    // ⏸️ pausierte Finalisten: fällige kampflose Matches/Duelle eintragen (schreibt nur, wenn etwas fällig ist)
    //    (fehlt die SQL-Ergänzung, einfach den Stand ohne kampflos zeigen)
    if (loaded.paused.length && loaded.stage.status !== "finished") {
      const done = await applyPauses(sb, loaded).catch(() => false);
      if (done) loaded = (await refreshStage(sb, tid).catch(() => null)) ?? (await loadStage(sb, tid)) ?? loaded;
    }
    const all = await tournamentMachines(sb, tid);
    const blocked = new Set(loaded.stage.blocked_machine_ids ?? []);
    const machines = all.filter((m) => !blocked.has(m.id)); // 🎰 fürs Finale gesperrte nicht anbieten
    return NextResponse.json({
      ok: true,
      exists: true,
      stage: {
        ...stageView(loaded, machines),
        // alle Turnier-Flipper mit Schalter „im Finale“ (für den 🎰-Knopf in der Finale-Karte)
        all_machines: all.map((m) => ({ ...m, blocked: blocked.has(m.id) })),
      },
      overall: stageOverall(loaded),
      // 📈 Elo der Finalisten: jetzt + Änderung im ganzen Turnier (schon gebucht, nichts neu gerechnet)
      elo: await finalistElo(sb, tid, loaded.players.map((p) => p.player_id)).catch(() => ({})),
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message ?? e) }, { status: 500 });
  }
}
