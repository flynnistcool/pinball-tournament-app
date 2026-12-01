// 🗺️ Abenteuer-Modus – Server-Hilfen (Datenbank). Spiellogik: lib/adventure.ts
// Spielstand: adventure_runs (supabase_adventure_runs.sql). Je Spielweise ein Turnier mit adventure_run_id
// (⚔️ Matchplay ohne Extraball · 🔄 RtP je Spielzeit · ⏱️ Time-Attack) – ein Turnier = eine Spielweise,
// damit Statistik (Ø/Bestwert je Punkteniveau) und Bots (rechnen mit Format/Extraball/Spielzeit) stimmen.

import { normalizeMachineTags } from "@/lib/machineTags";
import type { supabaseAdmin } from "@/lib/supabaseServer";
import { sha256, randomCode } from "@/lib/crypto";
import { extraballForced } from "@/lib/botRules";
import { KUGELTAL, advStyleDef, normalizeMap, parseState, type AdvMapData, type AdvState, type AdvStyle, syncLevelHearts, effectiveMap } from "@/lib/adventure";
import { copyAdventureFeed } from "@/lib/adventureFeed";

type Sb = ReturnType<typeof supabaseAdmin>;

export type AdvMapRow = { id: string; name: string; chapter: number; active: boolean; data: AdvMapData; updated_at: string | null };
export type AdvHeroRow = { id: string; profile_id: string; name: string; xp: number; hardcore: boolean; created_at: string | null; skills?: string[] };

/** ⭐ Fähigkeiten des Helden (supabase_adventure_skills.sql) – fehlt die Spalte, hat er einfach keine */
export async function loadHeroSkills(sb: Sb, heroId: string): Promise<string[]> {
  const { data, error } = await sb.from("adventure_heroes").select("skills").eq("id", heroId).maybeSingle();
  if (error || !data) return [];
  const v = (data as { skills?: unknown }).skills;
  return Array.isArray(v) ? v.map(String) : [];
}
export type AdvTournamentRow = { id: string; code: string; format: string | null; play_minutes: number | null; status: string | null };

const SQL_HINT = "supabase_adventure.sql + supabase_adventure_runs.sql ausgeführt?";

/** alle Karten – gibt es noch keine, wird "Das Kugeltal" einmal angelegt */
export async function loadMaps(sb: Sb): Promise<{ maps: AdvMapRow[]; error: string | null }> {
  const sel = () => sb.from("adventure_maps").select("id, name, chapter, active, data, updated_at").order("chapter").order("name");
  let { data, error } = await sel();
  if (error) return { maps: [], error: `Karten laden fehlgeschlagen (${SQL_HINT}): ${error.message}` };
  if (!data?.length) {
    const { error: insErr } = await sb.from("adventure_maps").insert({ name: KUGELTAL.name, chapter: KUGELTAL.chapter, data: KUGELTAL.data });
    if (insErr) return { maps: [], error: `Startkarte anlegen fehlgeschlagen: ${insErr.message}` };
    ({ data, error } = await sel());
    if (error) return { maps: [], error: error.message };
  }
  const maps: AdvMapRow[] = [];
  for (const r of (data ?? []) as { id: string; name: string; chapter: number; active: boolean; data: unknown; updated_at: string | null }[]) {
    const n = normalizeMap(r.data);
    if (n.ok) maps.push({ id: String(r.id), name: r.name, chapter: r.chapter, active: r.active, data: n.data, updated_at: r.updated_at });
  }
  return { maps, error: null };
}

export async function loadMap(sb: Sb, id: string): Promise<{ map: AdvMapRow | null; error: string | null }> {
  const { data, error } = await sb.from("adventure_maps").select("id, name, chapter, active, data, updated_at").eq("id", id).maybeSingle();
  if (error) return { map: null, error: `Karte laden fehlgeschlagen (${SQL_HINT}): ${error.message}` };
  if (!data) return { map: null, error: "Karte nicht gefunden" };
  const r = data as { id: string; name: string; chapter: number; active: boolean; data: unknown; updated_at: string | null };
  const n = normalizeMap(r.data);
  if (!n.ok) return { map: null, error: `Karte fehlerhaft: ${n.error}` };
  return { map: { id: String(r.id), name: r.name, chapter: r.chapter, active: r.active, data: n.data, updated_at: r.updated_at }, error: null };
}

