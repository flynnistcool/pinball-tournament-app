// 🕐 Round the Pinball: Spieler kommt später dazu (Nutzer 2026-12-02)
// POST { code, playerId, mode?, present?, apply? }
//   K = Flipper je Spieler und Runde der Startreihenfolge (4 Spieler/8 Flipper → 2; weniger Flipper als Spieler → 1)
//   mode "newMachine" (Variante 2, während/direkt nach der ersten Runde = Durchgang 1..K):
//        K neue Flipper kommen dazu, niemand pausiert. Der Neue verpasst so viele Flipper, wie Durchgänge
//        schon gespielt sind. +K Durchgänge.
//        present false → er ist sofort "kommt später" (2a), present true → spielt sofort mit (2b).
//   mode "latecomer" (Standard, Variante 3): ab dem nächsten Durchgang je Runde bis zu K Flipper, andere
//        pausieren reihum (jeder höchstens K-mal, möglichst gleichmäßig), am Ende bis zu K Extra-Durchgänge.
//        Verpasste Flipper = endgültig "nicht angetreten".
//   apply fehlt/false → nur Vorschau, nichts wird geschrieben; apply true → ausführen
// Der Spieler muss vorher normal zum Turnier hinzugefügt sein und darf noch keine Flipper-Plätze haben.
// Logik: lib/rotationLatecomer.ts. Braucht supabase_match_players_absent.sql.

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllIn } from "@/lib/supabaseChunks";
import {
  rotationActiveMap,
  rotationBlocksFrom,
  rotationLevelState,
  rotationOpenBlock,
  rotationProgress,
  rotationWaveMap,
  type TurnPlayer,
} from "@/lib/rotationTurn";
import { newMachineOrders, orderAfterLatecomer, perStageOf, planLatecomer, type LcPick } from "@/lib/rotationLatecomer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

type Mp = { match_id: string; player_id: string; start_position: number | null; score: number | null; absent: boolean | null };
// absent_final: endgültig verpasst (nicht "kommt später") → "✅ ist da" gibt den Platz nicht wieder frei
type Row = { match_id: string; player_id: string; position: null; start_position: number; team: null; absent: boolean; absent_final: boolean };

const newId = (j: number) => `__new_machine_${j}__`;

