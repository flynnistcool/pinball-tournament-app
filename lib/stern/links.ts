// 🔗 Spieler und Flipper mit Stern verknüpfen (nur Server!) – Spalten aus supabase_stern_verknuepfung.sql
//   profiles.stern_username            Stern-Name des Spielers (so wie er in Stern-Ranglisten steht)
//   location_machines.stern_machine_id Stern-Gerät eines Flippers der Location
// Grundlage für automatische Turnier-Scores: Stern-Score (Name + Gerät + Uhrzeit) → Spieler + Durchgang.

import { supabaseAdmin } from "@/lib/supabaseServer";
import { SternTablesMissing } from "./store";
import type { LbGame } from "./leaderboards";

function check(error: { code?: string; message?: string } | null): void {
  if (!error) return;
  if (/stern_username|stern_machine_id/i.test(error.message || "") || error.code === "42703") {
    throw new SternTablesMissing("supabase_stern_verknuepfung.sql");
  }
  throw new Error(error.message || "Datenbankfehler");
}

export type LinkProfile = { id: string; name: string; stern_username: string | null; is_bot: boolean };
export type LinkLocation = { id: string; name: string };
export type LinkMachine = { id: string; name: string; active: boolean; is_pinball: boolean; stern_machine_id: number | null };
export type LinkSternMachine = { stern_machine_id: number; title: string; model: string | null; image: string | null };

export async function loadLinks(locationId: string | null) {
  const sb = supabaseAdmin();
  const [p, l, s] = await Promise.all([
    sb.from("profiles").select("id, name, stern_username, is_bot").order("name"),
    sb.from("locations").select("id, name").order("name"),
    sb.from("stern_machines").select("stern_machine_id, title, model, image").order("title"),
  ]);
  check(p.error);
  check(l.error);
  if (s.error) throw new SternTablesMissing("supabase_stern.sql");

  let machines: LinkMachine[] = [];
  if (locationId) {
    const m = await sb
      .from("location_machines")
      .select("id, name, active, is_pinball, stern_machine_id")
      .eq("location_id", locationId)
      .order("sort_order")
      .order("created_at");
    check(m.error);
    machines = ((m.data || []) as Partial<LinkMachine>[]).map((x) => ({
      id: String(x.id),
      name: String(x.name || ""),
      active: x.active !== false,
      is_pinball: x.is_pinball !== false,
      stern_machine_id: x.stern_machine_id ?? null,
    }));
  }

  return {
    profiles: ((p.data || []) as LinkProfile[]).map((x) => ({ ...x, is_bot: Boolean(x.is_bot) })),
    locations: (l.data || []) as LinkLocation[],
    machines,
    sternMachines: (s.data || []) as LinkSternMachine[],
    knownNames: await knownSternNames(),
  };
}

/** Stern-Namen, die die App schon irgendwo gesehen hat (Vorschläge beim Eintippen) */
async function knownSternNames(): Promise<string[]> {
  const sb = supabaseAdmin();
  const names = new Set<string>();
  const hs = await sb.from("stern_high_score_log").select("name").limit(2000);
  for (const r of (hs.data || []) as { name: string }[]) if (r.name && r.name.length > 3) names.add(r.name);
  const ev = await sb.from("stern_events").select("games").eq("with_me", true).limit(200);
  for (const e of (ev.data || []) as { games: LbGame[] }[]) {
    for (const g of e.games || []) for (const x of g.entries || []) if (x.username) names.add(x.username);
  }
  return [...names].sort((a, b) => a.localeCompare(b, "de"));
}

export async function setPlayerSternName(profileId: string, sternUsername: string | null): Promise<void> {
  const value = sternUsername?.trim() ? sternUsername.trim().slice(0, 60) : null;
  check((await supabaseAdmin().from("profiles").update({ stern_username: value }).eq("id", profileId)).error);
}

export async function setMachineSternId(locationMachineId: string, sternMachineId: number | null): Promise<void> {
  check((await supabaseAdmin().from("location_machines").update({ stern_machine_id: sternMachineId }).eq("id", locationMachineId)).error);
}
