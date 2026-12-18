import { withSternSync } from "@/lib/stern/tournamentHook";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { matchPoints, SUPER_FINAL_TP_BONUS } from "@/lib/points";
import { loadStage } from "@/lib/finalStageServer";
// 🏆 Neue Finale-Regel (Nutzer 2026-12-15): Endstand = Finale-Tabelle, Turnierpunkte danach (lib/finaleRule.ts)
import { usesFinaleStanding } from "@/lib/finaleRule";
import { recalcTournamentEloSafe } from "@/lib/eloRecalcServer";
// ⭐ XP dieses Turniers buchen (supabase_xp.sql; fehlt die Tabelle → Hinweis, Beenden klappt trotzdem)
import { XP_SQL_HINT, bookTournamentXp } from "@/lib/xpBookingServer";

// XP-Buchung rechnet das ganze Turnier nach → etwas mehr Zeit erlauben
export const maxDuration = 60;

type MPRow = {
  player_id: string;
  position: number | null;
  matches: {
    id: string;
    machine_id: string | null;
    round_id: string;
    rounds: { tournament_id: string; number: number; format: string };
  };
};

// Punkte-Logik zentral in lib/points.ts (Rotation 5+ Spieler: N, N-2, N-3, ...)
function pointsFor(position: number, nPlayers: number, format?: string | null) {
  return matchPoints(position, nPlayers, format);
}

// 👉 NEU: Turnierpunkte nach Final-Rang + Teilnehmerzahl
function tournamentPointsForRank(finalRank: number | null, nPlayers: number): number {
  if (!finalRank || finalRank <= 0 || nPlayers <= 0) return 0;

  // 1. Platz: N + 2
  if (finalRank === 1) return nPlayers + 2;

  // 2. Platz: N
  if (finalRank === 2) return nPlayers;

  // 3. Platz: N - 2, 4. Platz: N - 3, 5. Platz: N - 4, ...
  const base = nPlayers - (finalRank - 1);
  return Math.max(0, base);
}

// 👉 NEU: Bonus für Super-Final-Sieger
function superFinalBonusPoints(nFinalPlayers: number): number {
  if (nFinalPlayers <= 0) return 0;
  return SUPER_FINAL_TP_BONUS; // zentral in lib/points.ts (auch für die Anzeige "6 TP + 2 🔥")
}

