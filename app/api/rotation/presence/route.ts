// 🕐 Round the Pinball: Spieler "kommt später" / "ist da" (Nutzer 2026-12-02)
// POST { code, playerId, present: false } → alle noch offenen Plätze des Spielers = "nicht angetreten" (absent),
//        die Durchgänge warten nicht auf ihn
// POST { code, playerId, present: true }  → Plätze ab der AKTUELLEN Stufe werden wieder freigegeben (er spielt ab jetzt mit),
//        alles davor bleibt "nicht angetreten" (zählt im Turnier als verloren – ohne Elo/Statistik)
// GET  ?code=…                            → { ok, away: playerId[] } (wer ist gerade "kommt später")
// Schreiben nur Admin (POST lässt die Middleware für Zuschauer nicht durch). Braucht supabase_match_players_absent.sql.

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllIn } from "@/lib/supabaseChunks";
import { rotationBlocksFrom, rotationLevelState, rotationOpenBlock, rotationSlotIndex, type TurnPlayer } from "@/lib/rotationTurn";
import { loadStage, refreshStage } from "@/lib/finalStageServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

type Sb = ReturnType<typeof supabaseAdmin>;
type Mp = {
  match_id: string;
  player_id: string;
  start_position: number | null;
  score: number | null;
  absent: boolean | null;
  /** endgültig verpasst (Nachzügler) – wird von "ist da" nicht wieder freigegeben */
  absent_final: boolean | null;
};

async function loadRotation(sb: Sb, code: string) {
  const { data: t, error } = await sb.from("tournaments").select("id, format, status").eq("code", code).maybeSingle();
  if (error) return { error: error.message, status: 500 } as const;
  if (!t) return { error: "Turnier nicht gefunden", status: 404 } as const;
  const tr = t as { id: string; format: string | null; status: string | null };
  if (tr.format !== "rotation") return { error: "Nur bei Round the Pinball", status: 400 } as const;
  const { data: rounds } = await sb.from("rounds").select("id, created_at").eq("tournament_id", tr.id);
  const roundIds = ((rounds ?? []) as { id: string }[]).map((r) => String(r.id));
  const { data: matches } = roundIds.length
    ? await fetchAllIn<{ id: string; round_id: string | null }>(roundIds, (chunk) =>
        sb.from("matches").select("id, round_id").in("round_id", chunk).order("id")
      )
    : { data: [] as { id: string; round_id: string | null }[] };
  const matchIds = (matches ?? []).map((m) => String(m.id));
  const { data: mps, error: mpErr } = matchIds.length
    ? await fetchAllIn<Mp>(matchIds, (chunk) =>
        sb.from("match_players").select("match_id, player_id, start_position, score, absent, absent_final").in("match_id", chunk).order("match_id").order("player_id")
      )
    : { data: [] as Mp[], error: null };
  if (mpErr) {
    const hint = /absent/.test(mpErr.message) ? " (SQL supabase_match_players_absent.sql noch nicht ausgeführt?)" : "";
    return { error: mpErr.message + hint, status: 500 } as const;
  }
  const all = (mps ?? []) as Mp[];
  // laufender Block (nachgelegte Runden = eigener Block) – Stufen/Wellen nur dort rechnen
  const blocks = rotationBlocksFrom((rounds ?? []) as { id: string; created_at: string | null }[], matches ?? []);
  const blockIds = rotationOpenBlock(matchIds, all as TurnPlayer[], blocks);
  const blockSet = new Set(blockIds);
  return { t: tr, matchIds, mps: all, blockIds, blockMps: all.filter((x) => blockSet.has(String(x.match_id))) } as const;
}

/** Spieler, die gerade "kommt später" sind: haben einen nicht-angetretenen Platz ab der aktuellen Stufe */
function awayPlayers(matchIds: string[], mps: Mp[]): string[] {
  if (!matchIds.length) return [];
  const level = rotationLevelState(matchIds, mps).level;
  const idx = rotationSlotIndex(matchIds, mps);
  const out = new Set<string>();
  for (const r of mps) {
    if (r.absent !== true || r.absent_final === true) continue;
    const i = idx.get(String(r.match_id) + "|" + String(r.player_id)) ?? -1;
    if (level === -1 || i >= level) out.add(String(r.player_id));
  }
  return Array.from(out);
}

