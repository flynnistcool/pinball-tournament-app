// 🏆 Finale „Jeder gegen jeden“ starten (Finale-Optionen, Schritt 1)
// POST { code, preview?, kind?: 'round_robin'|'race'|'knockout', split: 'top4'|'top8'|'blocks4'|'half', roundTrip?: boolean,
//        targetPoints?: 4|5|7 (nur race), bestOf?: 3|5|7 + thirdPlace?: boolean + doubleElim?: boolean (nur knockout),
//        chosenIds?: string[], advantage?: { choose, order, start, rrStep, koLead } (⚖️ Vorteil aus der Vorrunde) }
//   kind 'race' = 👑 Super-Finale in 4er-Blöcken (je Block ein Rennen; „Feld halbieren“/Top 8 geht hier nicht)
//   kind 'knockout' = ⚔️ K.-o. 1 gegen 1 je Feld (Matches der 1. Runde werden gleich angelegt);
//   mit doubleElim → gespeichert als 'double_knockout' (Verliererrunde, Großes Finale mit 1 Spiel Vorsprung)
//   preview true → nur Felder zeigen (nichts wird geschrieben)
//   Reihenfolge = Vorrunden-Tabelle wie beim Super-Finale (lib/finalSeeding.ts: Punkte → Siege → Direktvergleich);
//   nicht entscheidbarer Gleichstand an der Grenze von Feld A → chosenIds (Admin wählt nach Stechen) nötig.

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { computeFinalSeeding, type SeedRow } from "@/lib/finalSeeding";
import { defaultAdvantage, normalizeAdvantage, planDuels, splitFields, type StageSplit } from "@/lib/finalStage";
import { autoAssignMachines, finaleMachines, loadStage, refreshStage } from "@/lib/finalStageServer";
import { postFinaleFeed } from "@/lib/finaleFeedServer";
import { withSternSync } from "@/lib/stern/tournamentHook"; // ⭐ Stern-Liste je Finale-Spiel (Flipper gewählt / Ergebnis)

export const dynamic = "force-dynamic";
export const revalidate = 0;

function fail(error: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ ok: false, error, ...(extra ?? {}) }, { status });
}