async function handlePost(req: Request) {
  const body = await req.json().catch(() => ({}));
  const code = String(body.code ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ error: "Code fehlt" }, { status: 400 });

  const sb = supabaseAdmin();

  // 1) Turnier holen (inkl. Status)
  const { data: t, error: terr } = await sb
    .from("tournaments")
    .select("id, status, created_at")
    .eq("code", code)
    .single();

  if (terr || !t) {
    return NextResponse.json(
      { error: terr?.message ?? "Turnier nicht gefunden" },
      { status: 404 }
    );
  }

  // 2) Status wird erst GANZ AM ENDE auf "finished" gesetzt – nachdem die Auswertung
  //    (tournament_results) sicher gespeichert ist. Bricht unterwegs etwas ab, bleibt das
  //    Turnier offen und "Turnier beenden" kann einfach noch einmal gedrückt werden.
  //    (Früher: erst "finished", dann auswerten → bei Abbruch beendet OHNE Turnierpunkte.)

  // 3) Spieler, Maschinen, Match-Players laden
  const [
    { data: players, error: playersErr },
    { data: machines },
    { data: mpsRaw },
  ] = await Promise.all([
    sb
      .from("players")
      .select("id, name, profile_id")
      .eq("tournament_id", t.id),
    sb.from("machines").select("id, name").eq("tournament_id", t.id),
    sb
      .from("match_players")
      .select(
        "player_id, position, matches!inner(id, machine_id, round_id, rounds!inner(tournament_id, number, format))"
      )
      .eq("matches.rounds.tournament_id", t.id),
  ]);

  if (playersErr) {
    return NextResponse.json(
      { error: playersErr.message },
      { status: 500 }
    );
  }

  const mps = (mpsRaw ?? []) as any as MPRow[];

  const machineName: Record<string, string> = {};
  for (const m of (machines ?? []) as any[]) machineName[m.id] = m.name;

  // Matchgröße vorberechnen: wie viele Spieler pro Match
  const matchToPlayers: Record<string, string[]> = {};
  for (const row of mps) {
    const mid = row.matches.id;
    matchToPlayers[mid] = matchToPlayers[mid] || [];
    matchToPlayers[mid].push(row.player_id);
  }

  // Accumulatoren für Turnier-Stats
  const played: Record<string, number> = {};
  const wins: Record<string, number> = {};
  const podiums: Record<string, number> = {};
  const posSum: Record<string, number> = {};
  const posCount: Record<string, number> = {};
  const pointsSum: Record<string, number> = {};
  const roundPoints: Record<string, Record<number, number>> = {};
  const machinePlays: Record<string, Record<string, number>> = {};
  const machinePoints: Record<string, Record<string, number>> = {};

  for (const row of mps) {
    const pid = row.player_id;
    const pos = row.position;
    const mid = row.matches.machine_id;
    const matchId = row.matches.id;
    const nPlayers = matchToPlayers[matchId]?.length ?? 0;

    if (pos == null) continue; // nur fertige Einträge zählen

    played[pid] = (played[pid] ?? 0) + 1;
    posSum[pid] = (posSum[pid] ?? 0) + pos;
    posCount[pid] = (posCount[pid] ?? 0) + 1;

    if (pos === 1) wins[pid] = (wins[pid] ?? 0) + 1;
    if (pos <= 3) podiums[pid] = (podiums[pid] ?? 0) + 1;

    const pts = pointsFor(pos, nPlayers, row.matches?.rounds?.format);
    pointsSum[pid] = (pointsSum[pid] ?? 0) + pts;

    const rno = row.matches.rounds.number;
    roundPoints[pid] = roundPoints[pid] || {};
    roundPoints[pid][rno] = (roundPoints[pid][rno] ?? 0) + pts;

    if (mid) {
      machinePlays[pid] = machinePlays[pid] || {};
      machinePoints[pid] = machinePoints[pid] || {};
      machinePlays[pid][mid] = (machinePlays[pid][mid] ?? 0) + 1;
      machinePoints[pid][mid] = (machinePoints[pid][mid] ?? 0) + pts;
    }
  }

  function favoriteMachine(pid: string) {
    const plays = machinePlays[pid] || {};
    let fav: { mid: string; plays: number } | null = null;
    for (const mid of Object.keys(plays)) {
      const item = { mid, plays: plays[mid] };
      if (!fav || item.plays > fav.plays) fav = item;
    }
    if (!fav) return null;
    return {
      machineId: fav.mid,
      machine: machineName[fav.mid] ?? fav.mid,
      plays: fav.plays,
    };
  }

  function bestMachine(pid: string) {
    const playsMap = machinePlays[pid] || {};
    const ptsMap = machinePoints[pid] || {};

    let best: { mid: string; total: number; plays: number } | null = null;

    for (const mid of Object.keys(playsMap)) {
      const total = ptsMap[mid] ?? 0;
      const count = playsMap[mid] ?? 0;
      const candidate = { mid, total, plays: count };

      if (!best || candidate.total > best.total) {
        best = candidate;
      }
    }

    if (!best) return null;

    const avg = best.total / Math.max(1, best.plays);

    return {
      machineId: best.mid,
      machine: machineName[best.mid] ?? best.mid,
      totalPoints: best.total,
      avgPoints: Math.round(avg * 100) / 100,
      plays: best.plays,
    };
  }

  // history() brauchen wir hier nicht für DB, aber evtl. später
  function history(pid: string) {
    const rp = roundPoints[pid] || {};
    const rounds = Object.keys(rp)
      .map((n) => Number(n))
      .sort((a, b) => a - b);
    return rounds.map((r) => ({ round: r, points: rp[r] }));
  }

  // 3b) 🏆 Neues Finale (final_stages): läuft es noch → nur nach ausdrücklichem Löschen beenden
  //     (Nutzer 2026-12-15: sonst verwirrend). Fertig → Endstand aus final_stage_players.final_rank.
  const finaleRankByPlayer: Record<string, number> = {};
  let eloWarning: string | null = null;
  {
    const stage = await loadStage(sb, String(t.id)).catch(() => null);
    if (stage && stage.stage.status !== "finished") {
      if (body.dropOpenFinale !== true) {
        return NextResponse.json(
          { ok: false, finaleOpen: true, error: "Das Finale läuft noch – erst fertig spielen oder abbrechen." },
          { status: 409 }
        );
      }
      const { error: delErr } = await sb.from("final_stages").delete().eq("tournament_id", t.id);
      if (delErr) return NextResponse.json({ ok: false, error: `Finale konnte nicht gelöscht werden: ${delErr.message}` }, { status: 500 });
      // 📈 Elo der gelöschten Finale-Spiele wieder herausrechnen (Buchungsprinzip)
      const elo = await recalcTournamentEloSafe(sb, { tournamentId: String(t.id) });
      if (elo.status !== 200)
        eloWarning = `Finale gelöscht, aber die Elo konnte nicht neu berechnet werden (${elo.body?.error ?? "?"}) – bitte „Elo neu berechnen“ drücken.`;
    } else if (stage) {
      const { data: fsp } = await sb.from("final_stage_players").select("player_id, final_rank").eq("stage_id", stage.stage.id);
      for (const r of (fsp ?? []) as { player_id: string; final_rank: number | null }[]) {
        if (r.final_rank != null && r.final_rank > 0) finaleRankByPlayer[String(r.player_id)] = Number(r.final_rank);
      }
    }
  }
  const newFinaleRule = usesFinaleStanding((t as any).created_at);

  // 4) Super-Finale: fertiges Finale suchen und Ränge pro Spieler lesen
  const superFinalRankByPlayer: Record<string, number> = {};

  const { data: finales, error: finalesErr } = await sb
    .from("finales")
    .select("id, status")
    .eq("tournament_id", t.id)
    .order("created_at", { ascending: false })
    .limit(1);

  if (!finalesErr && finales && finales.length > 0) {
    const final = finales[0];

    if (final.status === "finished") {
      // Ränge direkt aus final_players (ACHTUNG: final_id, nicht tournament_id!)
      const { data: finalPlayers, error: finalErr } = await sb
        .from("final_players")
        .select("player_id, rank")
        .eq("final_id", final.id);

      if (!finalErr && finalPlayers) {
        for (const fp of finalPlayers as any[]) {
          if (fp.rank != null) {
            superFinalRankByPlayer[fp.player_id] = fp.rank;
          }
        }
      }
    }
  }

  // 5) Zeilen für tournament_results vorbereiten
  const resultRows = (players ?? []).map((p: any) => {
    const m = played[p.id] ?? 0;
    const w = wins[p.id] ?? 0;

    const winrate = m > 0 ? Math.round((w / m) * 1000) / 10 : 0;
    const avgPos =
      (posCount[p.id] ?? 0) > 0
        ? Math.round((posSum[p.id] / posCount[p.id]) * 100) / 100
        : null;
    const podiumRate =
      m > 0 ? Math.round(((podiums[p.id] ?? 0) / m) * 1000) / 10 : 0;

    // history aktuell nicht in DB, nur berechnet:
    const _hist = history(p.id);

    return {
      tournament_id: t.id,
      player_id: p.id,
      player_name: p.name, // NOT NULL
      final_rank: 0, // setzen wir gleich
      points: pointsSum[p.id] ?? 0,
      wins: w,
      podiums: podiums[p.id] ?? 0,
      matches_played: m,
      winrate,
      avg_position: avgPos,
      podium_rate: podiumRate,
      favorite_machine: favoriteMachine(p.id),
      best_machine: bestMachine(p.id),
      super_final_rank: superFinalRankByPlayer[p.id] ?? null,
      tournament_points: 0, // 👉 NEU – wird gleich berechnet
      qual_rank: null as number | null, // 🏆 Vorrunden-Platz (wird gleich gesetzt)
    };
  });

  // Sortierung wie im Stats-API: nach Punkten, dann Wins, dann Name
  resultRows.sort(
    (a, b) =>
      (b.points ?? 0) - (a.points ?? 0) ||
      (b.wins ?? 0) - (a.wins ?? 0) ||
      String(a.player_name).localeCompare(String(b.player_name))
  );

  // 👉 Anzahl Spieler im Turnier (für Punkteformel)
  const nPlayersTournament = (players ?? []).length;
  let bonusForWinnerOuter = 0; // Superfinale-Bonus (auch für die Neuberechnung ohne Bots/Platzhalter unten)

  // final_rank + tournament_points setzen (Competition Ranking + tie-aware Punkte)