/**
 * Nach dem Pausieren: in den betroffenen Flippern Plätze nach Score vergeben, wenn alle, die nicht
 * "nicht angetreten" sind, schon einen Score haben (wie autoAssignPositionsByScore im Admin).
 * Gleichstand oder schon gesetzte Plätze → nichts anfassen. Danach Match/Runde wie set-position abschließen.
 */
async function placeCompletedMatches(sb: Sb, matchIds: string[], absentPlayerId: string): Promise<number> {
  if (!matchIds.length) return 0;
  const { data: rows } = await sb
    .from("match_players")
    .select("match_id, player_id, score, position, absent")
    .in("match_id", matchIds);
  const all = (rows ?? []) as { match_id: string; player_id: string; score: number | null; position: number | null; absent: boolean | null }[];
  const roundsToCheck = new Set<string>();
  let placed = 0;
  for (const mid of matchIds) {
    const inMatch = all.filter((x) => String(x.match_id) === mid);
    const playing = inMatch.filter((x) => x.absent !== true && String(x.player_id) !== absentPlayerId);
    if (!playing.length) continue;
    if (!playing.every((x) => typeof x.score === "number" && Number.isFinite(x.score))) continue;
    if (playing.some((x) => x.position != null)) continue;
    const scores = playing.map((x) => Number(x.score));
    if (new Set(scores).size !== scores.length) continue; // Gleichstand → Admin entscheidet
    const sorted = [...playing].sort((a, b) => Number(b.score) - Number(a.score));
    for (let i = 0; i < sorted.length; i++) {
      await sb.from("match_players").update({ position: i + 1 }).eq("match_id", mid).eq("player_id", sorted[i].player_id);
    }
    await sb.from("matches").update({ status: "finished" }).eq("id", mid);
    placed++;
    const { data: mr } = await sb.from("matches").select("round_id").eq("id", mid).maybeSingle();
    const rid = (mr as { round_id: string | null } | null)?.round_id;
    if (rid) roundsToCheck.add(String(rid));
  }
  for (const rid of Array.from(roundsToCheck)) {
    const { data: rm } = await sb.from("matches").select("status").eq("round_id", rid);
    const done = (rm ?? []).length > 0 && ((rm ?? []) as { status: string | null }[]).every((x) => x.status === "finished");
    if (done) await sb.from("rounds").update({ status: "finished" }).eq("id", rid);
  }
  return placed;
}

