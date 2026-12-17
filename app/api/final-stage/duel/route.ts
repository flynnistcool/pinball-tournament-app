// 🏆 Finale „Jeder gegen jeden“ – ein Duell bearbeiten
// POST { code, duelId, action, ... }
//   action 'machine' { machineId|null }            → Flipper festlegen/ändern (nur freie Flipper)
//   action 'result'  { winnerId? , scoreA?, scoreB? } → Ergebnis; mit beiden Scores wird der Sieger automatisch erkannt
//   action 'undo'                                   → Ergebnis zurücknehmen (Flipper bleibt)
// Danach: Status/Plätze des Finales neu schreiben (lib/finalStageServer.syncStageStatus).

import { NextResponse } from "next/server";
import { withMachineAt } from "@/lib/finaleMachineAt"; // 🔮 Tipp-Uhr: Zeitpunkt der Flipperwahl
import { supabaseAdmin } from "@/lib/supabaseServer";
import { recalcTournamentEloSafe } from "@/lib/eloRecalcServer";
import { postFinaleFeed } from "@/lib/finaleFeedServer";
import { allowedMachineIds, currentRound, pairedDuel, winnerFromScores } from "@/lib/finalStage";
import { autoAssignMachines, finaleMachines, loadStage, refreshStage, tournamentIdByCode } from "@/lib/finalStageServer";
import { withSternSync } from "@/lib/stern/tournamentHook"; // ⭐ Stern-Liste je Finale-Spiel (Flipper gewählt / Ergebnis)

export const dynamic = "force-dynamic";
export const revalidate = 0;

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

const toScore = (v: unknown): number | null => {
  if (v == null) return null;
  const digits = String(v).replace(/[^\d]/g, ""); // 45.230.000 → 45230000
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) ? n : null;
};

async function handlePost(req: Request) {
  const body = await req.json().catch(() => ({}));
  const code = String(body.code ?? "").trim().toUpperCase();
  const duelId = String(body.duelId ?? "").trim();
  const action = String(body.action ?? "");
  if (!code || !duelId) return fail("Code oder Duell fehlt", 400);

  const sb = supabaseAdmin();
  const tid = await tournamentIdByCode(sb, code);
  if (!tid) return fail("Turnier nicht gefunden", 404);

  const loaded = await loadStage(sb, tid).catch(() => null);
  if (!loaded || loaded.stage.kind !== "round_robin") return fail("Kein Finale „Jeder gegen jeden“ gestartet", 400);
  const duel = loaded.duels.find((d) => d.id === duelId);
  if (!duel) return fail("Duell nicht gefunden", 404);

  // Flipper wählen / Ergebnis eintragen nur in der aktuellen Runde des Feldes (zurücknehmen geht immer)
  if (action === "machine" || action === "result") {
    const cur = currentRound(duel.field, loaded.duels);
    if (!cur || cur.leg !== duel.leg || cur.roundNo !== duel.roundNo) {
      return fail("Diese Runde ist noch nicht dran – erst die aktuelle Runde des Feldes fertig spielen.", 409);
    }
  }

  if (action === "machine") {
    const machineId = body.machineId ? String(body.machineId) : null;
    if (machineId) {
      const machines = await finaleMachines(sb, tid, loaded);
      if (pairedDuel(duel, loaded.duels)?.machineId === machineId) {
        return fail("Auf diesem Flipper wurde schon das Hin-/Rückspiel dieser Paarung gespielt – bitte einen anderen wählen.", 409);
      }
      const allowed = allowedMachineIds(
        machines.map((m) => m.id),
        duel,
        loaded.duels,
        loaded.games
      );
      if (!allowed.includes(machineId)) return fail("Dieser Flipper ist gerade in einem anderen Duell belegt.", 409);
    }
    const { error } = await withMachineAt(machineId, (x) => sb.from("final_duels").update({ machine_id: machineId, ...x }).eq("id", duel.id));
    if (error) return fail(error.message, 500);
    return NextResponse.json({ ok: true });
  }

  if (action === "result") {
    if (!duel.machineId) return fail("Bitte zuerst den Flipper auswählen, auf dem das Duell gespielt wurde.", 400);
    const scoreA = toScore(body.scoreA);
    const scoreB = toScore(body.scoreB);
    let winner: string | null = null;
    if (scoreA != null && scoreB != null) {
      winner = winnerFromScores(duel, scoreA, scoreB);
      if (!winner) return fail("Gleicher Score – bitte den Sieger direkt wählen.", 400);
    } else {
      const w = String(body.winnerId ?? "");
      if (w !== duel.a && w !== duel.b) return fail("Sieger fehlt", 400);
      winner = w;
    }
    const { error } = await sb
      .from("final_duels")
      .update({ winner_player_id: winner, score_a: scoreA, score_b: scoreB, finished_at: new Date().toISOString() })
      .eq("id", duel.id);
    if (error) return fail(error.message, 500);
  } else if (action === "undo") {
    // ⏸️ kampflos: erst wieder öffnen, wenn niemand mehr pausiert ist (sonst wäre es sofort wieder kampflos)
    if (duel.walkover) {
      const still = [duel.a, duel.b].filter((id) => loaded.paused.includes(id));
      if (still.length) {
        const nm = loaded.players.find((p) => p.player_id === still[0])?.name ?? "Der Spieler";
        return fail(`${nm} ist noch pausiert – erst wieder auf „aktiv“ bzw. „▶️ weiter“ stellen.`, 409);
      }
    }
    const { error } = await sb
      .from("final_duels")
      .update({
        winner_player_id: null,
        score_a: null,
        score_b: null,
        finished_at: null,
        ...(duel.walkover ? { walkover: false } : {}),
      })
      .eq("id", duel.id);
    if (error) return fail(error.message, 500);
  } else {
    return fail("Unbekannte Aktion", 400);
  }

  // ⏸️ Pausen + Status + Plätze neu schreiben
  const fresh = await refreshStage(sb, tid);
  const status = fresh?.stage.status ?? "open";
  // 🎲 nächste Hinspiel-Runde: freie Flipper zulosen
  if (fresh && status === "open") await autoAssignMachines(sb, fresh, await finaleMachines(sb, tid, fresh)).catch(() => 0);
  // 📈 Elo im Finale: nach jedem Ergebnis / ↩️ neu rechnen (Buchungsprinzip – nur die Differenz kommt ins Profil)
  const elo = await recalcTournamentEloSafe(sb, { tournamentId: tid });
  // 📣 Ticker: Finalspiel (+ 👑 Sieger, wenn entschieden) – Flipper-Zulosung oben ändert nichts am Duell
  if (action === "result") await postFinaleFeed(sb, tid, { game: { duelId: duel.id } });
  return NextResponse.json({ ok: true, status, ...(elo.status !== 200 ? { eloError: elo.body?.error ?? "Elo-Fehler" } : {}) });
}

// ⭐ nach jeder Finale-Aktion: Stern-Listen abgleichen (Flipper gewählt → Liste anlegen, Ergebnis → abschließen)
export const POST = withSternSync(handlePost);
