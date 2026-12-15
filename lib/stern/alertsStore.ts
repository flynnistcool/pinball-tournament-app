// 🔧 Technik-Meldungen der Heimgeräte in Supabase (nur Server!) – Tabelle aus supabase_stern_statistik.sql
// Stern liefert je Gerät nur die Meldungen der letzten 7 Tage (beim Highscore-Abgleich ohnehin dabei).
// Hier wird alles gesammelt, was einmal gesehen wurde – ganz ohne zusätzliche Stern-Anfragen.

import { supabaseAdmin } from "@/lib/supabaseServer";
import { SternTablesMissing } from "./store";
import type { SternMachine } from "./homeMachines";

function check(error: { code?: string; message?: string } | null): void {
  if (!error) return;
  if (error.code === "42P01" || error.code === "PGRST205" || /does not exist|could not find the table/i.test(error.message || "")) {
    throw new SternTablesMissing("supabase_stern_statistik.sql");
  }
  throw new Error(error.message || "Datenbankfehler");
}

export type AlertRow = { key: string; stern_machine_id: number; message: string; event_at: string | null; first_seen_at: string };
export type AlertMachine = { stern_machine_id: number; title: string; model: string | null; online: boolean };

/** Neue Meldungen merken; Doppelte ignoriert die Datenbank. Fehlt die Tabelle, passiert nichts. */
export async function saveAlerts(machines: SternMachine[], at: string): Promise<number> {
  const rows = machines.flatMap((m) =>
    m.alerts.map((a) => ({
      key: `${m.id}|${a.date ?? ""}|${a.message}`,
      stern_machine_id: m.id,
      message: a.message,
      event_at: a.date,
      first_seen_at: at,
    }))
  );
  if (!rows.length) return 0;
  try {
    const res = await supabaseAdmin().from("stern_alerts").upsert(rows, { onConflict: "key", ignoreDuplicates: true }).select("key");
    check(res.error);
    return res.data?.length ?? 0;
  } catch {
    return 0; // Tabelle fehlt noch → Highscore-Abgleich trotzdem fertig machen
  }
}

export async function loadAlerts(): Promise<{ alerts: AlertRow[]; machines: AlertMachine[] }> {
  const sb = supabaseAdmin();
  const [a, m] = await Promise.all([
    sb.from("stern_alerts").select("*").order("event_at", { ascending: false }).limit(5000),
    sb.from("stern_machines").select("stern_machine_id,title,model,online").order("title"),
  ]);
  check(a.error);
  check(m.error);
  return { alerts: (a.data || []) as AlertRow[], machines: (m.data || []) as AlertMachine[] };
}
