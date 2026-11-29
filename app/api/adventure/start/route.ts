// 🗺️ Abenteuer starten (oder fortsetzen): legt den Spielstand (adventure_runs) an und ein erstes Turnier
// (⚔️ Matchplay), in dem die Karte angezeigt wird. Weitere Turniere je Spielweise entstehen beim ersten Kampf
// dieser Spielweise (/api/adventure/action). Läuft für diesen Helden auf dieser Karte schon ein Abenteuer,
// kommt der Code seines Turniers zurück (weiterspielen statt neu).
// POST { heroId, mapId, locationId, difficulty? } -> { ok: true, code, resumed } | { ok: false, error }
// difficulty: "easy" | "normal" | "hard" (🎚️ gilt fürs ganze Abenteuer)
// companionHeroIds?: string[] – 👥 Gruppe (Schritt 13a): Mitspieler-Helden (vorerst höchstens 1)

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { initialState, withParty } from "@/lib/adventure";
import { ensureStyleTournament, loadMap, loadRunById, teamName } from "@/lib/adventureServer";
import { adventureFeedItems, postAdventureFeed } from "@/lib/adventureFeed";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const heroId = String(body?.heroId ?? "").trim();
    const mapId = String(body?.mapId ?? "").trim();
    const locationId = String(body?.locationId ?? "").trim();
    if (!heroId) return fail("Held fehlt", 400);
    if (!mapId) return fail("Karte fehlt", 400);
    const sb = supabaseAdmin();

    // ▶ schon ein laufendes Abenteuer auf dieser Karte? → weiterspielen
    const { data: open, error: oErr } = await sb
      .from("adventure_runs")
      .select("id")
      .eq("hero_id", heroId)
      .eq("map_id", mapId)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(1);
    if (oErr) return fail(`Abenteuer laden fehlgeschlagen (supabase_adventure_runs.sql ausgeführt?): ${oErr.message}`, 500);
    let runId = open?.length ? String((open[0] as { id: string }).id) : null;
    if (!runId) {
      // 👥 als Mitspieler in einer Gruppe auf dieser Karte unterwegs? → dort weiterspielen
      const { data: mate } = await sb
        .from("adventure_runs")
        .select("id")
        .contains("state", { partyHeroIds: [heroId] })
        .eq("map_id", mapId)
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(1);
      if (mate?.length) runId = String((mate[0] as { id: string }).id);
    }
    const resumed = !!runId;

    if (!runId) {
      if (!locationId) return fail("Location fehlt – die Bots brauchen die Scores einer Location", 400);
      const m = await loadMap(sb, mapId);
      if (!m.map) return fail(m.error ?? "Karte nicht gefunden", 404);
      if (!m.map.active) return fail("Diese Karte ist (noch) nicht freigegeben", 400);
      const { data: hero } = await sb.from("adventure_heroes").select("id").eq("id", heroId).maybeSingle();
      if (!hero) return fail("Held nicht gefunden", 404);
      // 👥 Mitspieler (vorerst höchstens 1, nicht der Anführer selbst)
      const mateIds = Array.from(
        new Set((Array.isArray(body?.companionHeroIds) ? body.companionHeroIds : []).map((x: unknown) => String(x ?? "").trim()).filter(Boolean))
      ).filter((id) => id !== heroId) as string[];
      if (mateIds.length > 1) return fail("Vorerst geht die Gruppe nur zu zweit", 400);
      let mates: { heroId: string; name: string }[] = [];
      if (mateIds.length) {
        const { data: hs, error: hErr } = await sb.from("adventure_heroes").select("id, name").in("id", mateIds);
        if (hErr) return fail(hErr.message, 500);
        mates = ((hs ?? []) as { id: string; name: string }[]).map((x) => ({ heroId: String(x.id), name: String(x.name) }));
        if (mates.length !== mateIds.length) return fail("Mitspieler-Held nicht gefunden", 404);
      }
      const base = initialState(m.map.data, new Date(), body?.difficulty === "easy" || body?.difficulty === "hard" ? body.difficulty : "normal");
      const { data: ins, error: iErr } = await sb
        .from("adventure_runs")
        .insert({
          map_id: mapId,
          hero_id: heroId,
          location_id: locationId,
          state: withParty(base, heroId, mates),
        })
        .select("id")
        .single();
      if (iErr || !ins) return fail(`Abenteuer anlegen fehlgeschlagen (supabase_adventure_runs.sql ausgeführt?): ${iErr?.message ?? "?"}`, 500);
      runId = String((ins as { id: string }).id);
    }

    const r = await loadRunById(sb, runId);
    if (!r.run) return fail(r.error ?? "?", r.status);
    const run = r.run;
    // Turnier zum Anzeigen: das des laufenden Kampfs, sonst das zuletzt angelegte offene, sonst ⚔️ Matchplay
    const fightCode = run.state.fight?.code;
    const openTs = run.tournaments.filter((t) => t.status !== "finished");
    let code = fightCode && run.tournaments.some((t) => t.code === fightCode) ? fightCode : openTs[openTs.length - 1]?.code ?? null;
    if (!code) {
      const e = await ensureStyleTournament(sb, run, "matchplay", null);
      if (!e.t) return fail(e.error ?? "Turnier anlegen fehlgeschlagen", 500);
      code = e.t.code;
    }
    // 📖 Erzähler: der erste Eintrag ("Das Abenteuer beginnt …") gleich in den Ticker – erst jetzt gibt es ein Turnier
    if (!resumed) {
      await postAdventureFeed(
        sb,
        run.id,
        adventureFeedItems(run.map.data, { ...run.state, log: [] }, run.state, {
          runId: run.id,
          heroName: teamName(run),
          levelBefore: 0,
          levelAfter: 0,
        })
      );
    }
    return NextResponse.json({ ok: true, code, resumed });
  } catch (e: unknown) {
    console.error("adventure/start crash:", e);
    return fail(String((e as Error)?.message ?? e), 500);
  }
}
