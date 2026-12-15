import { NextResponse } from "next/server";
import { fetchTournamentBoardsNow } from "@/lib/stern/tournamentBoards";
import { clearSlotCache, loadSlotScores } from "@/lib/stern/slotScores";
import { sternConfigured } from "@/lib/stern/client";

// ⭐ POST /api/public/stern-check { code } – Handy-Knopf „⭐ bei Stern nachsehen“ (ohne Login, wie die Handy-Eingabe).
// Nur wenn für das Turnier gerade eine Stern-Liste läuft. Sofort 1 Stern-Anfrage, danach 15 s Sperre –
// für ALLE zusammen (Handys und Admin-Knopf teilen sich die Bremse). Speichert nichts im Turnier.

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { code?: string };
  const code = String(body.code || "").trim();
  if (!code) return NextResponse.json({ ok: false, error: "code fehlt" }, { status: 400 });
  if (!sternConfigured()) return NextResponse.json({ ok: false, error: "Stern ist nicht eingerichtet" });
  try {
    if (!(await loadSlotScores(code)).active) return NextResponse.json({ ok: false, error: "Für dieses Turnier läuft gerade keine Stern-Liste" });
    const result = await fetchTournamentBoardsNow();
    clearSlotCache(code);
    return NextResponse.json({ ok: true, fetched: result.fetched });
  } catch {
    return NextResponse.json({ ok: false, error: "Stern gerade nicht erreichbar" }); // Details nur im Server-Log
  }
}
