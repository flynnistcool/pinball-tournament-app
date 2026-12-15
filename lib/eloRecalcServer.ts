// 🧮 Elo-Engine (nur Server) – ausgelagert aus app/api/tournaments/recalc-elo (Rechnung unverändert),
// damit auch Finale-Aktionen die Elo direkt neu berechnen können. Regeln: siehe Kommentare unten.
// ⚠️ Ändert sich die Rechnung hier, lib/eloCalc.ts (Elo-Rechner) mit anpassen.

import { eloAllowedInFormat } from "@/lib/botRules";
import { bookElo, type BookStatus } from "@/lib/eloBooking";
import { FINALE_FORMAT } from "@/lib/finaleGames";
import { loadFinaleGamesForElo } from "@/lib/finaleGamesServer";
import { usesFinaleStanding } from "@/lib/finaleRule";
import type { supabaseAdmin } from "@/lib/supabaseServer";

type Sb = ReturnType<typeof supabaseAdmin>;

export type RecalcResult = { status: number; body: any };

function json(data: any, status = 200): RecalcResult {
  return { status, body: data };
}

/** bisher gebuchter Anteil je Profil (tournament_ratings.applied_rating) – null = Spalte fehlt (SQL nicht ausgeführt) */
async function loadApplied(sb: Sb, tournamentId: string): Promise<Map<string, number | null> | null> {
  const { data, error } = await sb.from("tournament_ratings").select("profile_id, applied_rating").eq("tournament_id", tournamentId);
  if (error) return null;
  return new Map(
    ((data ?? []) as { profile_id: string; applied_rating: number | null }[]).map((r) => [
      String(r.profile_id),
      r.applied_rating == null ? null : Number(r.applied_rating),
    ])
  );
}

/**
 * 📈 „Elo-Änderung des letzten Matches“ (Spielerliste „+7“): neu gebucht − vorher gebucht je Profil → last_delta.
 * Hat sich bei dieser Berechnung für niemanden etwas geändert (z. B. doppelt angestoßen), bleibt der alte Wert stehen.
 * Altbestand (applied NULL) und fehlende Spalte (supabase_tournament_ratings_last_delta.sql) → nichts schreiben.
 */
async function writeLastDeltas(sb: Sb, tournamentId: string, before: Map<string, number | null> | null, results: Map<string, number>) {
  if (!before) return;
  const deltas: [string, number][] = [];
  for (const [prof, res] of Array.from(results.entries())) {
    const old = before.get(prof);
    if (old == null || !Number.isFinite(res)) continue;
    deltas.push([prof, res - old]);
  }
  if (!deltas.some(([, d]) => Math.abs(d) > 1e-6)) return;
  for (let i = 0; i < deltas.length; i += 10) {
    const res = await Promise.all(
      deltas
        .slice(i, i + 10)
        .map(([prof, d]) =>
          sb.from("tournament_ratings").update({ last_delta: Math.abs(d) > 1e-6 ? d : 0 }).eq("tournament_id", tournamentId).eq("profile_id", prof)
        )
    );
    if (res.some((r) => r.error)) return; // Spalte fehlt o. Ä. → still (Anzeige ist nur Zusatz)
  }
}

/** wie recalcTournamentElo, wirft nie (für Nebenbei-Aufrufe aus Finale-Aktionen) */
export async function recalcTournamentEloSafe(sb: Sb, opts: { code?: string | null; tournamentId?: string | null }): Promise<RecalcResult> {
  try {
    return await recalcTournamentElo(sb, opts);
  } catch (e: any) {
    console.error("[elo] Neuberechnung fehlgeschlagen:", e);
    return { status: 500, body: { error: String(e?.message ?? e) } };
  }
}

type EloState = {
  rating: number;
  matches_played: number;
  provisional_matches: number;
  shielded: boolean; // ✅ NEU: wurde in diesem Recalc mindestens einmal geschützt?
};

function expectedScore(rA: number, rB: number) {
  return 1 / (1 + Math.pow(10, (rB - rA) / 400));
}

function getK(state: EloState): number {
  // einfache Heuristik – kannst du später anpassen
  // Elo anpasssen
  if (state.provisional_matches > 0) return 32;
  if (state.matches_played < 30) return 24;
  return 16;
}

