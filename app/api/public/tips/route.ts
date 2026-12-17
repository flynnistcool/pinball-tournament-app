// 🔮 Tippspiel (Stufe 1 Round the Pinball, Stufe 2 🏆 Finale, Stufe 2b ⚔️ Matchplay & Co., ⏳ Best-Score) – öffentlich, aber nur mit
// gültigem QR-Token des Spielers.
//
// GET  ?code=…&t=…  → Stand (was ist gerade offen?), eigene Tipps, fremde Tipps nur für schon geschlossene Fragen
// POST { code, t, kind, target, matchId?, ref? } → Tipp abgeben / ändern (neue Zeile; es zählt die neueste)
//   Finale-Tipps (kind final_*): Chance + Zeitpunkt bestimmt allein der Server (Anteil an den Vorrunden-Punkten)
//   Match-Sieger (kind match_winner, matchId): Zeitpunkt (Tipp-Uhr) vom Server, Chance vom Handy (wie „Mein Match“)
//
// Der Server bestimmt selbst, VOR welchem Durchgang getippt wurde – das Handy schickt nur die Wahl.
// Punkte werden nicht gespeichert, sondern auf dem Gerät aus Tipps + Chancen berechnet (lib/tips.ts).

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { readPlayerToken } from "@/lib/playerLink";
import { isFinalKind, isTipKind, tipNeedsMatch, tipNeedsRef } from "@/lib/tips";
import { loadTipState, tipQuestionOpen } from "@/lib/tipsServer";
import { postTipsFeed } from "@/lib/tipsFeedServer";

export const dynamic = "force-dynamic";
// Datenbank-Antworten NIE zwischenspeichern (sonst liefert Next.js alte Stände aus)
export const revalidate = 0;
export const fetchCache = "force-no-store";

const NO_STORE = { "Cache-Control": "no-store" } as const;

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });
}

type TipDbRow = {
  id: string;
  player_id: string;
  kind: string;
  target_player_id: string;
  match_id: string | null;
  before_turn: number;
  total_turns: number;
  chance?: number | null;
  ref?: string | null;
  created_at: string;
};

const COLS = "id, player_id, kind, target_player_id, match_id, before_turn, total_turns, created_at";

