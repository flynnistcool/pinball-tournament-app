import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { usesFinaleStanding } from "@/lib/finaleRule";
import { recalcTournamentEloSafe } from "@/lib/eloRecalcServer";

export async function POST(req: Request) {
  try {
    const { code, enabled } = await req.json();

    const sb = supabaseAdmin();

    const { error } = await sb
      .from("tournaments")
      .update({ superfinal_elo_enabled: !!enabled })
      .eq("code", code);

    if (error) {
      console.error("superfinal_elo update error", error);
      return NextResponse.json(
        { error: "Konnte Elo-Einstellung für das Super-Finale nicht speichern." },
        { status: 500 }
      );
    }

    // 📈 neue Turniere: Super-Finale-Spiele sind normale Elo-Duelle → nach dem Umschalten neu rechnen
    const { data: tt } = await sb.from("tournaments").select("id, created_at").eq("code", code).maybeSingle();
    if (tt && usesFinaleStanding((tt as any).created_at)) await recalcTournamentEloSafe(sb, { tournamentId: String((tt as any).id) });

    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("superfinal_elo route error", e);
    return NextResponse.json(
      { error: "Unbekannter Fehler beim Setzen der Elo-Einstellung." },
      { status: 500 }
    );
  }
}
