import { NextResponse } from "next/server";
import { getHomeMachines, type TitleLook } from "@/lib/stern/homeMachines";
import type { MyStats } from "@/lib/stern/stats";
import { sternConfigured, sternRequestCount } from "@/lib/stern/client";
import { loadHomeMachines, loadRecentHighScores, readState, SternTablesMissing, type HomeSyncInfo } from "@/lib/stern/store";

// 🏠 Stern-Heimgeräte mit Highscores + Technik-Meldungen (nur Admins, siehe lib/authRoles.ts ADMIN_ONLY_GET).
// Normalfall: liest aus Supabase (keine Stern-Anfrage). Neu holen: POST /api/stern/sync.
// Solange supabase_stern.sql noch nicht ausgeführt ist: wie in Schritt 1 direkt von Stern
// (10 Min. Zwischenspeicher, mit ?refresh=1 frühestens nach 2 Min.).

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  try {
    const [rows, sync, syncError, recent, looks, stats] = await Promise.all([
      loadHomeMachines(),
      readState<HomeSyncInfo>("home_sync"),
      readState<{ at: string; error: string }>("home_sync_error"),
      loadRecentHighScores(20),
      readState<Record<string, TitleLook>>("title_looks"),
      readState<MyStats>("my_stats"),
    ]);
    // 🎨 Logo + Farben je Titel: vom Highscore-Abgleich, sonst aus „Meine Statistiken“
    const fromStats = new Map((stats?.titles || []).map((t) => [t.name, t]));
    const machines = rows.map((m) => {
      const s = fromStats.get(m.title);
      const look: TitleLook | undefined =
        looks?.[m.title] || (s ? { wideLogo: s.wideLogo, gradientStart: s.gradientStart, gradientStop: s.gradientStop } : undefined);
      return { ...m, look };
    });
    const lastError = syncError && (!sync || syncError.at > sync.at) ? syncError : null;
    return NextResponse.json({ ok: true, source: "db", machines, sync, lastError, recent });
  } catch (err) {
    if (!(err instanceof SternTablesMissing)) {
      const msg = err instanceof Error ? err.message : String(err);
      return NextResponse.json({ ok: false, error: `Datenbank: ${msg}` }, { status: 500 });
    }
  }

  // Tabellen fehlen noch → direkt von Stern (wie Schritt 1)
  if (!sternConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Stern-Zugangsdaten fehlen: STERN_USERNAME und STERN_PASSWORD in .env.local eintragen" },
      { status: 503 }
    );
  }
  const refresh = new URL(req.url).searchParams.get("refresh") === "1";
  try {
    const data = await getHomeMachines(refresh);
    return NextResponse.json({
      ok: true,
      source: "stern",
      tablesMissing: true,
      machines: data.machines,
      sync: { at: data.fetchedAt, machines: data.machines.length, newHighScores: 0, requests: sternRequestCount() },
      lastError: null,
      recent: [],
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: `Stern nicht erreichbar: ${msg}` }, { status: 502 });
  }
}
