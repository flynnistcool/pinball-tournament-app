// 🏆 Super-Finale starten
// POST { code, preview?, targetPoints?: 4|5, chosenIds?: string[] }
//   preview true → nur Finalisten zeigen (nichts wird geschrieben)
//   Finalisten = Top 4 wie die Tabelle (Punkte → Siege) + Direktvergleich (lib/finalSeeding.ts);
//   nicht entscheidbarer Gleichstand an der Grenze → chosenIds (Admin wählt nach Stechen) nötig.
//   Startpunkte wie bisher nach Punkten (3/2/1/0, gleiche Punkte = gleiche Startpunkte).

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { getStartPointsForSeed } from "@/lib/finals";
import { computeFinalSeeding, type SeedRow } from "@/lib/finalSeeding";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const FINAL_SIZE = 4;

function fail(error: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ ok: false, error, ...(extra ?? {}) }, { status });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const code = String(body.code ?? "").trim().toUpperCase();
  if (!code) return fail("Code fehlt", 400);
  const preview = body.preview === true;
  const targetPoints = Number(body.targetPoints) === 5 ? 5 : 4; // 🏁 Race to 4 (Standard) oder 5
  const chosenIds: string[] = Array.isArray(body.chosenIds) ? body.chosenIds.map((x: unknown) => String(x)) : [];

  const sb = supabaseAdmin();

  const { data: t } = await sb
    .from("tournaments")
    .select("id")
    .eq("code", code)
    .single();

  if (!t) return fail("Turnier nicht gefunden", 404);

  // Spieler + Match-Resultate holen für Seed-Berechnung
  const { data: players } = await sb
    .from("players")
    .select("id, name, active")
    .eq("tournament_id", t.id)
    .order("created_at");

  if (!players || players.length === 0) return fail("Keine Spieler im Turnier", 400);

  // 🤖 Mit KI-Bots im Turnier gibt es kein Super-Finale
  {
    const { data: pl } = await sb.from("players").select("profile_id").eq("tournament_id", t.id);
    const profileIds = Array.from(new Set((pl ?? []).map((x: any) => x.profile_id).filter(Boolean)));
    const { data: botProfiles } = profileIds.length
      ? await sb.from("profiles").select("id").in("id", profileIds).eq("is_bot", true).limit(1)
      : { data: [] as any[] };
    if (botProfiles && botProfiles.length > 0) {
      return fail("🤖 Mit KI-Bots im Turnier gibt es kein Super-Finale.", 400);
    }
  }

  const { data: rows } = await sb
    .from("match_players")
    .select("player_id, position, match_id, matches!inner(rounds!inner(tournament_id, format))")
    .eq("matches.rounds.tournament_id", t.id);

  const seedRows: SeedRow[] = ((rows ?? []) as any[]).map((r) => ({
    player_id: String(r.player_id),
    match_id: String(r.match_id),
    position: r.position == null ? null : Number(r.position),
    format: r.matches?.rounds?.format ?? null,
  }));

  const active = (players as any[]).filter((p) => p.active).map((p) => ({ id: String(p.id), name: String(p.name ?? "") }));
  if (active.length < 2) return fail("Zu wenige aktive Spieler für ein Super-Finale", 400);

  const seeding = computeFinalSeeding(active, seedRows, FINAL_SIZE);
  const entryById = new Map(seeding.order.map((e) => [e.id, e]));
  const nameOf = (id: string) => entryById.get(id)?.name ?? "?";

  // Finalisten bestimmen (bei offenem Gleichstand nur mit gültiger Auswahl)
  let finalistIds: string[] | null = null;
  if (!seeding.tie) {
    finalistIds = seeding.order.slice(0, FINAL_SIZE).map((e) => e.id);
  } else {
    const cand = new Set(seeding.tie.candidates);
    const picked = Array.from(new Set(chosenIds)).filter((id) => cand.has(id));
    if (picked.length === seeding.tie.slots) {
      // Reihenfolge wie in der Tabelle beibehalten
      const keep = new Set([...seeding.sure, ...picked]);
      finalistIds = seeding.order.filter((e) => keep.has(e.id)).map((e) => e.id);
    }
  }

  const finalistsOut = (ids: string[]) =>
    ids.map((id) => {
      const e = entryById.get(id)!;
      return { player_id: id, name: e.name, seed: e.pointsRank, start_points: getStartPointsForSeed(e.pointsRank), points: e.points, wins: e.wins };
    });

  const tieOut = seeding.tie
    ? { slots: seeding.tie.slots, candidates: seeding.tie.candidates.map((id) => ({ id, name: nameOf(id) })) }
    : null;

  if (preview) {
    return NextResponse.json({
      ok: true,
      preview: true,
      sure: finalistsOut(seeding.tie ? seeding.sure : seeding.order.slice(0, FINAL_SIZE).map((e) => e.id)),
      tie: tieOut,
      notes: seeding.notes,
    });
  }

  if (!finalistIds) {
    return fail(
      `Gleichstand um Platz ${FINAL_SIZE}: bitte auswählen, wer ins Finale kommt (${seeding.tie!.slots} von ${seeding.tie!.candidates.length}).`,
      409,
      { tie: tieOut }
    );
  }

  // Prüfen, ob es schon ein Finale gibt
  const { data: existing } = await sb
    .from("finales")
    .select("id, status")
    .eq("tournament_id", t.id)
    .order("created_at", { ascending: false })
    .limit(1);

  if (existing && existing.length && existing[0].status === "open") {
    return fail("Es läuft bereits ein Super-Finale", 400);
  }

  // Finale anlegen
  const { data: final, error: fErr } = await sb
    .from("finales")
    .insert({
      tournament_id: t.id,
      target_points: targetPoints,
      status: "open",
    })
    .select("id, target_points")
    .single();

  if (fErr || !final) return fail(fErr?.message ?? "Finale konnte nicht angelegt werden", 500);

  // Finalspieler anlegen – Seed + Startpunkte nach Competition-Ranking der Punkte (bei Tie gleiche Startpunkte)
  const finalPlayers = finalistIds.map((id) => {
    const seed = entryById.get(id)!.pointsRank;
    const startPoints = getStartPointsForSeed(seed);
    return {
      final_id: final.id,
      player_id: id,
      seed,
      start_points: startPoints,
      points: startPoints,
    };
  });

  const { error: fpErr } = await sb.from("final_players").insert(finalPlayers);
  if (fpErr) return fail(fpErr.message ?? "Finalspieler konnten nicht angelegt werden", 500);

  return NextResponse.json({
    ok: true,
    final_id: final.id,
    target_points: final.target_points,
    finalists: finalPlayers,
    notes: seeding.notes,
  });
}
