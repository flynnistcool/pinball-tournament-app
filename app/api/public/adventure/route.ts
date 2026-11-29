// 🗺️ Öffentliche Abenteuer-Ansicht (TV + Handy, ohne Login – nur lesen)
// GET /api/public/adventure?code=ABC123
//  -> { ok: true, map: { name, chapter, data }, state: { world, fight, lastCalc, finished, bossBeaten, difficulty, log },
//       hero: { id, name, xp, profileId }, companions: [{ id, name, xp, profileId }] }
//  -> { ok: false, error } (kein Abenteuer / nicht gefunden)

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { loadRunByCode } from "@/lib/adventureServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  try {
    const code = String(new URL(req.url).searchParams.get("code") ?? "").trim().toUpperCase();
    if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });
    const r = await loadRunByCode(supabaseAdmin(), code);
    if (!r.run) return NextResponse.json({ ok: false, error: r.error }, { status: r.status });
    const { map, state, hero, companions } = r.run;
    return NextResponse.json(
      {
        ok: true,
        map: { name: map.name, chapter: map.chapter, data: map.data },
        state: {
          world: state.world,
          fight: state.fight,
          lastCalc: state.lastCalc,
          finished: state.finished,
          bossBeaten: state.bossBeaten === true,
          difficulty: state.difficulty,
          log: state.log.slice(-5),
          heroSkills: state.heroSkills ?? [],
        },
        hero: { id: hero.id, name: hero.name, xp: hero.xp, profileId: hero.profile_id },
        companions: companions.map((c) => ({ id: c.id, name: c.name, xp: c.xp, profileId: c.profile_id })),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e: unknown) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