function fail(error: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ ok: false, error, ...(extra ?? {}) }, { status });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const code = String(body?.code ?? "").trim().toUpperCase();
  const playerId = String(body?.playerId ?? "").trim();
  const apply = body?.apply === true;
  const mode: "latecomer" | "newMachine" = body?.mode === "newMachine" ? "newMachine" : "latecomer";
  const present = body?.present !== false;
  if (!code || !playerId) return fail("code/playerId fehlt", 400);
  const sb = supabaseAdmin();

  // ── Laden ──
  const { data: t, error: tErr } = await sb.from("tournaments").select("id, format, status").eq("code", code).maybeSingle();
  if (tErr) return fail(tErr.message, 500);
  if (!t) return fail("Turnier nicht gefunden", 404);
  const tr = t as { id: string; format: string | null; status: string | null };
  if (tr.format !== "rotation") return fail("Nur bei Round the Pinball", 400);
  if (tr.status === "finished") return fail("Turnier ist beendet", 400);

  const { data: playersRaw, error: plErr } = await sb.from("players").select("id, name, profile_id").eq("tournament_id", tr.id);
  if (plErr) return fail(plErr.message, 500);
  const players = (playersRaw ?? []) as { id: string; name: string | null; profile_id: string | null }[];
  const nameOf = new Map(players.map((p) => [String(p.id), String(p.name ?? "?")]));
  const me = players.find((p) => String(p.id) === playerId);
  if (!me) return fail("Spieler ist nicht im Turnier", 404);

  const { data: roundsRaw, error: rErr } = await sb
    .from("rounds")
    .select("id, created_at, number, elo_enabled")
    .eq("tournament_id", tr.id);
  if (rErr) return fail(rErr.message, 500);
  const rounds = (roundsRaw ?? []) as { id: string; created_at: string | null; number: number | null; elo_enabled: boolean | null }[];
  const roundIds = rounds.map((r) => String(r.id));
  if (!roundIds.length) return fail("Noch keine Flipper-Runden – Spieler einfach normal mitspielen lassen", 400);
  const { data: matchesRaw, error: mErr } = await fetchAllIn<{ id: string; round_id: string | null; machine_id: string | null }>(roundIds, (chunk) =>
    sb.from("matches").select("id, round_id, machine_id").in("round_id", chunk).order("id")
  );
  if (mErr) return fail(mErr.message, 500);
  const matches = (matchesRaw ?? []) as { id: string; round_id: string | null; machine_id: string | null }[];
  const matchIds = matches.map((m) => String(m.id));
  const { data: mpsRaw, error: mpErr } = matchIds.length
    ? await fetchAllIn<Mp>(matchIds, (chunk) =>
        sb.from("match_players").select("match_id, player_id, start_position, score, absent").in("match_id", chunk).order("match_id").order("player_id")
      )
    : { data: [] as Mp[], error: null };
  if (mpErr) {
    const hint = /absent/.test(mpErr.message) ? " (SQL supabase_match_players_absent.sql noch nicht ausgeführt?)" : "";
    return fail(mpErr.message + hint, 500);
  }
  const mps = (mpsRaw ?? []) as Mp[];
  if (mps.some((x) => String(x.player_id) === playerId)) {
    return fail("Spieler ist schon eingeplant (hat Flipper-Plätze) – dafür gibt es 🕐 kommt später / ✅ ist da", 400);
  }

  // ── laufenden Block finden (nachgelegte Runden = eigener Block) ──
  const done = (x: Mp) => x.absent === true || (x.score != null && Number.isFinite(Number(x.score)));
  const blocks = rotationBlocksFrom(rounds, matches);
  const blockIds = rotationOpenBlock(matchIds, mps as TurnPlayer[], blocks);
  if (!blockIds.length) return fail("Alle Durchgänge sind fertig – Nachzügler kann erst in neuen Runden mitspielen", 400);
  const blockSet = new Set(blockIds);
  const blockMps = mps.filter((x) => blockSet.has(String(x.match_id)));
  const blockPlayers = Array.from(new Set(blockMps.map((x) => String(x.player_id))));
  const M = blockIds.length;
  const P = blockPlayers.length;
  const K = perStageOf(M, P);

  // ── sortierte Startreihenfolgen ──
  const sortedOf = new Map<string, Mp[]>();
  for (const id of matchIds) sortedOf.set(id, []);
  for (const x of mps) sortedOf.get(String(x.match_id))?.push(x);
  sortedOf.forEach((list) => list.sort((a, b) => Number(a.start_position ?? 9999) - Number(b.start_position ?? 9999)));
  const ordersForPlan = blockIds.map((id) => ({
    matchId: id,
    slots: (sortedOf.get(id) ?? []).map((x) => ({ player_id: String(x.player_id), done: done(x) })),
  }));

  const { level, wave } = rotationLevelState(blockIds, blockMps);
  const before = rotationProgress(matchIds, mps as TurnPlayer[], undefined, blocks);

  // ── ➕ Variante 2: K neue Flipper (nur in/direkt nach der ersten Runde der Startreihenfolge) ──
  let missedNew = 0; // so viele Durchgänge der ersten Runde sind schon gespielt → verpasst er
  let newMachines: { id: string; name: string }[] = [];
  if (mode === "newMachine") {
    const startedLater = blockIds.some((id) =>
      (sortedOf.get(id) ?? []).some((x, i) => i >= 1 && x.absent !== true && x.score != null)
    );
    if (level === 0) missedNew = wave;
    else if (level === 1 && wave === 0 && !startedLater) missedNew = K;
    else {
      return fail(
        `➕ Neue Flipper gehen nur während bzw. direkt nach der ersten Runde (Durchgang 1–${K}). Jetzt bitte als Nachzügler einplanen.`,
        400,
        { fallback: true }
      );
    }
    if (M > P && M % P !== 0) {
      return fail("Die Flipperzahl ist kein Vielfaches der Spielerzahl – hier geht nur der Nachzügler.", 400, { fallback: true });
    }
    // K freie Flipper: aktiv, im laufenden Block nicht dabei – zuerst solche, die im Turnier noch gar nicht liefen
    const { data: machRaw, error: machErr } = await sb.from("machines").select("id, name, active").eq("tournament_id", tr.id);
    if (machErr) return fail(machErr.message, 500);
    const allMach = (machRaw ?? []) as { id: string; name: string | null; active: boolean | null }[];
    const byId = new Map(allMach.map((m) => [String(m.id), m]));
    const nameKey = (m: { id: string; name: string | null } | undefined) =>
      String(m?.name ?? "").trim().toLowerCase() || `id:${String(m?.id ?? "")}`;
    const nameOfMatch = (m: { machine_id: string | null }) => nameKey(byId.get(String(m.machine_id ?? "")));
    const inBlock = new Set(matches.filter((m) => blockSet.has(String(m.id))).map(nameOfMatch));
    const inTournament = new Set(matches.map(nameOfMatch));
    const seen = new Set<string>();
    const free = allMach
      .filter((m) => m.active && !inBlock.has(nameKey(m)))
      .filter((m) => (seen.has(nameKey(m)) ? false : (seen.add(nameKey(m)), true)));
    const shuffled = free
      .map((m) => ({ m, r: Math.random() + (inTournament.has(nameKey(m)) ? 1 : 0) }))
      .sort((a, b) => a.r - b.r)
      .map((x) => x.m);
    if (shuffled.length < K) {
      return fail(
        `Für einen glatten Einstieg braucht es ${K} freie${K === 1 ? "n" : ""} Flipper, frei ${shuffled.length === 1 ? "ist" : "sind"} nur ${shuffled.length}.`,
        400,
        { fallback: true, noFree: true, needed: K, free: shuffled.length }
      );
    }
    newMachines = shuffled.slice(0, K).map((m) => ({ id: String(m.id), name: String(m.name ?? "Flipper") }));
  }

  // ── planen ──
  const plan =
    mode === "newMachine"
      ? planLatecomer({ orders: ordersForPlan, startLevel: 1, perStage: K, latecomerId: playerId })
      : planLatecomer({
          orders: ordersForPlan,
          // läuft die Runde schon in einer späteren Welle, steigt er erst in der nächsten Runde ein
          startLevel: wave > 0 ? level + 1 : level,
          perStage: K,
          blocked: rotationActiveMap(blockIds, blockMps), // wer gerade dran ist, bleibt dran
          latecomerId: playerId,
        });
  const pickOf = new Map<string, LcPick>(plan.picks.map((p) => [p.matchId, p]));
  if (mode === "newMachine" && M - plan.picks.length > K) {
    return fail("Mit neuen Flippern geht es hier nicht glatt auf – bitte als Nachzügler einplanen.", 400, { fallback: true });
  }

  // ── Schreibplan (start_position: L übernimmt die von X, X bekommt max+1; sonst L am Ende) ──
  // Nachzügler: übrige Flipper = endgültig nicht angetreten. Neue Flipper: dort spielt er am Ende mit.
  // 2a (kommt später): alle seine Plätze zunächst nicht angetreten – "✅ ist da" gibt sie wieder frei.
  const lateAbsent = mode === "newMachine" && !present;
  const inserts: Row[] = [];
  const moves: { match_id: string; player_id: string; start_position: number }[] = [];
  for (const id of matchIds) {
    const list = sortedOf.get(id) ?? [];
    const maxSp = list.reduce((m, x) => Math.max(m, Number(x.start_position ?? 0)), 0);
    const pick = pickOf.get(id);
    if (pick) {
      const sp = Number(list[pick.level]?.start_position ?? pick.level + 1);
      moves.push({ match_id: id, player_id: pick.displacedId, start_position: maxSp + 1 });
      inserts.push({ match_id: id, player_id: playerId, position: null, start_position: sp, team: null, absent: lateAbsent, absent_final: false });
    } else {
      const plays = mode === "newMachine" && blockSet.has(id);
      inserts.push({
        match_id: id,
        player_id: playerId,
        position: null,
        start_position: maxSp + 1,
        team: null,
        absent: !plays || lateAbsent,
        absent_final: !plays,
      });
    }
  }
  // neue Flipper: die Verschobenen spielen dort genau in der Runde, in der sie ihren Platz abgegeben haben
  const newRows: Row[] = [];
  if (mode === "newMachine") {
    const newOrders = blockIds.map((id) =>
      orderAfterLatecomer((sortedOf.get(id) ?? []).map((x) => String(x.player_id)), playerId, pickOf.get(id))
    );
    newMachineOrders(newOrders, blockPlayers, playerId, K).forEach((order, j) =>
      order.forEach((pid, i) => {
        const missed = pid === playerId && i === 0 && j < missedNew;
        newRows.push({
          match_id: newId(j),
          player_id: pid,
          position: null,
          start_position: i + 1,
          team: null,
          absent: missed || (pid === playerId && lateAbsent),
          absent_final: missed,
        });
      })
    );
  }

  // ── Vorschau: Durchgänge vorher/nachher ──
  const moveKey = new Map(moves.map((m) => [m.match_id + "|" + m.player_id, m.start_position]));
  const after: TurnPlayer[] = [
    ...mps.map((x) => {
      const sp = moveKey.get(String(x.match_id) + "|" + String(x.player_id));
      return sp != null ? { ...x, start_position: sp } : x;
    }),
    ...[...inserts, ...newRows].map((x) => ({
      match_id: x.match_id,
      player_id: x.player_id,
      start_position: x.start_position,
      score: null,
      // für die Vorschau "als wäre er da" (bei 2a wird er erst später freigegeben)
      absent: x.absent_final,
    })),
  ];
  const newIds = newMachines.map((_, j) => newId(j));
  const afterIds = [...matchIds, ...newIds];
  const blockKey = blocks?.[blockIds[0]];
  const afterBlocks = blocks && newIds.length ? { ...blocks, ...Object.fromEntries(newIds.map((id) => [id, blockKey ?? ""])) } : blocks;
  const afterProgress = rotationProgress(afterIds, after, undefined, afterBlocks);
  if (mode === "newMachine" && afterProgress.total - before.total > K) {
    return fail("Mit neuen Flippern geht es hier nicht glatt auf – bitte als Nachzügler einplanen.", 400, { fallback: true });
  }
  const waveMap = rotationWaveMap(afterIds, after, undefined, afterBlocks);
  const myWaves = after
    .filter((x) => String(x.player_id) === playerId && x.absent !== true)
    .map((x) => waveMap.get(String(x.match_id) + "|" + playerId))
    .filter((n): n is number => n != null)
    .sort((a, b) => a - b);
  const pausedCount = new Map<string, number>();
  if (mode === "latecomer") plan.picks.forEach((p) => pausedCount.set(p.displacedId, (pausedCount.get(p.displacedId) ?? 0) + 1));
  const preview = {
    mode,
    present,
    name: nameOf.get(playerId) ?? "?",
    perStage: K,
    plays: myWaves.length,
    missed: afterIds.length - myWaves.length,
    firstWave: myWaves[0] ?? null,
    currentWave: before.current,
    totalBefore: before.total,
    totalAfter: afterProgress.total,
    paused: Array.from(pausedCount.entries()).map(([pid, n]) => (nameOf.get(pid) ?? "?") + (n > 1 ? ` (${n}×)` : "")),
    machineNames: newMachines.map((m) => m.name),
  };
  if (!apply) return NextResponse.json({ ok: true, preview });

  // ── Ausführen ──
  // Elo-Startwert (sonst bricht recalc-elo ab)
  if (me.profile_id) {
    const { data: trHave } = await sb
      .from("tournament_ratings")
      .select("profile_id")
      .eq("tournament_id", tr.id)
      .eq("profile_id", me.profile_id)
      .maybeSingle();
    if (!trHave) {
      const { data: prof } = await sb.from("profiles").select("id, rating, provisional_matches, matches_played").eq("id", me.profile_id).maybeSingle();
      if (prof) {
        const p = prof as { id: string; rating: number | null; provisional_matches: number | null; matches_played: number | null };
        const { error } = await sb.from("tournament_ratings").insert({
          tournament_id: tr.id,
          profile_id: p.id,
          rating_before: p.rating,
          provisional_before: p.provisional_matches,
          matches_before: p.matches_played,
        });
        if (error) return fail("Elo-Startwert: " + error.message, 500);
      }
    }
  }
  // ➕ neue Flipper: Runden im SELBEN Block anlegen (gleiches created_at, sonst zählen sie als nachgelegte Runden)
  if (newMachines.length) {
    const blockRound = matches.find((m) => blockSet.has(String(m.id)))?.round_id;
    const ref = rounds.find((r) => String(r.id) === String(blockRound ?? ""));
    let nextNumber = rounds.reduce((m, r) => Math.max(m, Number(r.number ?? 0)), 0) + 1;
    for (let j = 0; j < newMachines.length; j++) {
      const { data: nr, error: nrErr } = await sb
        .from("rounds")
        .insert({
          tournament_id: tr.id,
          format: "rotation",
          number: nextNumber++,
          status: "open",
          elo_enabled: ref?.elo_enabled ?? true,
          ...(ref?.created_at ? { created_at: ref.created_at } : {}),
        })
        .select("id")
        .single();
      if (nrErr || !nr) return fail("Runde für den neuen Flipper: " + (nrErr?.message ?? "Fehler"), 500);
      const { data: nm, error: nmErr } = await sb
        .from("matches")
        .insert({ round_id: (nr as { id: string }).id, machine_id: newMachines[j].id, status: "open", game_number: 1 })
        .select("id")
        .single();
      if (nmErr || !nm) return fail("Match für den neuen Flipper: " + (nmErr?.message ?? "Fehler"), 500);
      const realId = String((nm as { id: string }).id);
      newRows.forEach((r) => {
        if (r.match_id === newId(j)) r.match_id = realId;
      });
    }
  }
  // zuerst die Verschobenen ans Ende, dann den Neuen eintragen
  for (const m of moves) {
    const { error } = await sb
      .from("match_players")
      .update({ start_position: m.start_position })
      .eq("match_id", m.match_id)
      .eq("player_id", m.player_id);
    if (error) return fail(error.message, 500);
  }
  const allRows = [...inserts, ...newRows];
  if (allRows.length) {
    const { error } = await sb.from("match_players").insert(allRows);
    if (error) return fail(error.message, 500);
  }
  return NextResponse.json({ ok: true, applied: true, preview });
}
