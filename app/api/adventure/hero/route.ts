// 🦸 Held eines Spielers
// GET  /api/adventure/hero?profileId=…  -> { ok: true, hero | null, runs: [{ runId, code, mapId, mapName, status, createdAt, place, hearts, gold, finished }] }
// POST /api/adventure/hero { profileId, name } -> { ok: true, hero }  (anlegen oder umbenennen)

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { loadHeroByProfile, loadHeroSkills } from "@/lib/adventureServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function GET(req: Request) {
  try {
    const profileId = String(new URL(req.url).searchParams.get("profileId") ?? "").trim();
    if (!profileId) return fail("profileId fehlt", 400);
    const sb = supabaseAdmin();
    const h = await loadHeroByProfile(sb, profileId);
    if (h.error) return fail(h.error, 500);
    if (!h.hero) return NextResponse.json({ ok: true, hero: null, runs: [] });
    const { data: rs, error } = await sb
      .from("adventure_runs")
      .select("id, map_id, status, created_at, state, adventure_maps(name)")
      .eq("hero_id", h.hero.id)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) return fail(`Abenteuer laden fehlgeschlagen (supabase_adventure_runs.sql ausgeführt?): ${error.message}`, 500);
    // 👥 Abenteuer, in denen dieser Held Mitspieler ist
    const { data: rsMate } = await sb
      .from("adventure_runs")
      .select("id, map_id, status, created_at, state, adventure_maps(name)")
      .contains("state", { partyHeroIds: [h.hero.id] })
      .neq("hero_id", h.hero.id)
      .order("created_at", { ascending: false })
      .limit(20);
    const all = [...(rs ?? []), ...(rsMate ?? [])].sort((a, b) =>
      String((b as { created_at?: string }).created_at ?? "").localeCompare(String((a as { created_at?: string }).created_at ?? ""))
    );
    const list = all as {
      id: string;
      map_id: string | null;
      status: string | null;
      created_at: string | null;
      state: {
        world?: { place?: string; hearts?: number; maxHearts?: number; gold?: number; party?: { heroId?: string; name?: string; hearts?: number; maxHearts?: number }[] };
        finished?: boolean;
        fight?: { code?: string } | null;
        partyHeroIds?: string[];
      } | null;
      adventure_maps: { name?: string } | { name?: string }[] | null;
    }[];
    // Turnier zum Öffnen je Abenteuer: das des laufenden Kampfs, sonst das zuletzt angelegte
    const runIds = list.map((r) => String(r.id));
    const { data: ts } = runIds.length
      ? await sb.from("tournaments").select("code, adventure_run_id, created_at").in("adventure_run_id", runIds).order("created_at")
      : { data: [] };
    const lastCode = new Map<string, string>();
    for (const t of (ts ?? []) as { code: string; adventure_run_id: string }[]) lastCode.set(String(t.adventure_run_id), t.code);
    const runs = list.map((r) => {
      const mapRel = Array.isArray(r.adventure_maps) ? r.adventure_maps[0] : r.adventure_maps;
      return {
        runId: r.id,
        code: r.state?.fight?.code ?? lastCode.get(String(r.id)) ?? null,
        mapId: r.map_id,
        mapName: mapRel?.name ?? "Karte",
        status: r.status === "finished" ? "finished" : "active",
        createdAt: r.created_at,
        place: r.state?.world?.place ?? null,
        hearts: r.state?.world?.hearts ?? null,
        maxHearts: r.state?.world?.maxHearts ?? null,
        gold: r.state?.world?.gold ?? null,
        finished: r.state?.finished === true || r.status === "finished",
        // 👥 Gruppe: Namen der anderen Helden + bin ich Mitspieler?
        // 👥 die ANDEREN Helden der Gruppe (aus Sicht dieses Helden)
        party: (r.state?.world?.party ?? []).filter((m) => String(m.heroId) !== String(h.hero!.id)).map((m) => String(m.name ?? "Held")),
        groupSize: (r.state?.partyHeroIds ?? []).length,
        asMate: false, // 👥 alle Helden gleichwertig – kein "Mitspieler" mehr
      };
    });
    const skills = await loadHeroSkills(sb, h.hero.id);
    return NextResponse.json({ ok: true, hero: { ...h.hero, skills }, runs }, { headers: { "Cache-Control": "no-store" } });
  } catch (e: unknown) {
    return fail(String((e as Error)?.message ?? e), 500);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const profileId = String(body?.profileId ?? "").trim();
    const name = String(body?.name ?? "").trim().slice(0, 30);
    if (!profileId) return fail("Spieler fehlt", 400);
    if (!name) return fail("Heldenname fehlt", 400);
    const sb = supabaseAdmin();
    const { data: prof, error: pErr } = await sb.from("profiles").select("id, is_bot").eq("id", profileId).maybeSingle();
    if (pErr) return fail(pErr.message, 500);
    if (!prof) return fail("Spieler nicht gefunden", 404);
    if ((prof as { is_bot?: boolean }).is_bot) return fail("Ein Bot kann kein Held sein", 400);
    const h = await loadHeroByProfile(sb, profileId);
    if (h.error) return fail(h.error, 500);
    if (h.hero) {
      const { error } = await sb.from("adventure_heroes").update({ name }).eq("id", h.hero.id);
      if (error) return fail(error.message, 500);
      return NextResponse.json({ ok: true, hero: { ...h.hero, name } });
    }
    const { data, error } = await sb
      .from("adventure_heroes")
      .insert({ profile_id: profileId, name })
      .select("id, profile_id, name, xp, hardcore, created_at")
      .single();
    if (error || !data) return fail(`Held anlegen fehlgeschlagen: ${error?.message ?? "?"}`, 500);
    return NextResponse.json({ ok: true, hero: data });
  } catch (e: unknown) {
    return fail(String((e as Error)?.message ?? e), 500);
  }
}
