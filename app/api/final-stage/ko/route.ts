// ⚔️ K.-o. 1 gegen 1 – ein Spiel in einem Match bearbeiten
// POST { code, seriesId, action, ... }
//   action 'machine' { machineId|null } → Flipper fürs laufende Spiel wählen (legt das Spiel an;
//                                         nur freie Flipper, keiner doppelt im selben Match)
//   action 'win'     { winnerId?, scores? } → Sieger des laufenden Spiels (Flipper muss gewählt sein);
//                                         nur scores → höherer Score gewinnt (Scores freiwillig, Spalte scores)
//   action 'draw'                        → Großes Finale, 1. Spiel: Flipper 🎲 auslosen (falls noch keiner)
//   action 'bestof'  { bestOf: 3|5|7 }  → Großes Finale / Endspiel umstellen (nur wenn rechnerisch noch offen)
//   action 'undo'                        → letztes Spiel zurücknehmen (laufendes ohne Sieger wird verworfen);
//                                         gesperrt, wenn im nächsten Match schon gespielt wurde;
//                                         ⏸️ kampflos entschiedenes Match → wieder offen (nur wenn niemand mehr pausiert ist)
// Danach: nächste Matches anlegen/aufräumen + Status/Plätze neu schreiben.

import { NextResponse } from "next/server";
import { withMachineAt } from "@/lib/finaleMachineAt"; // 🔮 Tipp-Uhr: Zeitpunkt der Flipperwahl
import { supabaseAdmin } from "@/lib/supabaseServer";
import { recalcTournamentEloSafe } from "@/lib/eloRecalcServer";
import { postFinaleFeed } from "@/lib/finaleFeedServer";
import { busyMachineIds, isKoKind, koNeed, winnerFromScoreMap } from "@/lib/finalStage";
import {
  drawGrandFinalMachine,
  koOfField,
  scoreWarnings,
  loadStage,
  refreshStage,
  tournamentIdByCode,
  finaleMachines,
} from "@/lib/finalStageServer";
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
  const seriesId = String(body.seriesId ?? "").trim();
  const action = String(body.action ?? "");
  if (!code || !seriesId) return fail("Code oder Match fehlt", 400);

  const sb = supabaseAdmin();
  const tid = await tournamentIdByCode(sb, code);
  if (!tid) return fail("Turnier nicht gefunden", 404);

  const loaded = await loadStage(sb, tid).catch(() => null);
  if (!loaded || !isKoKind(loaded.stage.kind)) return fail("Kein K.-o.-Finale gestartet", 400);
  const row = loaded.duels.find((d) => d.id === seriesId);
  if (!row) return fail("Match nicht gefunden", 404);
  const field = loaded.fields.find((f) => f.field === row.field);
  if (!field) return fail("Feld nicht gefunden", 404);
  const kb = koOfField(loaded, field);
  const m = kb.matches.find((x) => x.seriesId === seriesId);
  if (!m || !m.a || !m.b) return fail("Dieses Match steht nicht (mehr) im Turnierbaum.", 409);

  if (action === "bestof") {
    const bo = Number(body.bestOf);
    if (![3, 5, 7].includes(bo)) return fail("Best of 3, 5 oder 7 wählen", 400);
    const isFinal = !kb.double && (m.leg ?? 1) === 1 && !m.isThird && m.round === kb.rounds;
    if (!m.isGrand && !isFinal) return fail("Umstellen geht nur im Endspiel bzw. Großen Finale.", 400);
    if (m.winner) return fail("Das Endspiel ist schon entschieden – erst das letzte Spiel zurücknehmen.", 409);
    if (Math.max(m.winsA, m.winsB) >= koNeed(bo))
      return fail(`Best of ${bo} geht nicht mehr – bei ${m.winsA}:${m.winsB} hätte schon jemand gewonnen.`, 409);
    const { error } = await sb.from("final_duels").update({ best_of: bo }).eq("id", seriesId);
    if (error) {
      if (/best_of/.test(error.message))
        return fail("Dafür fehlt noch die Datenbank-Ergänzung (supabase_final_stages_bestof.sql).", 500);
      return fail(error.message, 500);
    }
    return NextResponse.json({ ok: true });
  }

  if (action === "draw") {
    if (!m.drawn) return fail("Hier wird nicht ausgelost.", 400);
    const ok = await drawGrandFinalMachine(sb, loaded, await finaleMachines(sb, tid, loaded));
    if (!ok && !m.openGame) return fail("Gerade ist kein Flipper frei – bitte kurz warten oder selbst wählen.", 409);
    return NextResponse.json({ ok: true });
  }

  if (action === "machine") {
    if (m.winner) return fail("Dieses Match ist schon entschieden.", 400);
    const machineId = body.machineId ? String(body.machineId) : null;
    if (machineId) {
      const machines = await finaleMachines(sb, tid, loaded);
      if (!machines.some((x) => x.id === machineId)) return fail("Flipper nicht gefunden", 404);
      if (m.usedMachines.includes(machineId)) return fail("Diesen Flipper hat der Spieler in diesem Match schon einmal gewählt – bitte einen anderen.", 409);
      const busy = busyMachineIds(loaded.duels, loaded.games, { gameId: m.openGame?.id });
      if (busy.has(machineId)) return fail("Dieser Flipper ist gerade woanders belegt.", 409);
    }
    if (m.openGame) {
      const { error } = await withMachineAt(machineId, (x) =>
        sb.from("final_stage_games").update({ machine_id: machineId, ...x }).eq("id", m.openGame!.id)
      );
      if (error) return fail(error.message, 500);
    } else if (machineId) {
      const nextNo = Math.max(0, ...m.games.map((g) => g.gameNo)) + 1;
      const { error } = await withMachineAt(machineId, (x) =>
        sb.from("final_stage_games").insert({
          stage_id: loaded.stage.id,
          field: row.field,
          game_no: nextNo,
          machine_id: machineId,
          duel_id: seriesId,
          ...x,
        })
      );
      if (error) return fail(error.message, 500);
    }
    return NextResponse.json({ ok: true });
  }

  let wonGameId: string | null = null; // 📣 für die Ticker-Meldung
  if (action === "win") {
    if (m.winner) return fail("Dieses Match ist schon entschieden.", 400);
    if (!m.openGame?.machineId) return fail("Bitte zuerst den Flipper auswählen, auf dem gespielt wurde.", 400);
    const scores = parseScores(body.scores, [m.a, m.b]);
    let winnerId = String(body.winnerId ?? "");
    if (!winnerId && Object.keys(scores).length) {
      winnerId = winnerFromScoreMap([m.a, m.b], scores) ?? "";
      if (!winnerId) return fail("Bitte beide Scores eintragen (bei Gleichstand den Sieger direkt wählen).", 400);
    }
    if (winnerId !== m.a && winnerId !== m.b) return fail("Sieger fehlt", 400);
    // 🔢 Tippfehler-Prüfung: ungewöhnlicher Score → erst nachfragen (confirmed: true = trotzdem speichern)
    if (Object.keys(scores).length && body.confirmed !== true) {
      const nameOf = (id: string) => loaded.players.find((p) => p.player_id === id)?.name ?? "?";
      const warn = await scoreWarnings(
        sb,
        m.openGame.machineId,
        Object.entries(scores).map(([id, score]) => ({ name: nameOf(id), score }))
      ).catch(() => [] as string[]);
      if (warn.length) return NextResponse.json({ ok: false, check: warn, error: "Score prüfen" }, { status: 409 });
    }
    const { error } = await sb
      .from("final_stage_games")
      .update({
        winner_player_id: winnerId,
        finished_at: new Date().toISOString(),
        ...(Object.keys(scores).length ? { scores } : {}),
      })
      .eq("id", m.openGame.id);
    if (error) {
      if (/scores/.test(error.message))
        return fail("Für Scores fehlt noch die Datenbank-Ergänzung (supabase_final_stages_scores.sql).", 500);
      return fail(error.message, 500);
    }
    wonGameId = m.openGame.id;
  } else if (action === "undo") {
    // Wurde in einem Folge-Match (auch Verliererrunde / Platz 3) schon gespielt? → sperren
    if (m.winner) {
      const later = kb.matches.filter((x) => m.feeds.includes(x.key) && x.games.length > 0);
      if (later.length) return fail("Im nächsten Match wurde schon gespielt – dort zuerst zurücknehmen.", 409);
    }
    // ⏸️ kampflos → Match wieder öffnen (der Pausierte muss erst wieder aktiv sein, sonst wäre es sofort wieder kampflos)
    if (m.walkover) {
      const still = [m.a, m.b].filter((id) => loaded.paused.includes(id));
      if (still.length) {
        const nm = loaded.players.find((p) => p.player_id === still[0])?.name ?? "Der Spieler";
        return fail(`${nm} ist noch pausiert – erst wieder auf „aktiv“ bzw. „▶️ weiter“ stellen.`, 409);
      }
      const { error } = await sb
        .from("final_duels")
        .update({ winner_player_id: null, walkover: false, finished_at: null })
        .eq("id", seriesId);
      if (error) return fail(error.message, 500);
      await refreshStage(sb, tid);
      return NextResponse.json({ ok: true });
    }
    // laufendes Spiel (noch ohne Sieger) verwerfen …
    if (m.openGame) {
      const { error } = await sb.from("final_stage_games").delete().eq("id", m.openGame.id);
      if (error) return fail(error.message, 500);
    }
    // … und das letzte gespielte wieder öffnen (Flipper bleibt)
    const played = m.games.filter((g) => g.winner);
    const last = played[played.length - 1];
    if (last) {
      const { error } = await sb
        .from("final_stage_games")
        .update({ winner_player_id: null, finished_at: null, ...(last.scores ? { scores: null } : {}) })
        .eq("id", last.id);
      if (error) return fail(error.message, 500);
    }
  } else {
    return fail("Unbekannte Aktion", 400);
  }

  // nächste Matches anlegen / überholte löschen, ⏸️ Pausen, 🎲 Großes Finale auslosen, Status + Plätze
  const fresh = await refreshStage(sb, tid);
  // 📈 Elo im Finale: nach jedem Ergebnis / ↩️ neu rechnen (Buchungsprinzip – nur die Differenz kommt ins Profil)
  const elo = await recalcTournamentEloSafe(sb, { tournamentId: tid });
  // 📣 Ticker: Finalspiel (+ 👑 Sieger, wenn entschieden)
  if (wonGameId) await postFinaleFeed(sb, tid, { game: { gameId: wonGameId } }, fresh);
  return NextResponse.json({ ok: true, status: fresh?.stage.status ?? "open", ...(elo.status !== 200 ? { eloError: elo.body?.error ?? "Elo-Fehler" } : {}) });
}

// ⭐ nach jeder Finale-Aktion: Stern-Listen abgleichen (Flipper gewählt → Liste anlegen, Ergebnis → abschließen)
export const POST = withSternSync(handlePost);