// Regeln:
// - Gleichstand = gleiche `points` (keine Auflösung über wins/name)
// - final_rank folgt Competition Ranking: 1,1,1,4 ...
// - tournament_points: bei Gleichstand bekommen alle die Punkte des BESSEREN Platzes
//   (Nutzer-Entscheidung 2026-11-15, "Variante B": 1., 1., 3., 4. → 6, 6, 2, 1 TP).
//   Früher: Durchschnitt der belegten Plätze → konnte z. B. 1,5 ergeben, was die Spalte
//   tournament_results.tournament_points (ganze Zahl) nicht speichern kann.
{
  // 1) final_rank setzen (Competition Ranking, nur nach points)
  let lastPts: number | null = null;
  let lastRank = 0;

  for (let i = 0; i < resultRows.length; i++) {
    const r = resultRows[i];
    const pts = Number(r.points ?? 0);

    const rank = lastPts !== null && pts === lastPts ? lastRank : i + 1;
    r.final_rank = rank;

    lastPts = pts;
    lastRank = rank;
  }

  // 2) tournament_points setzen (tie-aware)
  const nFinalPlayers = Object.keys(superFinalRankByPlayer).length;
  const bonusForWinner = superFinalBonusPoints(nFinalPlayers);
  bonusForWinnerOuter = bonusForWinner;

  let i = 0;
  while (i < resultRows.length) {
    const start = i;
    const pts = Number(resultRows[i].points ?? 0);
    const rankStart = resultRows[i].final_rank || (i + 1);

    // Tie-Gruppe: gleiche points
    while (i < resultRows.length && Number(resultRows[i].points ?? 0) === pts) i++;
    const end = i; // exklusiv
    const groupSize = end - start;


    // Gleichstand: alle bekommen die Punkte des besten belegten Platzes (rankStart)
    const baseAvg = groupSize > 0 ? tournamentPointsForRank(rankStart, nPlayersTournament) : 0;

    for (let j = start; j < end; j++) {
      const r = resultRows[j];
      const sfRank = r.super_final_rank ?? null;
      const bonus = sfRank === 1 ? bonusForWinner : 0;
      r.tournament_points = baseAvg + bonus;
    }
  }
}


  // 🏆 Vorrunden-Platz merken – und bei Finale den Endstand aus dem Finale übernehmen
  for (const r of resultRows) r.qual_rank = r.final_rank;
  const finaleRanks: Record<string, number> = Object.keys(finaleRankByPlayer).length
    ? finaleRankByPlayer // neues Finale (alle Turniere – gab es vorher nicht)
    : newFinaleRule && Object.keys(superFinalRankByPlayer).length
    ? superFinalRankByPlayer // 👑 altes Super-Finale, Regel A (nur neue Turniere)
    : {};
  const useFinaleStanding = Object.keys(finaleRanks).length > 0;
  if (useFinaleStanding) {
    const finalists = resultRows
      .filter((r) => finaleRanks[String(r.player_id)] != null)
      .sort((a, b) => finaleRanks[String(a.player_id)] - finaleRanks[String(b.player_id)]);
    const rest = resultRows.filter((r) => finaleRanks[String(r.player_id)] == null); // schon in Vorrunden-Reihenfolge
    for (const r of finalists) r.final_rank = finaleRanks[String(r.player_id)];
    // Rest dahinter: Platz nach Vorrunde (Gleichstand bleibt Gleichstand)
    const offset = finalists.length;
    let lastQ: number | null = null;
    let lastR = 0;
    rest.forEach((r, i) => {
      const rank = lastQ !== null && r.qual_rank === lastQ ? lastR : offset + i + 1;
      r.final_rank = rank;
      lastQ = r.qual_rank;
      lastR = rank;
    });
    resultRows.splice(0, resultRows.length, ...finalists, ...rest);
    // Turnierpunkte nach Endstand (gleicher Platz → gleiche Punkte), KEIN Super-Finale-Bonus mehr
    for (const r of resultRows) r.tournament_points = tournamentPointsForRank(r.final_rank, nPlayersTournament);
    bonusForWinnerOuter = 0;
  } else {
    for (const r of resultRows) r.qual_rank = null; // ohne Finale ist Endstand = Vorrunde → nichts extra speichern
  }

  // 🤖 KI-Bots: Turnierpunkte der MENSCHEN ohne Bots berechnen.
  // - Bots behalten ihre Turnierpunkte nach echtem Platz (nur fürs Bot-Profil).
  // - 1 Mensch + Bots = "Training": der Mensch bekommt keine Turnierpunkte.
  // - ≥ 2 Menschen: Bots "wegdenken" – Rang + Teilnehmerzahl nur unter Menschen
  //   (Bsp. Flo 9, Bot 7, Thomas 5 → Thomas bekommt die TP eines Zweiten von 2).
  // final_rank (echter Platz im Turnier) bleibt unverändert.
  // 🚫 Platzhalter / Ghosts (profiles.exclude_from_stats) wie Bots "wegdenken" – sie bekommen aber GAR KEINE
  //    Turnierpunkte (Nutzer-Entscheidung 2026-11-23).
  {
    const profileIds = Array.from(new Set((players ?? []).map((p: any) => p.profile_id).filter(Boolean)));
    let flagRows: any[] = [];
    if (profileIds.length) {
      const r1 = await sb.from("profiles").select("id, is_bot, exclude_from_stats").in("id", profileIds);
      if (!r1.error) flagRows = r1.data ?? [];
      else {
        // Spalte exclude_from_stats evtl. noch nicht angelegt → nur Bots
        const r2 = await sb.from("profiles").select("id, is_bot").in("id", profileIds);
        flagRows = r2.data ?? [];
      }
    }
    const botProfileIds = new Set(flagRows.filter((b: any) => b.is_bot === true).map((b: any) => String(b.id)));
    const phProfileIds = new Set(flagRows.filter((b: any) => b.exclude_from_stats === true && b.is_bot !== true).map((b: any) => String(b.id)));
    const playerIdsOf = (set: Set<string>) =>
      new Set((players ?? []).filter((p: any) => p.profile_id && set.has(String(p.profile_id))).map((p: any) => String(p.id)));
    const botPlayerIds = playerIdsOf(botProfileIds);
    const placeholderPlayerIds = playerIdsOf(phProfileIds);

    for (const r of resultRows) {
      if (placeholderPlayerIds.has(String(r.player_id))) r.tournament_points = 0; // 🚫 Platzhalter: keine TP
    }

    const humansAll = resultRows.filter(
      (r) => !botPlayerIds.has(String(r.player_id)) && !placeholderPlayerIds.has(String(r.player_id))
    );
    if (botPlayerIds.size > 0 || placeholderPlayerIds.size > 0 || humansAll.length <= 1) {
      const humans = humansAll; // schon nach Platz sortiert (Vorrunde bzw. Finale-Endstand)
      if (humans.length <= 1) {
        for (const r of humans) r.tournament_points = 0; // 🏋️ Training (mit Bots oder ganz allein)
      } else {
        const nHumans = humans.length;
        let k = 0;
        while (k < humans.length) {
          const start = k;
          // Gleichstand = gleicher Platz (ohne Finale gleichbedeutend mit gleichen Punkten)
          const rk = Number(humans[k].final_rank ?? 0);
          while (k < humans.length && Number(humans[k].final_rank ?? 0) === rk) k++;
          const rankStart = start + 1; // Competition Ranking unter Menschen
          // Gleichstand: alle bekommen die Punkte des besseren Platzes (wie oben)
          const tp = tournamentPointsForRank(rankStart, nHumans);
          for (let j = start; j < k; j++) {
            // Superfinale-Bonus bleibt (gibt es nur ohne Bots; mit Platzhaltern kann eins gespielt worden sein)
            const bonus = humans[j].super_final_rank === 1 ? bonusForWinnerOuter : 0;
            humans[j].tournament_points = tp + bonus;
          }
        }
      }
    }
  }

  // 🗺️ Abenteuer-Turniere (Nutzer 2026-11-29): keine Turnierpunkte, keine Turnierplatzierung – auch nicht zu zweit
  // (die Gruppe spielt zusammen, nicht gegeneinander). Scores zählen trotzdem (stehen in match_players).
  let isAdventure = false;
  {
    const { data: advRow, error: advErr } = await sb.from("tournaments").select("adventure_run_id").eq("id", (t as any).id).maybeSingle();
    if (!advErr) isAdventure = !!(advRow as { adventure_run_id?: string | null } | null)?.adventure_run_id;
  }

  // 6) In tournament_results speichern (Upsert nach tournament_id + player_id)
  let warning: string | null = eloWarning;
  if (resultRows.length > 0 && !isAdventure) {
    let { error: insErr } = await sb
      .from("tournament_results")
      .upsert(resultRows, {
        onConflict: "tournament_id,player_id",
      });
    // Spalte qual_rank fehlt noch (supabase_tournament_results_qual_rank.sql) → ohne Vorrunden-Platz speichern
    if (insErr && /qual_rank/.test(insErr.message)) {
      const without = resultRows.map(({ qual_rank, ...rest }) => rest);
      ({ error: insErr } = await sb.from("tournament_results").upsert(without, { onConflict: "tournament_id,player_id" }));
      if (!insErr && useFinaleStanding)
        warning = [warning, "Endstand gespeichert – der Vorrunden-Platz fehlt noch (SQL supabase_tournament_results_qual_rank.sql ausführen)."].filter(Boolean).join(" ");
    }

    if (insErr) {
      console.error("Speichern in tournament_results fehlgeschlagen:", insErr);
      return NextResponse.json(
        {
          ok: false,
          error:
            t.status === "finished"
              ? `Auswertung konnte nicht gespeichert werden (${insErr.message}). Das Turnier bleibt beendet – bitte „🔄 Auswertung neu schreiben“ später noch einmal versuchen.`
              : `Auswertung konnte nicht gespeichert werden (${insErr.message}). Das Turnier ist noch NICHT beendet – bitte noch einmal „Turnier beenden“ drücken.`,
        },
        { status: 500 }
      );
    }
  }

  // 7) Erst jetzt: Status auf "finished" (auch wenn schon finished – Auswertung neu schreiben)
  const { error: upErr } = await sb
    .from("tournaments")
    .update({ status: "finished" })
    .eq("id", t.id);

  if (upErr) {
    return NextResponse.json(
      { ok: false, error: `Auswertung gespeichert, aber Status konnte nicht gesetzt werden: ${upErr.message}` },
      { status: 500 }
    );
  }

  // 🏁 Zeitpunkt des Beendens merken (Flipper-Display zeigt 10 Min. die Siegerliste) – nur beim ERSTEN Mal,
  //    "Auswertung neu schreiben" startet die 10 Minuten nicht neu. Fehlt die Spalte noch
  //    (supabase_tournament_finished_at.sql nicht ausgeführt) → einfach ohne, Beenden klappt trotzdem.
  const { error: faErr } = await sb
    .from("tournaments")
    .update({ finished_at: new Date().toISOString() })
    .eq("id", t.id)
    .is("finished_at", null);
  if (faErr) console.warn("finished_at nicht gesetzt (Spalte fehlt?):", faErr.message);

  // ⭐ XP buchen (ersetzt nur die Buchungen DIESES Turniers – „Auswertung neu schreiben“ bucht neu)
  const xp = await bookTournamentXp(sb, String(t.id));
  if (!xp.ok) {
    console.warn("XP nicht gebucht:", xp.error);
    warning = [warning, xp.missingTable ? XP_SQL_HINT : `XP konnten nicht gebucht werden (${xp.error}).`].filter(Boolean).join(" ");
  }

  return NextResponse.json({ ok: true, results: resultRows.length, ...(warning ? { warning } : {}) });
}

// ⭐ Danach Stern-Ranglisten des Turniers abgleichen (ohne verknüpfte Stern-Flipper passiert nichts)
export const POST = withSternSync(handlePost, { activity: false });
