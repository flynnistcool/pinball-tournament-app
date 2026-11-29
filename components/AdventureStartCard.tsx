"use client";

// 🗺️ Admin, Reiter "Erstellen": Abenteuer starten oder weiterspielen – Spieler wählen, Held anlegen (einmal),
// Karte, Spielweise und Location wählen. Legt über /api/adventure/start ein Abenteuer-Turnier an (oder gibt das
// laufende zurück) und öffnet es (onStarted).

import { useEffect, useRef, useState } from "react";
import { heroTitle, levelForXp, MAX_LEVEL, xpForLevel } from "@/lib/adventure";
import { DIFFICULTIES, type AdvDifficulty } from "@/lib/adventureEvents";

type Prof = { id: string; name: string; is_bot?: boolean | null };
type Hero = { id: string; name: string; xp: number; profile_id: string };
type RunInfo = {
  runId: string;
  code: string | null;
  mapId: string | null;
  mapName: string;
  status: string | null;
  createdAt: string | null;
  hearts: number | null;
  maxHearts: number | null;
  gold: number | null;
  finished: boolean;
  /** 👥 Namen der Mitspieler; asMate = ich bin Mitspieler (nicht Anführer) */
  party?: string[];
  asMate?: boolean;
  /** 👥 Anzahl Helden in der Gruppe */
  groupSize?: number;
};
type MapInfo = { id: string; name: string; chapter: number; active: boolean };