export async function loadHeroByProfile(sb: Sb, profileId: string): Promise<{ hero: AdvHeroRow | null; error: string | null }> {
  const { data, error } = await sb
    .from("adventure_heroes")
    .select("id, profile_id, name, xp, hardcore, created_at")
    .eq("profile_id", profileId)
    .maybeSingle();
  if (error) return { hero: null, error: `Held laden fehlgeschlagen (${SQL_HINT}): ${error.message}` };
  return { hero: (data as AdvHeroRow | null) ?? null, error: null };
}

export type AdvRun = {
  id: string;
  status: string;
  locationId: string | null;
  updatedAt: string | null;
  map: AdvMapRow;
  state: AdvState;
  hero: AdvHeroRow;
  /** 👥 Mitspieler (ohne Anführer) */
  companions: AdvHeroRow[];
  tournaments: AdvTournamentRow[];
};

/** 🏷️ alle Flipper-Tags einer Location (für machbare Aufträge am Anschlagbrett); Fehler → undefined (= alle Tags) */
async function loadLocationTags(sb: Sb, locationId: string | null): Promise<string[] | undefined> {
  if (!locationId) return undefined;
  const { data, error } = await sb.from("location_machines").select("tags").eq("location_id", locationId);
  if (error) return undefined;
  const set = new Set<string>();
  for (const r of (data ?? []) as { tags?: unknown }[]) for (const t of normalizeMachineTags(r.tags)) set.add(t);
  return Array.from(set);
}

export async function loadRunById(sb: Sb, runId: string): Promise<{ run: AdvRun | null; error: string | null; status: number }> {
  const { data: r, error } = await sb
    .from("adventure_runs")
    .select("id, map_id, hero_id, location_id, state, status, updated_at")
    .eq("id", runId)
    .maybeSingle();
  if (error) return { run: null, error: `Abenteuer laden fehlgeschlagen (${SQL_HINT}): ${error.message}`, status: 500 };
  if (!r) return { run: null, error: "Abenteuer nicht gefunden", status: 404 };
  const row = r as { id: string; map_id: string | null; hero_id: string; location_id: string | null; state: unknown; status: string; updated_at: string | null };
  if (!row.map_id) return { run: null, error: "Die Karte dieses Abenteuers gibt es nicht mehr", status: 400 };
  const m = await loadMap(sb, row.map_id);
  if (!m.map) return { run: null, error: m.error ?? "Karte fehlt", status: 500 };
  const { data: h, error: hErr } = await sb
    .from("adventure_heroes")
    .select("id, profile_id, name, xp, hardcore, created_at")
    .eq("id", row.hero_id)
    .maybeSingle();
  if (hErr || !h) return { run: null, error: `Held fehlt: ${hErr?.message ?? "?"}`, status: 500 };
  const skills = await loadHeroSkills(sb, String((h as { id: string }).id));
  // 👥 Mitspieler der Gruppe
  const partyIds = (Array.isArray((row.state as { partyHeroIds?: unknown } | null)?.partyHeroIds)
    ? ((row.state as { partyHeroIds: unknown[] }).partyHeroIds as unknown[]).map(String)
    : []
  ).filter((id) => id !== String(row.hero_id));
  let companions: AdvHeroRow[] = [];
  if (partyIds.length) {
    const { data: cs } = await sb.from("adventure_heroes").select("id, profile_id, name, xp, hardcore, created_at").in("id", partyIds);
    const byId = new Map(((cs ?? []) as AdvHeroRow[]).map((c) => [String(c.id), c]));
    companions = partyIds.map((id) => byId.get(id)).filter((c): c is AdvHeroRow => !!c);
    for (const c of companions) c.skills = await loadHeroSkills(sb, String(c.id));
  }
  // ⭐ Fähigkeiten: je Held (Kampf, "Zäh") + alle zusammen (Gemeinsames: Preise, Gold, Zauber)
  const partySkills: Record<string, string[]> = { [String(row.hero_id)]: skills };
  for (const c of companions) partySkills[String(c.id)] = c.skills ?? [];
  const allSkills = Array.from(new Set(Object.values(partySkills).flat()));
  const { data: ts, error: tErr } = await sb
    .from("tournaments")
    .select("id, code, format, play_minutes, status")
    .eq("adventure_run_id", row.id)
    .order("created_at");
  if (tErr) return { run: null, error: tErr.message, status: 500 };
  // 🌀 Zauberpfade: gewürfelte Räume aus dem Spielstand in die Karte (alle Raum-Funktionen arbeiten dann wie bei Ortskarten)
  const st0 = parseState(row.state, m.map.data);
  return {
    run: {
      id: String(row.id),
      status: row.status,
      locationId: row.location_id,
      updatedAt: row.updated_at,
      map: { ...m.map, data: effectiveMap(m.map.data, st0.world) },
      // ❤️ Stufen-Herzen (+1 je 5 Stufen) beim Laden einrechnen – auch für alte Spielstände
      state: {
        ...syncLevelHearts(
          parseState(row.state, m.map.data),
          Number((h as { xp?: number | null }).xp ?? 0),
          companions.map((c) => ({ id: String(c.id), xp: Number(c.xp ?? 0) }))
        ),
        heroSkills: companions.length ? allSkills : skills,
        partySkills: companions.length ? partySkills : undefined,
        locationTags: await loadLocationTags(sb, row.location_id),
      },
      hero: { ...(h as AdvHeroRow), skills },
      companions,
      tournaments: (ts ?? []) as AdvTournamentRow[],
    },
    error: null,
    status: 200,
  };
}

