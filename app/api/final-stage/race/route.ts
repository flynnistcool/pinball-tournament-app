// 👑 Super-Finale in Blöcken – ein Spiel in einem Block bearbeiten
// POST { code, field, action, ... }
//   action 'machine' { machineId|null } → Flipper fürs laufende Spiel wählen (legt das Spiel an; nur freie Flipper)
//   action 'win'     { winnerId?, scores? } → Sieger des laufenden Spiels (Flipper muss gewählt sein);
//                                         nur scores → höchster Score gewinnt (alle Scores nötig)
//   action 'undo'                        → letztes Spiel zurücknehmen (laufendes ohne Sieger wird verworfen)
// Danach: Status/Plätze des Finales neu schreiben (lib/finalStageServer.syncStageStatus).

import { NextResponse } from "next/server";
import { withMachineAt } from "@/lib/finaleMachineAt"; // 🔮 Tipp-Uhr: Zeitpunkt der Flipperwahl
import { supabaseAdmin } from "@/lib/supabaseServer";
import { recalcTournamentEloSafe } from "@/lib/eloRecalcServer";
import { postFinaleFeed } from "@/lib/finaleFeedServer";
import { busyMachineIds, raceState, winnerFromScoreMap } from "@/lib/finalStage";
import { advOf, finaleMachines, loadStage, raceTarget, refreshStage, scoreWarnings, tournamentIdByCode } from "@/lib/finalStageServer";
import { withSternSync } from "@/lib/stern/tournamentHook"; // ⭐ Stern-Liste je Finale-Spiel (Flipper gewählt / Ergebnis)

export const dynamic = "force-dynamic";
export const revalidate = 0;

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

/** Freiwillige Scores aus dem Body lesen ({ playerId: "45.230.110" } → Zahlen; leere/ungültige weg). */
function parseScores(raw: unknown, ids: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const id of ids) {
    const digits = String((raw as Record<string, unknown>)[id] ?? "").replace(/\D/g, "");
    if (digits) out[id] = Number(digits);
  }
  return out;
}