async function resolve(code: string, token: string | null) {
  const sb = supabaseAdmin();
  const playerId = readPlayerToken(token);
  if (!code) return { err: fail("Code fehlt", 400) };
  if (!playerId) return { err: fail("Ungültiger QR-Code", 403) };
  const { data: t, error } = await sb.from("tournaments").select("id, format, status").eq("code", code).maybeSingle();
  if (error) return { err: fail(error.message, 500) };
  if (!t) return { err: fail("Turnier nicht gefunden", 404) };
  const { data: p, error: pErr } = await sb.from("players").select("id").eq("id", playerId).eq("tournament_id", t.id).maybeSingle();
  if (pErr) return { err: fail(pErr.message, 500) };
  if (!p) return { err: fail("Spieler gehört nicht zu diesem Turnier", 404) };
  return { sb, t: t as { id: string; format: string | null; status: string | null }, playerId: String(p.id) };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const r = await resolve(String(url.searchParams.get("code") ?? "").trim().toUpperCase(), url.searchParams.get("t"));
  if ("err" in r) return r.err;
  const { sb, t, playerId } = r;

  const state = await loadTipState(sb, t);
  if (!state.enabled) {
    return NextResponse.json({ ok: true, enabled: false, reason: state.reason, tips: [] }, { headers: NO_STORE });
  }
  // mit gespeicherter Chance (supabase_tournament_tips_chance.sql) – fehlt die Spalte, ohne
  const sel = (cols: string) => sb.from("tournament_tips").select(cols).eq("tournament_id", t.id).order("created_at");
  let { data: rows, error } = await sel(`${COLS}, chance, ref`);
  if (error && /ref/i.test(error.message)) ({ data: rows, error } = await sel(`${COLS}, chance`));
  if (error && /chance/i.test(error.message)) ({ data: rows, error } = await sel(COLS));
  if (error) return fail(error.message, 500);

  // 📣 Tippspiel-Meldungen (🎯 Volltreffer, 🔮 Orakel des Abends) – nur wenn etwas Neues entschieden ist
  await postTipsFeed(sb, t, state, (rows ?? []) as unknown as TipDbRow[]);

  // fremde Tipps erst zeigen, wenn die Frage geschlossen ist (sonst könnte man abschreiben)
  const tips = ((rows ?? []) as unknown as TipDbRow[]).filter(
    (x) => String(x.player_id) === playerId || (isTipKind(x.kind) && !tipQuestionOpen(state, x.kind, x.match_id, x.ref))
  );
  const { tournamentId: _id, ...pub } = state;
  return NextResponse.json({ ok: true, enabled: true, me: playerId, state: pub, tips, server_now: Date.now() }, { headers: NO_STORE });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const r = await resolve(String(body.code ?? "").trim().toUpperCase(), body.t == null ? null : String(body.t));
  if ("err" in r) return r.err;
  const { sb, t, playerId } = r;

  const kind = body.kind;
  if (!isTipKind(kind)) return fail("Unbekannte Tipp-Art", 400);
  const target = String(body.target ?? "");
  const matchId = tipNeedsMatch(kind) ? String(body.matchId ?? "") : null;
  const ref = tipNeedsRef(kind) ? String(body.ref ?? "") : null;
  // Chance im Moment des Tippens (vom Handy gerechnet, wie die Siegchance im Admin) – auf 1–100 % begrenzt
  const chanceRaw = Number(body.chance);
  let chance = Number.isFinite(chanceRaw) && chanceRaw > 0 ? Math.min(1, Math.max(0.01, chanceRaw)) : null;
  if (tipNeedsMatch(kind) && !matchId) return fail(kind === "round_winner" ? "Runde fehlt" : "Match fehlt", 400);

  const state = await loadTipState(sb, t);
  if (!state.enabled) return fail(state.reason ?? "Tippspiel nicht möglich", 409);

  let beforeTurn: number;
  let totalTurns: number;
  if (isFinalKind(kind)) {
    // 🏆 Finale – Chance vom Server, nicht vom Handy
    const fin = state.finale;
    if (!fin) return fail("Das Finale hat noch nicht begonnen", 409);
    if (tipNeedsRef(kind)) {
      const q = fin.questions.find((x) => x.ref === ref && x.kind === kind);
      if (!q) return fail("Spiel nicht gefunden", 404);
      if (!q.open)
        return fail(
          q.closed
            ? "Für dieses Spiel ist der Tipp geschlossen"
            : q.scored
            ? "✍️ Für dieses Spiel ist schon ein Ergebnis eingetragen – Tipp geschlossen"
            : q.timeUp
            ? "⏱️ Die Tippzeit für dieses Spiel ist abgelaufen"
            : "🔒 Gerade wird gespielt – Tipp wieder nach diesem Spiel",
          409
        );
      if (!q.players.includes(target)) return fail("Dieser Spieler spielt hier nicht mit", 400);
      beforeTurn = q.beforeTurn;
      totalTurns = q.totalTurns;
      chance = q.chances[target] ?? null;
    } else {
      // je Platz nur die Spieler des Felds, in dem er ausgespielt wird
      const pq = fin.places.find((x) => x.kind === kind);
      if (!pq) return fail("Diesen Platz gibt es in diesem Finale nicht", 400);
      if (!pq.open) return fail("Der Tipp auf diesen Platz ist geschlossen", 409);
      if (!pq.candidates.includes(target)) return fail(`Dieser Spieler kann diesen Platz nicht holen (spielt nicht im ${pq.field}-Feld)`, 400);
      beforeTurn = pq.beforeTurn;
      totalTurns = pq.totalTurns;
      chance = pq.chances[target] ?? null;
    }
  } else if (!state.humans.includes(target)) {
    return fail("Auf diesen Spieler kann man nicht tippen", 400);
  } else if (kind === "match_winner") {
    // ⚔️ Matchplay & Co.: Tipp-Uhr ab Rundenanlage, zu beim ersten Score/Platz
    const q = state.matchTips?.questions.find((x) => x.match_id === matchId);
    if (!q) return fail("Match nicht gefunden", 404);
    if (!q.open)
      return fail(
        q.closed
          ? "Dieses Match ist schon fertig"
          : q.scored
          ? "✍️ In diesem Match ist schon ein Ergebnis eingetragen – Tipp geschlossen"
          : q.timeUp
          ? "⏱️ Die Tippzeit für dieses Match ist abgelaufen"
          : "🔒 Für dieses Match kann gerade nicht getippt werden",
        409
      );
    if (!q.pick.includes(target)) return fail("Dieser Spieler spielt in diesem Match nicht mit", 400);
    beforeTurn = q.beforeTurn;
    totalTurns = q.totalTurns;
  } else if (kind === "round_winner") {
    const round = state.rounds.find((x) => x.match_id === matchId);
    if (!round) return fail("Runde nicht gefunden", 404);
    if (!round.open)
      return fail(
        state.bestScore
          ? "⏳ Für diesen Flipper ist der Tipp geschlossen"
          : state.windowOpen
          ? "Für diese Runde ist der Tipp geschlossen"
          : "🔒 Tippen gerade zu – wieder nach diesem Durchgang",
        409
      );
    const { data: slot } = await sb.from("match_players").select("player_id").eq("match_id", matchId).eq("player_id", target).maybeSingle();
    if (!slot) return fail("Dieser Spieler spielt nicht an diesem Flipper", 400);
    beforeTurn = round.beforeTurn;
    totalTurns = round.total;
  } else {
    if (!state.placesOpen) {
      return fail(
        state.windowOpen || state.bestScore ? "Die Leaderboard-Tipps sind geschlossen" : "🔒 Tippen gerade zu – wieder nach diesem Durchgang",
        409
      );
    }
    beforeTurn = state.current;
    totalTurns = state.total;
  }

  // gleicher Spieler wie mein letzter Tipp auf diese Frage → nichts speichern (sonst zählte es als Änderung)
  {
    let q = sb
      .from("tournament_tips")
      .select("target_player_id")
      .eq("tournament_id", t.id)
      .eq("player_id", playerId)
      .eq("kind", kind);
    q = matchId ? q.eq("match_id", matchId) : q.is("match_id", null);
    if (ref) q = q.eq("ref", ref);
    const { data: last } = await q.order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (last && String((last as { target_player_id: string }).target_player_id) === target) {
      return NextResponse.json({ ok: true, unchanged: true }, { headers: NO_STORE });
    }
  }

  const base = {
    tournament_id: t.id,
    player_id: playerId,
    kind,
    target_player_id: target,
    match_id: matchId,
    before_turn: beforeTurn,
    total_turns: totalTurns,
  };
  if (ref) {
    // 🏆 Finale-Duell/-Block braucht die Spalte ref (supabase_tournament_tips_finale.sql)
    const { data: row, error } = await sb.from("tournament_tips").insert({ ...base, chance, ref }).select(COLS).single();
    if (error) {
      const hint = /ref/i.test(error.message) ? " – bitte zuerst supabase_tournament_tips_finale.sql ausführen" : "";
      return fail(error.message + hint, 500);
    }
    return NextResponse.json({ ok: true, tip: row }, { headers: NO_STORE });
  }
  let { data: row, error } = await sb.from("tournament_tips").insert({ ...base, chance }).select(COLS).single();
  // Spalte "chance" fehlt noch → ohne speichern (Punkte dann aus der aktuellen Chance)
  if (error && /chance/i.test(error.message)) ({ data: row, error } = await sb.from("tournament_tips").insert(base).select(COLS).single());
  if (error) {
    const hint = /tournament_tips/i.test(error.message) ? " – bitte zuerst supabase_tournament_tips.sql ausführen" : "";
    return fail(error.message + hint, 500);
  }
  return NextResponse.json({ ok: true, tip: row }, { headers: NO_STORE });
}