/** Abenteuer über den Code eines seiner Turniere */
export async function loadRunByCode(sb: Sb, code: string): Promise<{ run: AdvRun | null; error: string | null; status: number }> {
  const { data: t, error } = await sb.from("tournaments").select("id, adventure_run_id").eq("code", code).maybeSingle();
  if (error) return { run: null, error: `Turnier laden fehlgeschlagen (${SQL_HINT}): ${error.message}`, status: 500 };
  if (!t) return { run: null, error: "Turnier nicht gefunden", status: 404 };
  const runId = (t as { adventure_run_id?: string | null }).adventure_run_id;
  if (!runId) return { run: null, error: "Kein Abenteuer", status: 400 };
  return loadRunById(sb, String(runId));
}

export async function saveRun(sb: Sb, runId: string, state: AdvState): Promise<string | null> {
  // heroSkills gehören zum Helden, nicht zum Spielstand → nicht mitspeichern
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { heroSkills, partySkills, locationTags, ...toSave } = state;
  const { error } = await sb
    .from("adventure_runs")
    .update({ state: toSave, status: state.finished ? "finished" : "active", updated_at: new Date().toISOString() })
    .eq("id", runId);
  return error ? `Spielstand speichern fehlgeschlagen: ${error.message}` : null;
}

/** 👥 Name für Erzähler/Ticker: allein der Held, in der Gruppe "Team Flo & Anna" (Einzahl, passt zu den Sätzen) */
export function teamName(run: Pick<AdvRun, "hero" | "companions">): string {
  return run.companions?.length ? `Team ${[run.hero.name, ...run.companions.map((c) => c.name)].join(" & ")}` : run.hero.name;
}

export async function addHeroXp(sb: Sb, heroId: string, xp: number): Promise<void> {
  if (!xp) return;
  const { data } = await sb.from("adventure_heroes").select("xp").eq("id", heroId).maybeSingle();
  const cur = Number((data as { xp?: number } | null)?.xp ?? 0);
  await sb.from("adventure_heroes").update({ xp: Math.max(0, cur + xp) }).eq("id", heroId); // ⏪ Zurück zieht wieder ab
}

