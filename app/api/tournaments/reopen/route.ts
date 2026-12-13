import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";

// 🔓 Beendetes Turnier wieder öffnen (Nutzer 2026-12-13).
// Setzt nur status → "open" und finished_at → null. tournament_results bleiben stehen
// und werden beim erneuten "Turnier beenden" per Upsert überschrieben.
//
// Mit { check: true } wird nichts geändert, nur gemeldet, welche SPÄTER angelegten Turniere
// dieselben Spieler haben – getrennt nach beendet / laufend.
// Elo: Neuere Turniere buchen nur den Unterschied (elo_book, supabase_elo_parallel.sql) → erneutes Beenden
// bucht die Korrektur nach, spätere Turniere bleiben erhalten (nur mit leicht alten Startwerten gerechnet).
// ALTE Turniere (tournament_ratings.applied_rating = NULL, vor der Umstellung 2026-11-18) setzen die Elo
// beim erneuten Beenden ABSOLUT → spätere Elo-Änderungen derselben Spieler gingen verloren → dann gesperrt.

type Later = { code: string; name: string };

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { code?: unknown; check?: unknown };
  const code = String(body.code ?? "").trim().toUpperCase();
  const checkOnly = body.check === true;
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });

  const sb = supabaseAdmin();

  const { data: t, error: tErr } = await sb
    .from("tournaments")
    .select("id, status, created_at, adventure_run_id")
    .eq("code", code)
    .maybeSingle();
  if (tErr) return NextResponse.json({ ok: false, error: tErr.message }, { status: 500 });
  if (!t) return NextResponse.json({ ok: false, error: "Turnier nicht gefunden" }, { status: 404 });

  const tour = t as { id: string; status: string | null; created_at: string | null; adventure_run_id: string | null };
  if (tour.status !== "finished") {
    return NextResponse.json({ ok: false, error: "Turnier ist gar nicht beendet" }, { status: 400 });
  }
  if (tour.adventure_run_id) {
    return NextResponse.json({ ok: false, error: "Abenteuer-Turniere können nicht wieder geöffnet werden" }, { status: 400 });
  }

  // Spätere Turniere mit mindestens einem gleichen Profil (beendet / laufend)
  const laterFinished: Later[] = [];
  const laterRunning: Later[] = [];
  if (tour.created_at) {
    const { data: myPlayers, error: pErr } = await sb.from("players").select("profile_id").eq("tournament_id", tour.id);
    if (pErr) return NextResponse.json({ ok: false, error: pErr.message }, { status: 500 });
    const myProfiles = Array.from(
      new Set(((myPlayers ?? []) as { profile_id: string | null }[]).map((p) => p.profile_id).filter((x): x is string => !!x))
    );
    const { data: laterTs, error: lErr } = await sb
      .from("tournaments")
      .select("id, code, name, status")
      .gt("created_at", tour.created_at)
      .order("created_at", { ascending: true });
    if (lErr) return NextResponse.json({ ok: false, error: lErr.message }, { status: 500 });
    const lts = (laterTs ?? []) as { id: string; code: string; name: string | null; status: string | null }[];
    if (lts.length && myProfiles.length) {
      const { data: lp, error: lpErr } = await sb
        .from("players")
        .select("tournament_id")
        .in("tournament_id", lts.map((x) => x.id))
        .in("profile_id", myProfiles);
      if (lpErr) return NextResponse.json({ ok: false, error: lpErr.message }, { status: 500 });
      const hit = new Set(((lp ?? []) as { tournament_id: string }[]).map((r) => String(r.tournament_id)));
      for (const x of lts) {
        if (!hit.has(String(x.id))) continue;
        const item = { code: x.code, name: x.name || x.code };
        if (x.status === "finished") laterFinished.push(item);
        else laterRunning.push(item);
      }
    }
  }

  // Altbestand (vor dem Elo-Buchungsprinzip)? → erneutes Beenden würde Elo absolut setzen
  const { data: legacyRows, error: legErr } = await sb
    .from("tournament_ratings")
    .select("profile_id")
    .eq("tournament_id", tour.id)
    .is("applied_rating", null)
    .limit(1);
  const legacy = !legErr && (legacyRows ?? []).length > 0;
  const blocked = legacy && laterFinished.length + laterRunning.length > 0;

  if (checkOnly) {
    return NextResponse.json({ ok: true, laterFinished, laterRunning, legacy, blocked });
  }

  if (blocked) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Dieses Turnier ist von vor der Elo-Umstellung. Beim erneuten Beenden würde die Elo der Spieler absolut zurückgesetzt – alle späteren Elo-Änderungen gingen verloren. Wieder öffnen ist deshalb gesperrt.",
      },
      { status: 409 }
    );
  }

  const { error: upErr } = await sb.from("tournaments").update({ status: "open" }).eq("id", tour.id);
  if (upErr) return NextResponse.json({ ok: false, error: upErr.message }, { status: 500 });

  // finished_at zurücksetzen (fehlt die Spalte → egal)
  const { error: faErr } = await sb.from("tournaments").update({ finished_at: null }).eq("id", tour.id);
  if (faErr) console.warn("finished_at nicht zurückgesetzt:", faErr.message);

  return NextResponse.json({ ok: true });
}
