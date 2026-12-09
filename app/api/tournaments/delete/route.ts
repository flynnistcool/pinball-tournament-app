import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { unbookElo } from "@/lib/eloBooking";
import { deleteAdventure } from "@/lib/adventureDelete";
import { deleteScorePhotos } from "@/lib/scorePhotosServer";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const code = String(body.code ?? "").trim().toUpperCase();

  if (!code) {
    return NextResponse.json({ error: "Code fehlt" }, { status: 400 });
  }

  const sb = supabaseAdmin();

  // 1️⃣ Turnier holen (inkl. Status)
  const { data: t, error: tErr } = await sb
    .from("tournaments")
    .select("id, status")
    .eq("code", code)
    .single();

  if (tErr || !t) {
    return NextResponse.json(
      { error: "Turnier nicht gefunden" },
      { status: 404 }
    );
  }

  const tid = t.id;

  // 🗺️ Gehört das Turnier zu einem Abenteuer → das GANZE Abenteuer löschen (alle Turniere, Spielstand, Erfahrung)
  const { data: adv } = await sb.from("tournaments").select("adventure_run_id").eq("id", tid).maybeSingle();
  const advRunId = (adv as { adventure_run_id?: string | null } | null)?.adventure_run_id ?? null;
  if (advRunId) {
    try {
      const info = await deleteAdventure(sb, String(advRunId));
      return NextResponse.json({ ok: true, adventure: true, ...info });
    } catch (e: any) {
      return NextResponse.json({ ok: false, error: String(e?.message ?? e) }, { status: 500 });
    }
  }

  // 2️⃣ Wenn Turnier NICHT beendet ist → Elo / Stat-Werte der Profile zurücksetzen
  if (t.status !== "finished") {
    const { data: trRows, error: trErr } = await sb
      .from("tournament_ratings")
      .select(
        "profile_id, rating_before, matches_before, provisional_before"
      )
      .eq("tournament_id", tid);

    if (trErr) {
      return NextResponse.json(
        {
          error:
            trErr.message ??
            "Fehler beim Laden von tournament_ratings für dieses Turnier",
        },
        { status: 500 }
      );
    }

    if (trRows && trRows.length > 0) {
      // 🤖 Bots haben eine feste Elo → nicht zurücksetzen
      const { data: botRows } = await sb
        .from("profiles")
        .select("id")
        .in("id", trRows.map((r: any) => r.profile_id))
        .eq("is_bot", true);
      const botIds = new Set((botRows ?? []).map((b: any) => String(b.id)));

      // 🏦 Anteil dieses Turniers zurückbuchen (Buchungsprinzip – Elo aus anderen Turnieren bleibt erhalten;
      // Altbestand/ohne SQL: wie früher aufs Foto zurück). Fehler → abbrechen, bevor etwas gelöscht wird.
      try {
        for (const row of trRows) {
          if (botIds.has(String(row.profile_id))) continue;
          await unbookElo(sb, String(tid), String(row.profile_id), row as any);
        }
      } catch (e: any) {
        return NextResponse.json({ error: String(e?.message ?? e) }, { status: 500 });
      }

      // Einträge aus tournament_ratings für dieses Turnier entfernen
      await sb
        .from("tournament_ratings")
        .delete()
        .eq("tournament_id", tid);
    }
  }

  // 3️⃣ Alle Turnierdaten löschen (in sinnvoller Reihenfolge)
  // 📷 zuerst Score-Fotos (Dateien + Einträge) – solange die Pfade noch da sind
  await deleteScorePhotos(sb, tid);
  await sb.from("match_players").delete().eq("tournament_id", tid);
  await sb.from("matches").delete().eq("tournament_id", tid);
  await sb.from("rounds").delete().eq("tournament_id", tid);
  await sb.from("machines").delete().eq("tournament_id", tid);
  await sb.from("players").delete().eq("tournament_id", tid);
  await sb.from("standings").delete().eq("tournament_id", tid);

  // 4️⃣ Turnier selbst löschen
  const { error: delErr } = await sb
    .from("tournaments")
    .delete()
    .eq("id", tid);

  if (delErr) {
    return NextResponse.json(
      {
        error:
          delErr.message ??
          "Turnier konnte nicht gelöscht werden",
      },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