async function handlePost(req: Request) {
  const body = await req.json().catch(() => ({}));
  const code = String(body.code ?? "").trim().toUpperCase();
  if (!code) return fail("Code fehlt", 400);
  const preview = body.preview === true;
  const kind: "round_robin" | "race" | "knockout" =
    body.kind === "race" ? "race" : body.kind === "knockout" ? "knockout" : "round_robin";
  const split: StageSplit = body.split === "blocks4" || body.split === "half" || body.split === "top8" ? body.split : "top4";
  if (kind === "race" && (split === "half" || split === "top8"))
    return fail("Super-Finale: höchstens 4 an einem Flipper – bitte 4er-Blöcke wählen.", 400);
  const bestOf = [3, 5, 7].includes(Number(body.bestOf)) ? Number(body.bestOf) : 3;
  const doubleElim = kind === "knockout" && body.doubleElim === true;
  const thirdPlace = kind === "knockout" && !doubleElim && body.thirdPlace === true;
  const roundTrip = kind === "round_robin" && body.roundTrip === true;
  const targetPoints = [4, 5, 7].includes(Number(body.targetPoints)) ? Number(body.targetPoints) : 4;
  const chosenIds: string[] = Array.isArray(body.chosenIds) ? body.chosenIds.map((x: unknown) => String(x)) : [];
  // ⚖️ Vorteil aus der Vorrunde (fehlt er → Standard des Formats)
  const storedKind = doubleElim ? "double_knockout" : kind;
  const advantage = normalizeAdvantage(body.advantage, storedKind);
  const advIsDefault = JSON.stringify(advantage) === JSON.stringify(defaultAdvantage(storedKind));

  const sb = supabaseAdmin();

  const { data: t } = await sb.from("tournaments").select("id").eq("code", code).maybeSingle();
  if (!t) return fail("Turnier nicht gefunden", 404);
  const tid = String(t.id);

  const { data: players } = await sb
    .from("players")
    .select("id, name, active, profile_id")
    .eq("tournament_id", tid)
    .order("created_at");
  if (!players || players.length === 0) return fail("Keine Spieler im Turnier", 400);

  // 🤖 wie beim Super-Finale: mit KI-Bots kein Finale
  {
    const profileIds = Array.from(new Set((players as any[]).map((x) => x.profile_id).filter(Boolean)));
    const { data: botProfiles } = profileIds.length
      ? await sb.from("profiles").select("id").in("id", profileIds).eq("is_bot", true).limit(1)
      : { data: [] as any[] };
    if (botProfiles && botProfiles.length > 0) return fail("🤖 Mit KI-Bots im Turnier gibt es kein Finale.", 400);
  }

  const active = (players as any[]).filter((p) => p.active).map((p) => ({ id: String(p.id), name: String(p.name ?? "") }));
  if (active.length < 2) return fail("Zu wenige aktive Spieler für ein Finale", 400);

  const { data: rows } = await sb
    .from("match_players")
    .select("player_id, position, match_id, matches!inner(rounds!inner(tournament_id, format))")
    .eq("matches.rounds.tournament_id", tid);
  const seedRows: SeedRow[] = ((rows ?? []) as any[]).map((r) => ({
    player_id: String(r.player_id),
    match_id: String(r.match_id),
    position: r.position == null ? null : Number(r.position),
    format: r.matches?.rounds?.format ?? null,
  }));

  // Größe von Feld A (dort entscheidet ein Gleichstand, wer reinkommt)
  const sizeA = splitFields(active.map((p) => p.id), split)[0]?.ids.length ?? 0;
  if (sizeA < 2) return fail("Zu wenige Spieler für diese Aufteilung", 400);

  const seeding = computeFinalSeeding(active, seedRows, sizeA);
  const nameOf = new Map(seeding.order.map((e) => [e.id, e.name]));
  const tieOut = seeding.tie
    ? { slots: seeding.tie.slots, candidates: seeding.tie.candidates.map((id) => ({ id, name: nameOf.get(id) ?? "?" })) }
    : null;

  // Reihenfolge festlegen (bei Gleichstand an der Grenze nur mit gültiger Auswahl)
  let ordered: string[] | null = null;
  if (!seeding.tie) {
    ordered = seeding.order.map((e) => e.id);
  } else {
    const cand = new Set(seeding.tie.candidates);
    const picked = Array.from(new Set(chosenIds)).filter((id) => cand.has(id));
    if (picked.length === seeding.tie.slots) {
      const inside = new Set([...seeding.sure, ...picked]);
      ordered = [
        ...seeding.order.filter((e) => inside.has(e.id)).map((e) => e.id),
        ...seeding.order.filter((e) => !inside.has(e.id)).map((e) => e.id),
      ];
    }
  }

  const fieldsFor = (ids: string[]) =>
    splitFields(ids, split).map((f) => ({
      field: f.field,
      players: f.ids.map((id) => ({ id, name: nameOf.get(id) ?? "?", qual_rank: ids.indexOf(id) + 1 })),
    }));

  if (preview) {
    const previewIds = ordered ?? seeding.order.map((e) => e.id);
    const fields = splitFields(previewIds, split);
    return NextResponse.json({
      ok: true,
      preview: true,
      fields: ordered ? fieldsFor(ordered) : null,
      duel_count: kind === "round_robin" ? planDuels(fields, roundTrip).length : 0,
      sure: seeding.sure.map((id) => ({ id, name: nameOf.get(id) ?? "?" })),
      tie: tieOut,
      notes: seeding.notes,
    });
  }

  if (!ordered) {
    return fail(
      `Gleichstand um Platz ${sizeA}: bitte auswählen, wer ins A-Feld kommt (${seeding.tie!.slots} von ${seeding.tie!.candidates.length}).`,
      409,
      { tie: tieOut }
    );
  }

  // Läuft schon ein Finale?
  const { data: sf } = await sb
    .from("finales")
    .select("id, status")
    .eq("tournament_id", tid)
    .order("created_at", { ascending: false })
    .limit(1);
  if (sf && sf.length && sf[0].status === "open") return fail("Es läuft bereits ein Super-Finale", 400);
  const existing = await loadStage(sb, tid).catch(() => null);
  if (existing) return fail("Es gibt schon ein Finale in diesem Turnier – erst abbrechen, dann neu starten.", 400);

  const fields = splitFields(ordered, split);
  const plan = kind === "round_robin" ? planDuels(fields, roundTrip) : [];

  const insertStage = (withAdv: boolean) =>
    sb
      .from("final_stages")
      .insert({
        tournament_id: tid,
        kind: storedKind,
        split,
        round_trip: roundTrip,
        status: "open",
        ...(kind === "race" ? { target_points: targetPoints } : {}),
        ...(kind === "knockout" ? { best_of: bestOf, third_place: thirdPlace } : {}),
        ...(withAdv ? { advantage } : {}),
      })
      .select("id")
      .single();
  let { data: stage, error: sErr } = await insertStage(true);
  if (sErr && /advantage/.test(sErr.message)) {
    // Spalte fehlt noch: mit Standard-Einstellung geht es auch ohne, sonst Hinweis auf die SQL-Datei
    if (!advIsDefault)
      return fail("Für ⚖️ Vorteil aus der Vorrunde fehlt noch die Datenbank-Ergänzung (supabase_final_stages_advantage.sql).", 500);
    ({ data: stage, error: sErr } = await insertStage(false));
  }
  if (sErr || !stage) {
    const msg = sErr?.message ?? "Finale konnte nicht angelegt werden";
    if (kind === "knockout" && /best_of|third_place/.test(msg))
      return fail("Für K.-o. fehlt noch die Datenbank-Ergänzung (supabase_final_stages_ko.sql).", 500);
    return fail(msg, 500);
  }
  const stageId = String(stage.id);

  const playerRows = fields.flatMap((f) =>
    f.ids.map((id) => ({ stage_id: stageId, player_id: id, field: f.field, qual_rank: ordered!.indexOf(id) + 1 }))
  );
  const { error: pErr } = await sb.from("final_stage_players").insert(playerRows);
  if (pErr) {
    await sb.from("final_stages").delete().eq("id", stageId);
    return fail(pErr.message, 500);
  }

  const duelRows = plan.map((d) => ({
    stage_id: stageId,
    field: d.field,
    leg: d.leg,
    round_no: d.roundNo,
    player_a: d.a,
    player_b: d.b,
  }));
  const { error: dErr } = duelRows.length ? await sb.from("final_duels").insert(duelRows) : { error: null };
  if (dErr) {
    await sb.from("final_stages").delete().eq("id", stageId); // Spieler/Duelle gehen per cascade mit
    return fail(dErr.message, 500);
  }

  // ⚔️ K.-o.: Matches der ersten Runde anlegen · 🎲 ausgeloste erste Flipper (K.-o./Super-Finale) · Status
  try {
    await refreshStage(sb, tid);
  } catch (e: any) {
    await sb.from("final_stages").delete().eq("id", stageId);
    return fail(e?.message ?? "Finale konnte nicht vorbereitet werden", 500);
  }

  // 🎲 Jeder gegen jeden: Flipper der ersten Runde zulosen (nicht, wenn der Vorrunden-Bessere wählt)
  if (kind === "round_robin") {
    const fresh = await loadStage(sb, tid).catch(() => null);
    if (fresh) await autoAssignMachines(sb, fresh, await finaleMachines(sb, tid, fresh)).catch(() => 0);
  }

  // 📣 Ticker: 🏆 Finale gestartet
  await postFinaleFeed(sb, tid, { start: true });

  return NextResponse.json({ ok: true, stage_id: stageId, fields: fieldsFor(ordered), duel_count: plan.length, notes: seeding.notes });
}

// ⭐ nach jeder Finale-Aktion: Stern-Listen abgleichen (Flipper gewählt → Liste anlegen, Ergebnis → abschließen)
export const POST = withSternSync(handlePost);