function sameStyle(t: AdvTournamentRow, style: AdvStyle, minutes: number | null): boolean {
  if (t.status === "finished") return false;
  if (style === "rotation") return t.format === "rotation" && Number(t.play_minutes ?? 0) === Number(minutes ?? 0);
  return t.format === style;
}

/** Turnier dieser Spielweise im Abenteuer (vorhanden oder neu angelegt: Flipper der Location + Held als Spieler) */
export async function ensureStyleTournament(
  sb: Sb,
  run: Pick<AdvRun, "id" | "locationId" | "map" | "hero" | "tournaments"> & { companions?: AdvHeroRow[] },
  style: AdvStyle,
  minutes: number | null
): Promise<{ t: AdvTournamentRow | null; error: string | null }> {
  const hit = run.tournaments.find((t) => sameStyle(t, style, minutes));
  if (hit) return { t: hit, error: null };
  if (!run.locationId) return { t: null, error: "Das Abenteuer hat keine Location" };
  const def = advStyleDef(style);
  const { data: t, error } = await sb
    .from("tournaments")
    .insert({
      code: randomCode(6),
      name: `🗺️ ${run.map.name} · ${[run.hero.name, ...(run.companions ?? []).map((c) => c.name)].join(" & ")} · ${def.icon} ${def.label}${style === "rotation" && minutes ? ` ${minutes} min` : ""}`,
      admin_pin_hash: sha256("0000"),
      category: "🗺️ Abenteuer",
      match_size: 2,
      format: style,
      location_id: run.locationId,
      extraball: extraballForced(style), // RtP: immer mit Extraball; Matchplay: ohne
      ...(style === "rotation" && minutes ? { play_minutes: minutes } : {}),
      adventure_run_id: run.id,
    })
    .select("id, code, format, play_minutes, status")
    .single();
  if (error || !t) return { t: null, error: `Turnier anlegen fehlgeschlagen (${SQL_HINT}): ${error?.message ?? "?"}` };
  const tr = t as AdvTournamentRow;

  // Flipper der Location kopieren (nur Flipper)
  let lm: { name: string | null; active: boolean | null; icon_emoji: string | null; is_pinball?: boolean | null }[] = [];
  const withFlag = await sb.from("location_machines").select("name, active, icon_emoji, is_pinball").eq("location_id", run.locationId).order("sort_order");
  if (!withFlag.error) lm = (withFlag.data ?? []) as typeof lm;
  else {
    const plain = await sb.from("location_machines").select("name, active, icon_emoji").eq("location_id", run.locationId).order("sort_order");
    lm = (plain.data ?? []) as typeof lm;
  }
  const ms = lm.filter((x) => x.is_pinball !== false);
  if (!ms.length) return { t: null, error: "An dieser Location gibt es keine Flipper" };
  const { error: mErr } = await sb
    .from("machines")
    .insert(ms.map((x) => ({ tournament_id: tr.id, name: x.name, active: x.active, icon_emoji: x.icon_emoji ?? null })));
  if (mErr) return { t: null, error: `Flipper kopieren fehlgeschlagen: ${mErr.message}` };

  // Held(en) als Spieler (Name des Spielerprofils, damit Statistik/Profil passen) – 👥 Gruppe: alle Helden
  const heroes = [run.hero, ...(run.companions ?? [])];
  const { data: profs } = await sb.from("profiles").select("id, name").in("id", heroes.map((x) => x.profile_id));
  const nameOf = new Map(((profs ?? []) as { id: string; name: string | null }[]).map((x) => [String(x.id), x.name]));
  const { error: plErr } = await sb
    .from("players")
    .insert(heroes.map((x) => ({ tournament_id: tr.id, name: String(nameOf.get(String(x.profile_id)) ?? x.name), profile_id: x.profile_id })));
  if (plErr) return { t: null, error: `Spieler hinzufügen fehlgeschlagen: ${plErr.message}` };

  run.tournaments.push(tr);
  await copyAdventureFeed(sb, run.id, tr.id); // 📖 bisherige Geschichte in den Ticker des neuen Turniers
  return { t: tr, error: null };
}