export default function AdventureStartCard({
  locations,
  defaultLocationId,
  onStarted,
}: {
  locations: readonly { id: string; name: string }[];
  defaultLocationId?: string | null;
  onStarted: (code: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  // ⬇️ beim Aufklappen und immer wenn darin weiter etwas aufklappt (Block wird höher):
  // ist die Seite nicht ganz unten, sanft nach ganz unten scrollen, damit man alles sieht.
  useEffect(() => {
    if (!open) return;
    const el = boxRef.current;
    if (!el) return;
    let lastH = 0;
    let t: number | undefined;
    const toBottom = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (max - window.scrollY > 4) window.scrollTo({ top: max, behavior: "smooth" });
    };
    const ro = new ResizeObserver(() => {
      const h = el.getBoundingClientRect().height;
      const grew = h > lastH + 2;
      lastH = h;
      if (!grew) return;
      window.clearTimeout(t);
      t = window.setTimeout(toBottom, 120); // kurz warten, bis das Aufklappen fertig ist
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      window.clearTimeout(t);
    };
  }, [open]);
  const [profiles, setProfiles] = useState<Prof[]>([]);
  const [profileId, setProfileId] = useState("");
  const [hero, setHero] = useState<Hero | null>(null);
  const [runs, setRuns] = useState<RunInfo[]>([]);
  const [heroLoading, setHeroLoading] = useState(false);
  const [heroName, setHeroName] = useState("");
  const [maps, setMaps] = useState<MapInfo[]>([]);
  const [mapId, setMapId] = useState("");
  const [locationId, setLocationId] = useState(defaultLocationId ?? "");
  const [difficulty, setDifficulty] = useState<AdvDifficulty>("normal");
  // 👥 Gruppe (Schritt 13a): ein Mitspieler mit eigenem Helden (vorerst höchstens 1)
  const [mateProfileId, setMateProfileId] = useState("");
  const [mateHero, setMateHero] = useState<Hero | null>(null);
  const [mateLoading, setMateLoading] = useState(false);
  useEffect(() => {
    setMateHero(null);
    if (!mateProfileId) return;
    let alive = true;
    setMateLoading(true);
    fetch(`/api/adventure/hero?profileId=${encodeURIComponent(mateProfileId)}&ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => alive && setMateHero(j?.ok ? j.hero ?? null : null))
      .catch(() => alive && setMateHero(null))
      .finally(() => alive && setMateLoading(false));
    return () => {
      alive = false;
    };
  }, [mateProfileId]);
  useEffect(() => {
    if (mateProfileId && mateProfileId === profileId) setMateProfileId("");
  }, [profileId, mateProfileId]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    fetch(`/api/profiles/list?ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setProfiles(Array.isArray(j?.profiles) ? j.profiles : []))
      .catch(() => setProfiles([]));
    fetch(`/api/adventure/maps?ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!j?.ok) {
          setErr(j?.error ?? "Karten konnten nicht geladen werden");
          return;
        }
        const list = (j.maps ?? []).filter((m: MapInfo) => m.active) as MapInfo[];
        setMaps(list);
        setMapId((cur) => cur || list[0]?.id || "");
      })
      .catch(() => setErr("Karten konnten nicht geladen werden"));
  }, [open]);

  async function loadHero(pid: string) {
    setHero(null);
    setRuns([]);
    if (!pid) return;
    setHeroLoading(true);
    try {
      const r = await fetch(`/api/adventure/hero?profileId=${encodeURIComponent(pid)}&ts=${Date.now()}`, { cache: "no-store" });
      const j = await r.json();
      if (!j?.ok) setErr(j?.error ?? "Held konnte nicht geladen werden");
      else {
        setHero(j.hero ?? null);
        setRuns(j.runs ?? []);
        const p = profiles.find((x) => x.id === pid);
        setHeroName(j.hero?.name ?? p?.name ?? "");
      }
    } finally {
      setHeroLoading(false);
    }
  }
  useEffect(() => {
    loadHero(profileId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  async function createHero() {
    if (!profileId || !heroName.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/adventure/hero", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId, name: heroName.trim() }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.ok) setErr(j?.error ?? "Held konnte nicht angelegt werden");
      else await loadHero(profileId);
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    if (!hero || !mapId) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/adventure/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ heroId: hero.id, mapId, locationId, difficulty, companionHeroIds: mateHero ? [mateHero.id] : [] }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.ok) setErr(j?.error ?? "Abenteuer konnte nicht gestartet werden");
      else onStarted(String(j.code));
    } finally {
      setBusy(false);
    }
  }

  const humans = profiles.filter((p) => !p.is_bot).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const openRun = runs.find((r) => r.mapId === mapId && r.status !== "finished");
  const level = levelForXp(hero?.xp ?? 0);
  const next = level >= MAX_LEVEL ? null : xpForLevel(level + 1);

  return (
    <div ref={boxRef} className="mt-6 rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 via-white to-white shadow-sm">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
        <span className="text-2xl">🗺️</span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Abenteuer</span>
          <span className="block text-xs text-neutral-500">Mit deinem Helden über die Karte ziehen – Kämpfe gegen Bots, Gold, Erfahrung, Speicherpunkte</span>
        </span>
        <span className={"text-neutral-400 transition-transform " + (open ? "rotate-90" : "")}>▸</span>
      </button>
      {open ? (
        <div className="space-y-3 border-t px-4 py-3">
          {err ? <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div> : null}

          <label className="block text-sm">
            <span className="text-xs text-neutral-500">Spieler</span>
            <select className="mt-1 h-10 w-full rounded-lg border px-2" value={profileId} onChange={(e) => setProfileId(e.target.value)}>
              <option value="">– wählen –</option>
              {humans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>

          {profileId && heroLoading ? <div className="text-sm text-neutral-500">Lade Held …</div> : null}

          {profileId && !heroLoading && !hero ? (
            <div className="space-y-2 rounded-xl bg-indigo-50 p-3">
              <div className="text-sm font-semibold">🦸 Noch kein Held – wie soll er heißen?</div>
              <div className="flex gap-2">
                <input
                  className="h-10 min-w-0 flex-1 rounded-lg border px-3"
                  value={heroName}
                  maxLength={30}
                  onChange={(e) => setHeroName(e.target.value)}
                  placeholder="Heldenname"
                />
                <button
                  type="button"
                  disabled={busy || !heroName.trim()}
                  onClick={createHero}
                  className="rounded-lg bg-indigo-600 px-3 text-sm font-bold text-white disabled:opacity-40"
                >
                  Held anlegen
                </button>
              </div>
              <div className="text-[11px] text-neutral-500">Der Held behält seine Erfahrung auf allen Karten.</div>
            </div>
          ) : null}

          {hero ? (
            <>
              <div className="rounded-xl bg-indigo-50 p-3">
                <div className="font-bold">
                  🦸 {hero.name} <span className="text-sm font-semibold text-indigo-700">· Stufe {level} {heroTitle(level)}</span>
                </div>
                <div className="text-xs text-neutral-500">
                  ⭐ {hero.xp}
                  {next ? ` / ${next} bis Stufe ${level + 1}` : " · höchste Stufe"}
                </div>
                {runs.length ? (
                  <div className="mt-2 space-y-1">
                    {runs.slice(0, 5).map((r) => (
                      <div key={r.runId} className="flex items-center gap-2 text-xs">
                        <span className="font-semibold">{r.mapName}</span>
                        {r.party?.length || (r.groupSize ?? 0) > 1 ? (
                          <span className="rounded-full bg-indigo-100 px-1.5 text-[11px] text-indigo-800">
                            👥 {r.party?.length ? `mit ${r.party.join(", ")}` : "zu zweit"}
                          </span>
                        ) : null}
                        <span className="text-neutral-500">
                          {r.finished || r.status === "finished" ? "🎉 geschafft" : `❤️ ${r.hearts ?? "?"}/${r.maxHearts ?? "?"} · 💰 ${r.gold ?? 0}`}
                        </span>
                        <button
                          type="button"
                          disabled={!r.code}
                          onClick={() => r.code && onStarted(r.code)}
                          className="ml-auto rounded bg-white px-2 py-0.5 font-semibold shadow-sm disabled:opacity-40"
                        >
                          {r.status === "finished" ? "ansehen" : "▶ weiter"}
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>

              <label className="block text-sm">
                <span className="text-xs text-neutral-500">Karte</span>
                <select className="mt-1 h-10 w-full rounded-lg border px-2" value={mapId} onChange={(e) => setMapId(e.target.value)}>
                  {maps.map((m) => (
                    <option key={m.id} value={m.id}>
                      Kapitel {m.chapter}: {m.name}
                    </option>
                  ))}
                </select>
              </label>

              {openRun ? (
                <div className="text-sm text-indigo-700">▶ Auf dieser Karte läuft schon ein Abenteuer – es geht dort weiter.</div>
              ) : (
                <>
                  <div className="text-[11px] text-neutral-500">
                    Die Spielweise (⚔️ Matchplay, 🔄 Round the Pinball, ⏱️ Time-Attack) legt jeder Ort selbst fest (Admin → Abenteuer).
                  </div>
                  <div className="text-sm">
                    <span className="text-xs text-neutral-500">🎚️ Schwierigkeit (für das ganze Abenteuer)</span>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {DIFFICULTIES.map((d) => (
                        <button
                          key={d.key}
                          type="button"
                          onClick={() => setDifficulty(d.key)}
                          className={
                            "rounded-xl border px-3 py-1.5 text-left " +
                            (difficulty === d.key ? "border-indigo-400 bg-indigo-50 font-semibold" : "bg-white")
                          }
                        >
                          <div>
                            {d.icon} {d.label}
                          </div>
                          <div className="text-[11px] font-normal text-neutral-500">{d.hint}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                  {/* 👥 Mitspieler (optional) */}
                  <div className="space-y-1 rounded-xl border border-indigo-100 bg-white p-2">
                    <label className="block text-sm">
                      <span className="text-xs text-neutral-500">👥 Mitspieler (optional – zu zweit, jeder mit eigenem Helden)</span>
                      <select className="mt-1 h-10 w-full rounded-lg border px-2" value={mateProfileId} onChange={(e) => setMateProfileId(e.target.value)}>
                        <option value="">– allein spielen –</option>
                        {humans
                          .filter((p) => p.id !== profileId)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    {mateProfileId && mateLoading ? <div className="text-xs text-neutral-500">Lade Held …</div> : null}
                    {mateProfileId && !mateLoading && !mateHero ? (
                      <div className="text-xs text-amber-700">
                        Hat noch keinen Helden – oben als Spieler wählen und einen Helden anlegen, dann hier dazunehmen.
                      </div>
                    ) : null}
                    {mateHero ? (
                      <div className="text-xs text-indigo-800">
                        🦸 {mateHero.name} · Stufe {levelForXp(mateHero.xp ?? 0)} {heroTitle(levelForXp(mateHero.xp ?? 0))} – eigene ❤️, Gold/Tasche gemeinsam.
                        Fällt einer auf 0 ❤️, ist für beide Game Over.
                      </div>
                    ) : null}
                  </div>
                  <label className="block text-sm">
                    <span className="text-xs text-neutral-500">Location (Flipper + Bot-Scores)</span>
                    <select className="mt-1 h-10 w-full rounded-lg border px-2" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                      <option value="">– wählen –</option>
                      {locations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}

              <button
                type="button"
                disabled={busy || !mapId || (!openRun && !locationId) || (!openRun && !!mateProfileId && !mateHero)}
                onClick={start}
                className="w-full rounded-xl bg-indigo-600 py-3 text-base font-bold text-white shadow hover:bg-indigo-700 disabled:opacity-40"
              >
                {openRun ? "▶ Abenteuer weiterspielen" : mateHero ? `👥 Abenteuer zu zweit starten` : "🗺️ Abenteuer starten"}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
