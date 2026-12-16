// 💾 Stern-Daten in Supabase (nur Server!) – Tabellen aus supabase_stern.sql
// - stern_machines:        aktueller Stand je Heimgerät
// - stern_high_score_log:  jeder neu gesehene Highscore-Eintrag (Doppelte ignoriert die DB)
// - stern_state:           Anmelde-Token + Infos zum letzten Abgleich

import { supabaseAdmin } from "@/lib/supabaseServer";
import type { SternToken } from "./auth";
import type { SternMachine } from "./homeMachines";

export class SternTablesMissing extends Error {
  constructor(file = "supabase_stern.sql") {
    super(`Die Stern-Tabellen fehlen noch – bitte ${file} im Supabase SQL-Editor ausführen`);
  }
}

function check(error: { code?: string; message?: string } | null): void {
  if (!error) return;
  if (error.code === "42P01" || error.code === "PGRST205" || /does not exist|could not find the table/i.test(error.message || "")) {
    throw new SternTablesMissing();
  }
  throw new Error(error.message || "Datenbankfehler");
}

// ---------- interner Zustand ----------

export async function deleteState(key: string): Promise<void> {
  const { error } = await supabaseAdmin().from("stern_state").delete().eq("key", key);
  check(error);
}

export async function readState<T>(key: string): Promise<T | null> {
  const { data, error } = await supabaseAdmin().from("stern_state").select("value").eq("key", key).maybeSingle();
  check(error);
  return (data?.value as T) ?? null;
}

export async function writeState(key: string, value: unknown): Promise<void> {
  const { error } = await supabaseAdmin()
    .from("stern_state")
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: "key" });
  check(error);
}

/**
 * 🔒 Feste Sperre: „Darf ich jetzt (wieder) bei Stern nachfragen?“ – für alle Browser, Server-Instanzen und den
 * Supabase-Wecker zusammen. Gibt genau EINEM Aufrufer true, wenn der letzte erfolgreiche Zugriff (value.at) älter als
 * gapMs ist, und trägt dabei gleich die neue Zeit ein. Die Datenbank prüft und schreibt in einem Schritt, deshalb
 * können zwei gleichzeitige Aufrufer nie beide durchrutschen.
 */
export async function claimGate(key: string, gapMs: number): Promise<boolean> {
  const sb = supabaseAdmin();
  const now = new Date();
  const value = { at: now.toISOString() };
  const cutoff = new Date(now.getTime() - gapMs).toISOString(); // gleiches ISO-Format → Textvergleich passt
  const upd = await sb
    .from("stern_state")
    .update({ value, updated_at: value.at })
    .eq("key", key)
    .lt("value->>at", cutoff)
    .select("key");
  check(upd.error);
  if (upd.data?.length) return true;
  // Noch keine Zeile? Dann anlegen – gibt es sie schon (Sperre gerade belegt), passiert nichts.
  const ins = await sb.from("stern_state").upsert({ key, value, updated_at: value.at }, { onConflict: "key", ignoreDuplicates: true }).select("key");
  check(ins.error);
  return Boolean(ins.data?.length);
}

/** Token aus der DB (oder null, wenn Tabelle fehlt / nichts gespeichert) */
export async function loadToken(): Promise<SternToken | null> {
  try {
    return await readState<SternToken>("auth");
  } catch {
    return null;
  }
}

/** Token in der DB merken (Fehler werden ignoriert – dann eben nur im Speicher) */
export async function saveToken(token: SternToken): Promise<void> {
  try {
    await writeState("auth", token);
  } catch {
    // ohne Tabelle läuft es trotzdem
  }
}

// ---------- Heimgeräte ----------

export type HomeSyncInfo = { at: string; machines: number; newHighScores: number; requests: number; error?: string };

/** Speichert den aktuellen Stand aller Heimgeräte + neue Highscore-Einträge. Liefert die Zahl neuer Einträge. */
export async function saveHomeMachines(machines: SternMachine[], at: string, firstSync: boolean): Promise<number> {
  const sb = supabaseAdmin();
  const rows = machines.map((m) => ({
    stern_machine_id: m.id,
    title: m.title,
    title_code: m.titleCode || null,
    model: m.model || null,
    online: m.online,
    last_played: m.lastPlayed,
    image: m.image,
    high_scores: m.highScores,
    alerts: m.alerts,
    updated_at: at,
  }));
  const up = await sb.from("stern_machines").upsert(rows, { onConflict: "stern_machine_id" });
  check(up.error);

  const log = machines.flatMap((m) =>
    m.highScores
      .filter((h) => h.score > 0)
      .map((h) => ({
        stern_machine_id: m.id,
        title: m.title,
        score: h.score,
        name: h.name || h.initials || "",
        rank_when_seen: h.rank,
        first_seen_at: at,
        from_first_sync: firstSync,
      }))
  );
  if (!log.length) return 0;
  const ins = await sb
    .from("stern_high_score_log")
    .upsert(log, { onConflict: "stern_machine_id,score,name", ignoreDuplicates: true })
    .select("id");
  check(ins.error);
  return ins.data?.length ?? 0;
}

type MachineRow = {
  stern_machine_id: number;
  title: string;
  title_code: string | null;
  model: string | null;
  online: boolean;
  last_played: string | null;
  image: string | null;
  high_scores: SternMachine["highScores"];
  alerts: SternMachine["alerts"];
  updated_at: string;
};

export async function loadHomeMachines(): Promise<SternMachine[]> {
  const { data, error } = await supabaseAdmin().from("stern_machines").select("*").order("title");
  check(error);
  return ((data || []) as MachineRow[]).map((r) => ({
    id: r.stern_machine_id,
    title: r.title,
    titleCode: r.title_code || "",
    model: r.model || "",
    online: r.online,
    lastPlayed: r.last_played,
    image: r.image,
    highScores: r.high_scores || [],
    alerts: r.alerts || [],
  }));
}

export type HighScoreLogRow = {
  stern_machine_id: number;
  title: string;
  score: number;
  name: string;
  rank_when_seen: number | null;
  first_seen_at: string;
};

/** Neueste Highscore-Einträge (für "Neu in der Highscore-Tabelle"); ohne die vom allerersten Abgleich */
export async function loadRecentHighScores(limit = 20): Promise<HighScoreLogRow[]> {
  const { data, error } = await supabaseAdmin()
    .from("stern_high_score_log")
    .select("stern_machine_id,title,score,name,rank_when_seen,first_seen_at")
    .eq("from_first_sync", false)
    .order("first_seen_at", { ascending: false })
    .order("score", { ascending: false })
    .limit(limit);
  check(error);
  return (data || []) as HighScoreLogRow[];
}