/**
 * Elo eines Turniers neu berechnen und buchen (🏦 Buchungsprinzip). Aufruf mit Code ODER Turnier-ID.
 * Rückgabe wie die Route: status (HTTP) + body ({ ok, message, booking, shieldedByProfile } bzw. { error }).
 */
export async function recalcTournamentElo(sb: Sb, opts: { code?: string | null; tournamentId?: string | null }): Promise<RecalcResult> {
  const code = String(opts.code ?? "").trim().toUpperCase();
  const tournamentId = String(opts.tournamentId ?? "").trim();
  if (!code && !tournamentId) {
    return json({ error: "Code fehlt" }, 400);
  }

  // 1) Turnier laden
  const tQuery = sb.from("tournaments").select("id, code, format");
  const { data: t, error: tErr } = await (tournamentId ? tQuery.eq("id", tournamentId) : tQuery.eq("code", code)).single();

  if (tErr || !t) return json({ error: "Turnier nicht gefunden" }, 404);

  const tournamentFormat = String((t as any)?.format ?? "").toLowerCase();

  // 2) Startwerte aus tournament_ratings laden
  const { data: trRows, error: trErr } = await sb
    .from("tournament_ratings")
    .select("profile_id, rating_before, provisional_before, matches_before")
    .eq("tournament_id", t.id);

  if (trErr) {
    return json({ error: trErr.message ?? "Fehler beim Laden der Startwerte" }, 500);
  }

  if (!trRows || trRows.length === 0) {
    return json(
      {
        error:
          "Keine Elo-Startwerte gefunden (tournament_ratings ist leer für dieses Turnier)",
      },
      400
    );
  }

  // Arbeitszustand pro Profil
  const stateByProfile = new Map<string, EloState>();
  for (const row of trRows) {
    stateByProfile.set(row.profile_id, {
      rating: Number(row.rating_before),
      matches_played: Number(row.matches_before),
      provisional_matches: Number(row.provisional_before),
      shielded: false, // ✅ NEU
    });
  }

  // 🤖 KI-Bots: feste Elo. Bots werden nie aktualisiert, und Spiele gegen Bots
  // ändern auch die Elo der Menschen nicht (nur Mensch-gegen-Mensch zählt).
  const botProfileIds = new Set<string>();
  {
    const { data: botRows, error: botErr } = await sb
      .from("profiles")
      .select("id")
      .in("id", trRows.map((r: any) => r.profile_id))
      .eq("is_bot", true);
    if (botErr) {
      return json({ error: botErr.message ?? "Fehler beim Laden der Bot-Profile" }, 500);
    }
    for (const b of botRows ?? []) botProfileIds.add(String((b as any).id));
  }
  const isBotProfile = (profileId: string) => botProfileIds.has(String(profileId));

  // 3) Runden laden, die Elo beeinflussen sollen
  const { data: rounds, error: rErr } = await sb
    .from("rounds")
    .select("id, number, format")
    .eq("tournament_id", t.id)
    .eq("elo_enabled", true)
    .eq("status", "finished")
    .order("number", { ascending: true });

  if (rErr) {
    return json({ error: rErr.message ?? "Fehler beim Laden der Runden" }, 500);
  }

  const roundIds = (rounds ?? []).map((r: any) => r.id);

  // Wenn keine fertigen Elo-Runden: Ergebnis dieses Turniers = 0 (🏦 eigenen Anteil zurückbuchen, andere Turniere bleiben)
  if (!roundIds.length) {
    const appliedBefore0 = await loadApplied(sb, String(t.id));
    try {
      for (const row of trRows) {
        if (isBotProfile(row.profile_id)) continue; // 🤖 Bot-Elo bleibt fest
        await bookElo(sb, String(t.id), String(row.profile_id), {
          rating: Number(row.rating_before),
          matches: Number(row.matches_before ?? 0),
          provisional: Number(row.provisional_before ?? 0),
        });
      }
    } catch (e: any) {
      return json({ error: String(e?.message ?? e) }, 500);
    }
    // 📈 letzte Änderung: alles zurück auf den Start (Ergebnis 0)
    await writeLastDeltas(
      sb,
      String(t.id),
      appliedBefore0,
      new Map(trRows.filter((r: any) => !isBotProfile(r.profile_id)).map((r: any) => [String(r.profile_id), 0]))
    );

    return json({
      ok: true,
      message:
        "Keine fertigen Elo-Runden – Profile wurden auf Startwerte zurückgesetzt.",
      shieldedByProfile: {}, // ✅ NEU
    });
  }

  // 4) Matches & Match-Players der Runden laden
  const { data: matches, error: mErr } = await sb
    .from("matches")
    .select("id, round_id")
    .in("round_id", roundIds);

  if (mErr) {
    return json({ error: mErr.message ?? "Fehler beim Laden der Matches" }, 500);
  }

  const matchIds = (matches ?? []).map((m: any) => m.id);

  const { data: mpRows, error: mpErr } = await sb
    .from("match_players")
    .select("match_id, player_id, position")
    .in("match_id", matchIds);

  if (mpErr) {
    return json({ error: mpErr.message ?? "Fehler beim Laden der Match-Spieler" }, 500);
  }

  // Spieler -> Profil
  const uniquePlayerIds = Array.from(
    new Set((mpRows ?? []).map((mp: any) => mp.player_id))
  );

  const { data: playerRows, error: pErr } = await sb
    .from("players")
    .select("id, profile_id")
    .in("id", uniquePlayerIds);

  if (pErr) {
    return json({ error: pErr.message ?? "Fehler beim Laden der Spieler" }, 500);
  }

  const profileIdByPlayerId = new Map<string, string>();
  for (const p of playerRows ?? []) {
    if (p.profile_id) {
      profileIdByPlayerId.set(p.id, p.profile_id);
    }
  }

  // Match -> Teilnehmer (mit Profil + Position)
  type MPItem = {
    profile_id: string;
    position: number | null;
  };

  const mpByMatch = new Map<string, MPItem[]>();
  for (const row of mpRows ?? []) {
    const profId = profileIdByPlayerId.get(row.player_id);
    if (!profId) continue;

    const list = mpByMatch.get(row.match_id) ?? [];
    list.push({
      profile_id: profId,
      position: row.position,
    });
    mpByMatch.set(row.match_id, list);
  }

  // Hilfsfunktion: Elo-Update für ein Match
  function applyMatchElo(
    mpList: MPItem[],
    shieldedThisRound: Record<string, boolean>,
    formatLower: string,
    /** 👑 Finale „nur Sieger bekannt“: nur Paare mit dem Sieger zählen (Verlierer untereinander nicht) */
    onlyVsWinner = false
  ) {

console.log("[recalc-elo] applyMatchElo called", {
  formatLower,
  mpListLen: mpList.length,
});


    // nur Spieler mit gesetzter Position berücksichtigen
    const players = mpList.filter((p) => p.position != null);
    
    if (players.length < 2) return;

    // ✅ Elimination (dein Format): 1 letzter (2. Platz) verliert, alle anderen gewinnen (Group-vs-One)
    // - keine Winner-vs-Winner Duelle
    // - zero-sum pro Match: was der Loser verliert, bekommen die Winners zusammen
    if (formatLower === "elimination") {
      const maxPos = Math.max(...players.map((p) => Number(p.position)));
      const losers = players.filter((p) => Number(p.position) === maxPos);
      const winners = players.filter((p) => Number(p.position) !== maxPos);

      // wir erwarten GENAU 1 Loser
      if (losers.length === 1 && winners.length >= 1) {
        // 🤖 Bots: ist der Verlierer ein Bot, ändert sich für niemanden etwas;
        // Bots unter den Siegern bekommen nichts (nur Menschen teilen den Pot).
        if (isBotProfile(losers[0].profile_id)) return;
        const humanWinners = winners.filter((w) => !isBotProfile(w.profile_id));
        if (!humanWinners.length) return;
        winners.splice(0, winners.length, ...humanWinners);

        const L = losers[0];
        const LState = stateByProfile.get(L.profile_id);
        if (!LState) return;

        // ⚠️ WICHTIG: Für korrekte/faire Verteilung müssen ALLE Erwartungen
        // mit den Ratings "vor" diesem Match berechnet werden (sonst entstehen
        // komische Ergebnisse, weil der Loser-Rating schon angepasst wurde).
        const loserRatingBefore = LState.rating;
        const winnerRatingsBefore = new Map<string, number>();
        for (const w of winners) {
          const st = stateByProfile.get(w.profile_id);
          if (!st) return;
          winnerRatingsBefore.set(w.profile_id, st.rating);
        }

        // Erwartung des Losers gegen die Gruppe
        const eList = winners.map((w) =>
          expectedScore(loserRatingBefore, winnerRatingsBefore.get(w.profile_id)!)
        );

        const eL = eList.reduce((a, b) => a + b, 0) / winners.length;

        const kL = getK(LState);
        // In Elimination ist es in der Praxis am stabilsten, wenn wir hier KEINE
        // Provisional-Shield-Sonderfälle anwenden (sonst ist es nicht mehr zero-sum
        // und wirkt "komisch" bei 1 Loser + viele Sieger).
        const dL = kL * (0 - eL); // Score_L = 0
        const pot = -dL; // wird an Winners verteilt (>=0)

        // ✅ In diesem Elimination-Format sind alle Sieger gleichwertig (alle "Platz 1").
        // Deshalb verteilen wir den Pot bewusst GLEICHMÄSSIG auf alle Winners.
        // (Das verhindert "komische" unterschiedliche Gewinne, obwohl alle Sieger gleich sind.)
        const perWinner = pot / winners.length;

        // ✅ Jetzt erst die Rating-Änderungen gleichzeitig anwenden (keine Reihenfolge-Effekte)
        LState.rating = loserRatingBefore + dL;

        for (let idx = 0; idx < winners.length; idx++) {
          const w = winners[idx];
          const wState = stateByProfile.get(w.profile_id);
          if (!wState) continue;

          wState.rating = wState.rating + perWinner;
        }

        // Matches/Provisional count (1 Match pro Spieler) – 🤖 nur Menschen mit Elo-Wertung
        for (const p of [L, ...winners]) {
          const st = stateByProfile.get(p.profile_id);
          if (!st) continue;
          st.matches_played += 1;
          if (st.provisional_matches > 0) {
            st.provisional_matches -= 1;
          }
        }

        return;
      }
      // falls kein eindeutiger Loser: fallback auf Standard
    }

    // Standard: jeder gegen jeden
    // 🤖 Paare mit einem Bot zählen nicht; ein Mensch zählt das Match nur,
    // wenn er mindestens einen menschlichen Gegner hatte.
    const ratedProfiles = new Set<string>();
    for (let i = 0; i < players.length; i++) {
      for (let j = i + 1; j < players.length; j++) {
        const A = players[i];
        const B = players[j];
        if (isBotProfile(A.profile_id) || isBotProfile(B.profile_id)) continue;
        if (onlyVsWinner && A.position !== 1 && B.position !== 1) continue;
        ratedProfiles.add(A.profile_id);
        ratedProfiles.add(B.profile_id);

        const sA =
          A.position! < B.position!
            ? 1
            : A.position! > B.position!
            ? 0
            : 0.5;
        const sB = 1 - sA;

        const sAState = stateByProfile.get(A.profile_id);
        const sBState = stateByProfile.get(B.profile_id);
        if (!sAState || !sBState) continue;

        const kA = getK(sAState);
        const kB = getK(sBState);

        const eA = expectedScore(sAState.rating, sBState.rating);
        const eB = expectedScore(sBState.rating, sAState.rating);

        // 🛡️ Provisional-Schutz: gegen Provisional zählt das Duell nur 50 %
        const wA = sBState.provisional_matches > 0 ? 0.5 : 1.0;
        const wB = sAState.provisional_matches > 0 ? 0.5 : 1.0;

        if (wA < 1) {
          sAState.shielded = true;
          shieldedThisRound[A.profile_id] = true;
        }
        if (wB < 1) {
          sBState.shielded = true;
          shieldedThisRound[B.profile_id] = true;
        }

        sAState.rating = sAState.rating + wA * kA * (sA - eA);
        sBState.rating = sBState.rating + wB * kB * (sB - eB);
      }
    }

    // Matches/Provisional count (1 Match pro Spieler)
    for (const p of players) {
      if (!ratedProfiles.has(p.profile_id)) continue; // 🤖 nur gegen Bots gespielt → zählt nicht
      const st = stateByProfile.get(p.profile_id);
      if (!st) continue;
      st.matches_played += 1;
      if (st.provisional_matches > 0) {
        st.provisional_matches -= 1;
      }
    }
  }

  // 5) Elo in Rundenreihenfolge simulieren
  const matchesByRound = new Map<string, string[]>();
  for (const m of matches ?? []) {
    const arr = matchesByRound.get(m.round_id) ?? [];
    arr.push(m.id);
    matchesByRound.set(m.round_id, arr);
  }

  let lastRoundShieldedByProfile: Record<string, boolean> = {};
for (const r of rounds ?? []) {
  const shieldedThisRound: Record<string, boolean> = {}; // ✅ reset pro Runde

  const roundFormatLower = String((r as any)?.format ?? tournamentFormat ?? "").toLowerCase();
  // 🚫 DYP zählt nie für die Elo
  if (!eloAllowedInFormat(roundFormatLower) || !eloAllowedInFormat(tournamentFormat)) continue;

  const mids = matchesByRound.get(r.id) ?? [];
  for (const mid of mids) {
    const mpl = mpByMatch.get(mid) ?? [];
    applyMatchElo(mpl, shieldedThisRound, roundFormatLower); // ✅ Map + Format übergeben
  }

  // ✅ merken: das ist immer die zuletzt verarbeitete (höchste) finished Runde
  lastRoundShieldedByProfile = shieldedThisRound;
}

  // 5b) 🏆 Elo im Finale (Nutzer 2026-12-15): jedes echte Finale-Spiel = Duell wie in der Vorrunde, nach der letzten
  //     Vorrunde, in Spielreihenfolge. Kampflos/abwesend zählt nie, Vorsprung/Startpunkte/Bonus sind keine Spiele.
  //     Schalter „Elo im Finale“ (final_stages.elo_enabled, Standard an). Finale abbrechen/↩️ → hier einfach neu rechnen.
  let finaleGamesRated = 0;
  if (eloAllowedInFormat(tournamentFormat)) {
    let fin: Awaited<ReturnType<typeof loadFinaleGamesForElo>>;
    try {
      fin = await loadFinaleGamesForElo(sb, String(t.id));
    } catch (e: any) {
      return json({ error: String(e?.message ?? e) }, 500); // lieber nichts buchen als Finale-Elo fälschlich zurücknehmen
    }
    const missing = Array.from(new Set(fin.games.flatMap((g) => g.players.map((p) => p.playerId)))).filter(
      (id) => !profileIdByPlayerId.has(id)
    );
    if (missing.length) {
      const { data: more, error: moreErr } = await sb.from("players").select("id, profile_id").in("id", missing);
      if (moreErr) return json({ error: moreErr.message ?? "Fehler beim Laden der Finalisten" }, 500);
      for (const p of more ?? []) if (p.profile_id) profileIdByPlayerId.set(p.id, p.profile_id);
    }
    const shieldedFinale: Record<string, boolean> = {};
    for (const g of fin.games) {
      const list: MPItem[] = [];
      for (const p of g.players) {
        const profId = profileIdByPlayerId.get(p.playerId);
        if (profId) list.push({ profile_id: profId, position: p.position });
      }
      applyMatchElo(list, shieldedFinale, FINALE_FORMAT, g.winnerOnly);
      finaleGamesRated++;
    }
  }

  // 5c) 👑 altes Super-Finale (finales/final_games) – nur Turniere ab 15.12.2026 (lib/finaleRule; ältere hatten +8 direkt
  //     ins Profil und bleiben so): jedes Spiel = Sieger schlägt jeden anderen Finalisten, die anderen untereinander nichts.
  //     Schalter = tournaments.superfinal_elo_enabled.
  if (eloAllowedInFormat(tournamentFormat)) {
    const { data: tx } = await sb.from("tournaments").select("created_at, superfinal_elo_enabled").eq("id", t.id).maybeSingle();
    if (tx && usesFinaleStanding((tx as any).created_at) && (tx as any).superfinal_elo_enabled) {
      const { data: fin, error: finErr } = await sb
        .from("finales")
        .select("id")
        .eq("tournament_id", t.id)
        .order("created_at", { ascending: false })
        .limit(1);
      if (finErr) return json({ error: finErr.message ?? "Fehler beim Laden des Super-Finales" }, 500);
      const finalId = fin?.[0]?.id ?? null;
      if (finalId) {
        const [{ data: fps, error: fpErr }, { data: fgs, error: fgErr }] = await Promise.all([
          sb.from("final_players").select("player_id").eq("final_id", finalId),
          sb.from("final_games").select("game_number, winner_player_id").eq("final_id", finalId).order("game_number", { ascending: true }),
        ]);
        if (fpErr || fgErr) return json({ error: (fpErr ?? fgErr)?.message ?? "Fehler beim Laden der Super-Finale-Spiele" }, 500);
        const sfPlayerIds = (fps ?? []).map((p: any) => String(p.player_id));
        const missingSf = sfPlayerIds.filter((id) => !profileIdByPlayerId.has(id));
        if (missingSf.length) {
          const { data: more, error: moreErr } = await sb.from("players").select("id, profile_id").in("id", missingSf);
          if (moreErr) return json({ error: moreErr.message ?? "Fehler beim Laden der Finalisten" }, 500);
          for (const p of more ?? []) if (p.profile_id) profileIdByPlayerId.set(p.id, p.profile_id);
        }
        const shieldedSf: Record<string, boolean> = {};
        for (const g of fgs ?? []) {
          const winner = String((g as any).winner_player_id ?? "");
          if (!winner || !sfPlayerIds.includes(winner)) continue;
          const list: MPItem[] = [];
          for (const pid of sfPlayerIds) {
            const profId = profileIdByPlayerId.get(pid);
            if (profId) list.push({ profile_id: profId, position: pid === winner ? 1 : 2 });
          }
          applyMatchElo(list, shieldedSf, FINALE_FORMAT, true);
          finaleGamesRated++;
        }
      }
    }
  }

  // 6) Profile aktualisieren – 🏦 Buchungsprinzip: nur der Unterschied zum bisher Gebuchten kommt ins Profil
  //    (lib/eloBooking.ts → DB-Funktion elo_book). Gleichzeitige Turniere überschreiben sich so nicht mehr.
  const booking: Record<string, number> = {};
  const appliedBefore = await loadApplied(sb, String(t.id)); // 📈 für „letzte Änderung“
  try {
    for (const [profileId, st] of Array.from(stateByProfile.entries())) {
      if (isBotProfile(profileId)) continue; // 🤖 Bot-Elo bleibt fest
      const status: BookStatus = await bookElo(sb, String(t.id), profileId, {
        rating: st.rating,
        matches: st.matches_played,
        provisional: st.provisional_matches,
      });
      booking[status] = (booking[status] ?? 0) + 1;
    }
  } catch (e: any) {
    return json({ error: String(e?.message ?? e), booking }, 500);
  }

  // 📈 „Elo-Änderung des letzten Matches“ je Profil speichern (Ergebnis = Endstand − Startwert dieses Turniers)
  {
    const startOf = new Map(trRows.map((r: any) => [String(r.profile_id), Number(r.rating_before)]));
    const results = new Map<string, number>();
    for (const [profileId, st] of Array.from(stateByProfile.entries())) {
      if (isBotProfile(profileId)) continue;
      const start = startOf.get(String(profileId));
      if (start != null && Number.isFinite(start)) results.set(String(profileId), st.rating - start);
    }
    await writeLastDeltas(sb, String(t.id), appliedBefore, results);
  }

  return json({
    ok: true,
    message: "Elo für dieses Turnier wurde neu berechnet.",
    finaleGames: finaleGamesRated, // 🏆 so viele Finale-Spiele zählten mit
    booking, // 🏦 z. B. { booked: 8 } – "fallback" = SQL noch nicht ausgeführt
    shieldedByProfile: lastRoundShieldedByProfile, // ✅ nur letzte Runde
  });
}
