import { NextResponse } from "next/server";
import { cronAuth, runCron } from "@/lib/stern/cron";

// ⏰ /api/public/stern-cron – der Supabase-Wecker (alle 5 Min., siehe supabase_stern_wecker.sql).
// Öffentlich erreichbar, aber nur mit „Authorization: Bearer <CRON_SECRET>“ wirksam. Antwort enthält nur Kurztexte.
// GET und POST (pg_net schickt POST; ein Vercel-Cron würde GET mit demselben Kopf schicken).

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60;

async function handle(req: Request) {
  const auth = cronAuth(req.headers.get("authorization"));
  if (auth === "not-configured") return NextResponse.json({ ok: false, error: "Wecker nicht eingerichtet (CRON_SECRET fehlt)" }, { status: 503 });
  if (auth === "wrong") return NextResponse.json({ ok: false, error: "Kein Zugriff" }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await runCron()) }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = handle;
export const POST = handle;