export async function GET(req: Request) {
  const code = (new URL(req.url).searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ ok: false, error: "code fehlt" }, { status: 400 });
  const r = await loadRotation(supabaseAdmin(), code);
  if ("error" in r) return NextResponse.json({ ok: false, error: r.error }, { status: r.status });
  // played = hat schon mindestens einen Score (→ Knopf heißt "pausieren" statt "kommt später")
  const played = Array.from(new Set(r.mps.filter((x) => x.score != null).map((x) => String(x.player_id))));
  // missing = im Turnier, aber noch ohne Flipper-Plätze (später hinzugefügt) → Knopf "Nachzügler einplanen"
  const { data: pl } = await supabaseAdmin().from("players").select("id").eq("tournament_id", r.t.id);
  const withRows = new Set(r.mps.map((x) => String(x.player_id)));
  const missing = ((pl ?? []) as { id: string }[]).map((p) => String(p.id)).filter((id) => !withRows.has(id));
  // ⏸️ läuft ein Finale: inaktive Spieler gelten als pausiert (Knopf zeigt dann „▶️ weiter“)
  const away = new Set(awayPlayers(r.blockIds, r.blockMps));
  const stage = await loadStage(supabaseAdmin(), r.t.id).catch(() => null);
  if (stage && stage.stage.status !== "finished") for (const id of stage.paused) away.add(id);
  return NextResponse.json({ ok: true, away: Array.from(away), played, missing });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const code = String(body?.code ?? "").trim().toUpperCase();
  const playerId = String(body?.playerId ?? "").trim();
  const present = body?.present === true;
  if (!code || !playerId) return NextResponse.json({ ok: false, error: "code/playerId fehlt" }, { status: 400 });
  const sb = supabaseAdmin();
  const r = await loadRotation(sb, code);
  if ("error" in r) return NextResponse.json({ ok: false, error: r.error }, { status: r.status });
  if (r.t.status === "finished") return NextResponse.json({ ok: false, error: "Turnier ist beendet" }, { status: 400 });

  // ⏸️ Finale läuft → Pausieren = Spieler inaktiv (Finale gibt seine Matches kampflos ab), ▶️ weiter = wieder aktiv
  const stage = await loadStage(sb, r.t.id).catch(() => null);
  if (stage && stage.stage.status !== "finished") {
    const { error } = await sb.from("players").update({ active: present }).eq("id", playerId);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    await refreshStage(sb, r.t.id).catch(() => null);
    return NextResponse.json({ ok: true, finale: true, marked: 0, reopened: 0, missed: 0 });
  }

  const mine = r.mps.filter((x) => String(x.player_id) === playerId);
  if (!mine.length) return NextResponse.json({ ok: false, error: "Spieler hat keine Flipper-Runden (erst Runden erzeugen)" }, { status: 400 });
  const open = (x: Mp) => x.score == null;

  if (!present) {
    // 🕐 kommt später: alle offenen Plätze → nicht angetreten
    const ids = mine.filter(open).map((x) => String(x.match_id));
    if (ids.length) {
      const { error } = await sb.from("match_players").update({ absent: true }).eq("player_id", playerId).in("match_id", ids);
      if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    // 🏁 Flipper, an denen alle anderen schon einen Score haben → jetzt gleich Plätze vergeben
    //    (sonst passiert das erst beim nächsten Score-Eintrag – und der kommt dort nie, Nutzer 2026-12-13)
    const placed = await placeCompletedMatches(sb, ids, playerId);
    return NextResponse.json({ ok: true, marked: ids.length, placed });
  }

  // ✅ ist da: ab der aktuellen Stufe wieder mitspielen (Stufe OHNE seine eigenen Plätze bestimmen – die zählen ja als erledigt)
  const blockSet = new Set(r.blockIds);
  const { level, wave } = r.blockIds.length ? rotationLevelState(r.blockIds, r.blockMps) : { level: -1, wave: 0 };
  const idx = rotationSlotIndex(r.blockIds, r.blockMps);
  const slotOf = (x: Mp) => idx.get(String(x.match_id) + "|" + playerId) ?? -1;
  let reopenRows = mine
    .filter((x) => blockSet.has(String(x.match_id)))
    .filter((x) => x.absent === true && x.absent_final !== true && open(x))
    .filter((x) => level === -1 || slotOf(x) >= level);
  // Mitten in einer Runde (mehrere Flipper je Spieler, Welle > 0): so viele Plätze der laufenden Runde
  // bleiben verpasst, wie Durchgänge dieser Runde schon gespielt sind – dann steigt er GLEICHZEITIG mit allen ein
  // (sonst müssten alle warten, bis er seinen Rückstand allein nachgespielt hat).
  const finalIds: string[] = [];
  if (level >= 0 && wave > 0) {
    const scoredHere = mine.filter((x) => blockSet.has(String(x.match_id)) && slotOf(x) === level && x.score != null).length;
    let keep = Math.max(0, wave - scoredHere);
    for (const x of reopenRows) {
      if (keep <= 0) break;
      if (slotOf(x) !== level) continue;
      finalIds.push(String(x.match_id));
      keep--;
    }
    if (finalIds.length) {
      const { error } = await sb.from("match_players").update({ absent_final: true }).eq("player_id", playerId).in("match_id", finalIds);
      if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
      reopenRows = reopenRows.filter((x) => !finalIds.includes(String(x.match_id)));
    }
  }
  const reopen = reopenRows.map((x) => String(x.match_id));
  if (reopen.length) {
    const { error } = await sb.from("match_players").update({ absent: false }).eq("player_id", playerId).in("match_id", reopen);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    // Flipper, an denen er jetzt noch spielt, sind wieder offen (Plätze werden nach seinem Score neu vergeben)
    await sb.from("matches").update({ status: "open" }).in("id", reopen);
    const { data: rr } = await sb.from("matches").select("round_id").in("id", reopen);
    const roundIds = Array.from(new Set(((rr ?? []) as { round_id: string | null }[]).map((x) => x.round_id).filter(Boolean) as string[]));
    if (roundIds.length) await sb.from("rounds").update({ status: "open" }).in("id", roundIds);
  }
  const missed = mine.filter((x) => x.absent === true && x.absent_final !== true && open(x)).length - reopen.length;
  return NextResponse.json({ ok: true, reopened: reopen.length, missed });
}
