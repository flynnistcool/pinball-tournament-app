import { withSternSync } from "@/lib/stern/tournamentHook";
// 🏆 Best-Score: Turnier starten = Flipper-Matches erzeugen (Nutzer 2026-12-02)
// POST { code, settings: { attemptsPerMachine, attemptsTotal, endAt }, useElo }
// Je AKTIVEM Flipper eine Runde mit einem Match (Rundenformat "rotation" → gleiche Punkte wie Round the Pinball),
// darin alle aktiven Spieler (noch ohne Score). Danach ist die Flipper-Auswahl fest.
// Braucht supabase_best_score.sql.

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { BEST_SCORE_FORMAT, normalizeBestScoreSettings } from "@/lib/bestScore";
import { eloAllowedInFormat } from "@/lib/botRules";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

async function handlePost(req: Request) {
  const body = await req.json().catch(() => ({}));
  const code = String(body?.code ?? "").trim().toUpperCase();
  if (!code) return fail("code fehlt", 400);
  const settings = normalizeBestScoreSettings(body?.settings);
  const sb = supabaseAdmin();

  const { data: t, error: tErr } = await sb.from("tournaments").select("id, format, status").eq("code", code).maybeSingle();
  if (tErr) return fail(tErr.message, 500);
  if (!t) return fail("Turnier nicht gefunden", 404);
  const tr = t as { id: string; format: string | null; status: string | null };
  if (tr.format !== BEST_SCORE_FORMAT) return fail("Nur für Best-Score-Turniere", 400);
  if (tr.status === "finished") return fail("Turnier ist beendet", 400);

  const { data: existing, error: rErr } = await sb.from("rounds").select("id").eq("tournament_id", tr.id).limit(1);
  if (rErr) return fail(rErr.message, 500);
  if ((existing ?? []).length) return fail("Das Turnier läuft schon – die Flipper sind bereits erzeugt.", 409);

  const [{ data: playersRaw, error: pErr }, { data: machinesRaw, error: mErr }] = await Promise.all([
    sb.from("players").select("id, name, active, profile_id").eq("tournament_id", tr.id).order("created_at"),
    sb.from("machines").select("id, name, active").eq("tournament_id", tr.id).order("created_at"),
  ]);
  if (pErr) return fail(pErr.message, 500);
  if (mErr) return fail(mErr.message, 500);
  const players = ((playersRaw ?? []) as { id: string; name: string | null; active: boolean | null; profile_id: string | null }[]).filter(
    (p) => p.active !== false
  );
  const machines = ((machinesRaw ?? []) as { id: string; name: string | null; active: boolean | null }[]).filter((m) => m.active);
  if (players.length < 2) return fail("Mindestens 2 aktive Spieler nötig", 400);
  if (!machines.length) return fail("Kein aktiver Flipper – bitte mindestens einen Flipper aktivieren", 400);

  // 🤖 Bots können nicht anstehen → im Best-Score nicht erlaubt
  const profileIds = players.map((p) => p.profile_id).filter((x): x is string => !!x);
  if (profileIds.length) {
    const { data: bots } = await sb.from("profiles").select("id, name").in("id", profileIds).eq("is_bot", true);
    if ((bots ?? []).length) {
      const names = ((bots ?? []) as { name: string | null }[]).map((b) => b.name ?? "?").join(", ");
      return fail(`🤖 Bots können bei Best-Score nicht mitspielen (${names}) – bitte entfernen bzw. deaktivieren.`, 400);
    }
  }

  // Einstellungen speichern
  const { error: sErr } = await sb
    .from("tournaments")
    .update({
      bs_attempts_per_machine: settings.attemptsPerMachine,
      bs_attempts_total: settings.attemptsTotal,
      bs_end_at: settings.endAt,
    })
    .eq("id", tr.id);
  if (sErr) {
    const hint = /bs_/.test(sErr.message) ? " (SQL supabase_best_score.sql noch nicht ausgeführt?)" : "";
    return fail(sErr.message + hint, 500);
  }

  // Elo-Startwerte (sonst bricht recalc-elo später ab)
  const useElo = body?.useElo !== false && eloAllowedInFormat(tr.format);
  if (profileIds.length) {
    const { data: trHave } = await sb.from("tournament_ratings").select("profile_id").eq("tournament_id", tr.id);
    const have = new Set(((trHave ?? []) as { profile_id: string }[]).map((x) => String(x.profile_id)));
    const missing = profileIds.filter((id) => !have.has(id));
    if (missing.length) {
      const { data: profs, error: prErr } = await sb.from("profiles").select("id, rating, provisional_matches, matches_played").in("id", missing);
      if (prErr) return fail(prErr.message, 500);
      const rows = ((profs ?? []) as { id: string; rating: number | null; provisional_matches: number | null; matches_played: number | null }[]).map((p) => ({
        tournament_id: tr.id,
        profile_id: p.id,
        rating_before: p.rating,
        provisional_before: p.provisional_matches,
        matches_before: p.matches_played,
      }));
      if (rows.length) {
        const { error: trErr } = await sb.from("tournament_ratings").insert(rows);
        if (trErr) return fail("Elo-Startwerte: " + trErr.message, 500);
      }
    }
  }

  // Je Flipper eine Runde (alle in EINEM insert → gleicher Block)
  const { data: newRounds, error: nrErr } = await sb
    .from("rounds")
    .insert(machines.map((_, i) => ({ tournament_id: tr.id, format: "rotation", number: i + 1, status: "open", elo_enabled: useElo })))
    .select("id, number");
  if (nrErr || !newRounds?.length) return fail(nrErr?.message ?? "Runden konnten nicht erzeugt werden", 500);
  const roundByNumber = new Map(((newRounds ?? []) as { id: string; number: number }[]).map((r) => [Number(r.number), String(r.id)]));

  const { data: newMatches, error: nmErr } = await sb
    .from("matches")
    .insert(
      machines.map((m, i) => ({ round_id: roundByNumber.get(i + 1), machine_id: m.id, status: "open", game_number: 1 }))
    )
    .select("id");
  if (nmErr || !newMatches?.length) return fail(nmErr?.message ?? "Flipper-Matches konnten nicht erzeugt werden", 500);

  const mpRows = ((newMatches ?? []) as { id: string }[]).flatMap((m) =>
    players.map((p, i) => ({ match_id: m.id, player_id: p.id, position: null, start_position: i + 1, team: null }))
  );
  const { error: mpErr } = await sb.from("match_players").insert(mpRows);
  if (mpErr) return fail(mpErr.message, 500);

  return NextResponse.json({ ok: true, machines: machines.length, players: players.length, settings });
}

// ⭐ Danach Stern-Ranglisten des Turniers abgleichen (ohne verknüpfte Stern-Flipper passiert nichts)
export const POST = withSternSync(handlePost);