async function handlePost(req: Request) {
  const body = await req.json().catch(() => ({}));
  const code = String(body.code ?? "").trim().toUpperCase();
  const fieldName = String(body.field ?? "").trim();
  const action = String(body.action ?? "");
  if (!code || !fieldName) return fail("Code oder Block fehlt", 400);

  const sb = supabaseAdmin();
  const tid = await tournamentIdByCode(sb, code);
  if (!tid) return fail("Turnier nicht gefunden", 404);

  const loaded = await loadStage(sb, tid).catch(() => null);
  if (!loaded || loaded.stage.kind !== "race") return fail("Kein Super-Finale in Blöcken gestartet", 400);
  const field = loaded.fields.find((f) => f.field === fieldName);
  if (!field) return fail("Block nicht gefunden", 404);

  const fGames = loaded.games.filter((g) => g.field === fieldName);
  const paused = new Set(loaded.paused);
  const rs = raceState(field.ids, fGames, raceTarget(loaded.stage), paused, advOf(loaded.stage));
  // ⏸️ wer gerade spielt (pausierte nicht) – nur deren Scores werden gebraucht
  const here = field.ids.filter((id) => !paused.has(id));

  if (action === "machine") {
    if (rs.finished) return fail("Dieser Block ist schon entschieden.", 400);
    const machineId = body.machineId ? String(body.machineId) : null;
    if (machineId) {
      const machines = await finaleMachines(sb, tid, loaded);
      if (!machines.some((m) => m.id === machineId)) return fail("Flipper nicht gefunden", 404);
      const busy = busyMachineIds(loaded.duels, loaded.games, { gameId: rs.open?.id });
      if (busy.has(machineId)) return fail("Dieser Flipper ist gerade woanders belegt.", 409);
    }
    if (rs.open) {
      const openId = rs.open.id;
      const { error } = await withMachineAt(machineId, (x) =>
        sb.from("final_stage_games").update({ machine_id: machineId, ...x }).eq("id", openId)
      );
      if (error) return fail(error.message, 500);
    } else if (machineId) {
      const nextNo = Math.max(0, ...fGames.map((g) => g.gameNo)) + 1;
      const { error } = await withMachineAt(machineId, (x) =>
        sb.from("final_stage_games").insert({ stage_id: loaded.stage.id, field: fieldName, game_no: nextNo, machine_id: machineId, ...x })
      );
      if (error) return fail(error.message, 500);
    }
    return NextResponse.json({ ok: true });
  }

  let wonGameId: string | null = null; // 📣 für die Ticker-Meldung
  if (action === "win") {
    if (rs.finished) return fail("Dieser Block ist schon entschieden.", 400);
    if (!rs.open?.machineId) return fail("Bitte zuerst den Flipper auswählen, auf dem gespielt wurde.", 400);
    const scores = parseScores(body.scores, here);
    let winnerId = String(body.winnerId ?? "");
    if (!winnerId && Object.keys(scores).length) {
      winnerId = winnerFromScoreMap(here, scores) ?? "";
      if (!winnerId) return fail("Bitte alle Scores eintragen (bei Gleichstand den Sieger direkt wählen).", 400);
    }
    if (!field.ids.includes(winnerId)) return fail("Sieger fehlt", 400);
    if (paused.has(winnerId)) return fail("Dieser Spieler ist pausiert und kann nicht gewinnen.", 409);
    // 🔢 Tippfehler-Prüfung: ungewöhnlicher Score → erst nachfragen (confirmed: true = trotzdem speichern)
    if (Object.keys(scores).length && body.confirmed !== true) {
      const nameOf = (id: string) => loaded.players.find((p) => p.player_id === id)?.name ?? "?";
      const warn = await scoreWarnings(
        sb,
        rs.open.machineId,
        Object.entries(scores).map(([id, score]) => ({ name: nameOf(id), score }))
      ).catch(() => [] as string[]);
      if (warn.length) return NextResponse.json({ ok: false, check: warn, error: "Score prüfen" }, { status: 409 });
    }
    const absentIds = field.ids.filter((id) => paused.has(id));
    const upd = (withAbsent: boolean) =>
      sb
        .from("final_stage_games")
        .update({
          winner_player_id: winnerId,
          finished_at: new Date().toISOString(),
          ...(Object.keys(scores).length ? { scores } : {}),
          ...(withAbsent ? { absent_ids: absentIds } : {}),
        })
        .eq("id", rs.open!.id);
    const { error } = await upd(absentIds.length > 0);
    if (error && /absent_ids/.test(error.message))
      return fail("Für ⏸️ Pausieren im Finale fehlt noch die Datenbank-Ergänzung (supabase_final_stages_pause.sql).", 500);
    if (error) {
      if (/scores/.test(error.message))
        return fail("Für Scores fehlt noch die Datenbank-Ergänzung (supabase_final_stages_scores.sql).", 500);
      return fail(error.message, 500);
    }
    wonGameId = rs.open!.id;
  } else if (action === "undo") {
    // laufendes Spiel (noch ohne Sieger) verwerfen …
    if (rs.open) {
      const { error } = await sb.from("final_stage_games").delete().eq("id", rs.open.id);
      if (error) return fail(error.message, 500);
    }
    // … und das letzte gespielte wieder öffnen (Flipper bleibt)
    const last = rs.played[rs.played.length - 1];
    if (last) {
      const { error } = await sb
        .from("final_stage_games")
        .update({
          winner_player_id: null,
          finished_at: null,
          ...(last.scores ? { scores: null } : {}),
          ...(last.absentIds?.length ? { absent_ids: [] } : {}),
        })
        .eq("id", last.id);
      if (error) return fail(error.message, 500);
    }
  } else {
    return fail("Unbekannte Aktion", 400);
  }

  const fresh = await refreshStage(sb, tid);
  // 📈 Elo im Finale: nach jedem Ergebnis / ↩️ neu rechnen (Buchungsprinzip – nur die Differenz kommt ins Profil)
  const elo = await recalcTournamentEloSafe(sb, { tournamentId: tid });
  // 📣 Ticker: Finalspiel (+ 👑 Sieger, wenn entschieden)
  if (wonGameId) await postFinaleFeed(sb, tid, { game: { gameId: wonGameId } }, fresh);
  return NextResponse.json({ ok: true, status: fresh?.stage.status ?? "open", ...(elo.status !== 200 ? { eloError: elo.body?.error ?? "Elo-Fehler" } : {}) });
}

// ⭐ nach jeder Finale-Aktion: Stern-Listen abgleichen (Flipper gewählt → Liste anlegen, Ergebnis → abschließen)
export const POST = withSternSync(handlePost);
