"use client";
// 💡 Admin: LED-Streifen (WLED) – aktuelle Szene sehen, Preset von Hand schalten (eine Weile oder fest),
// zurück zur Automatik, Zuordnung Situation → Preset einstellen. Server: /api/light (Logik lib/lightScene.ts).
// Der Streifen selbst wird über eine Brücke im WLAN (PC an der Location, led-bruecke.ps1) geschaltet – sie fragt /api/public/light.

import { useCallback, useEffect, useState } from "react";
import {
  LIGHT_MAX_LEAD_SEC,
  LIGHT_SITUATIONS,
  lightPresetName,
  type LightDecision,
  type LightSettings,
  type LightSituation,
} from "@/lib/lightScene";

type Loc = { id: string; name: string };

/** Location mit LED-Streifen + Brücke – im Fenster immer vorausgewählt */
const LIGHT_HOME_LOCATION = "Flo";

const DURATIONS: { label: string; sec: number | null }[] = [
  { label: "30 s", sec: 30 },
  { label: "2 Min.", sec: 120 },
  { label: "10 Min.", sec: 600 },
  { label: "fest", sec: null },
];

function situationLabel(s: LightDecision["situation"]): string {
  if (s === "manual") return "✋ von Hand";
  return LIGHT_SITUATIONS.find((x) => x.id === s)?.label ?? "–";
}

export default function LightControlButton({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [locs, setLocs] = useState<Loc[]>([]);
  const [loc, setLoc] = useState<Loc | null>(null);
  const [settings, setSettings] = useState<LightSettings | null>(null);
  const [decision, setDecision] = useState<LightDecision | null>(null);
  const [dur, setDur] = useState<number | null>(30);
  const [showMap, setShowMap] = useState(false);
  const [mapDraft, setMapDraft] = useState<Record<string, string>>({});
  const [nameDraft, setNameDraft] = useState<Record<string, string>>({});
  const [leadDraft, setLeadDraft] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || locs.length) return;
    fetch("/api/locations/list", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        // Licht gibt es (bisher) nur bei der Heim-Location → die steht oben und ist vorausgewählt
        const l = ((j.locations ?? []) as Loc[])
          .filter((x) => x?.name)
          .sort((a, b) => Number(b.name === LIGHT_HOME_LOCATION) - Number(a.name === LIGHT_HOME_LOCATION));
        setLocs(l);
        if (l.length && !loc) setLoc(l[0]);
      })
      .catch(() => setMsg("Locations konnten nicht geladen werden"));
  }, [open, locs.length, loc]);

  const apply = useCallback((j: { settings?: LightSettings; decision?: LightDecision }, fillDrafts: boolean) => {
    if (j.decision) setDecision(j.decision);
    if (j.settings) {
      setSettings(j.settings);
      if (fillDrafts) {
        setMapDraft(Object.fromEntries(Object.entries(j.settings.map).map(([k, v]) => [k, v == null ? "" : String(v)])));
        setNameDraft({ ...j.settings.names });
        setLeadDraft(String(j.settings.leadSec));
      }
    }
  }, []);

  // aktuelle Szene alle 3 s neu (solange das Fenster offen ist)
  useEffect(() => {
    if (!open || !loc) return;
    let stop = false;
    let first = true;
    const load = () =>
      fetch(`/api/light?location=${encodeURIComponent(loc.name)}&ts=${Date.now()}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((j) => {
          if (stop) return;
          if (!j.ok) return setMsg(`⚠️ ${j.error ?? "Fehler"}`);
          apply(j, first);
          first = false;
        })
        .catch(() => undefined);
    load();
    const t = setInterval(load, 3000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [open, loc, apply]);

  async function post(body: Record<string, unknown>) {
    if (!loc) return null;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/light", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ location: loc.name, ...body }),
      });
      const j = await r.json().catch(() => ({}));
      if (!j.ok) setMsg(`⚠️ ${j.error ?? "Fehler"}`);
      else apply(j, false);
      return j;
    } finally {
      setBusy(false);
    }
  }

  // Knöpfe: alle Presets aus der Zuordnung + eigene Namen, sortiert
  const presets = settings
    ? Array.from(
        new Set([
          ...Object.values(settings.map).filter((v): v is number => v != null),
          ...Object.keys(settings.names).map(Number),
        ])
      ).sort((a, b) => a - b)
    : [];
  const manualLeft =
    decision?.situation === "manual" && decision.manualUntil != null ? Math.max(0, Math.round((decision.manualUntil - Date.now()) / 1000)) : null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          // beim Öffnen immer wieder die Heim-Location (steht als erste in der Liste)
          if (locs.length && loc?.id !== locs[0].id) {
            setLoc(locs[0]);
            setSettings(null);
            setDecision(null);
          }
          setOpen(true);
        }}
        className={"rounded-lg border bg-white/60 px-2 py-1 text-xs font-semibold text-amber-700 shadow-sm hover:bg-amber-50 " + className}
        title="LED-Streifen (WLED): Szene von Hand oder Automatik"
      >
        💡 Licht
      </button>
      {open ? (
        <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-black/40 p-3 sm:items-center" onClick={() => setOpen(false)}>
          <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div className="text-lg font-black">💡 LED-Licht</div>
              <button type="button" className="rounded-full bg-neutral-100 px-2.5 py-1 text-sm" onClick={() => setOpen(false)}>
                ✕
              </button>
            </div>
            <label className="block text-sm">
              <span className="text-xs text-neutral-500">Location</span>
              <select
                className="mt-1 h-9 w-full rounded-lg border px-2"
                value={loc?.id ?? ""}
                onChange={(e) => {
                  setLoc(locs.find((l) => l.id === e.target.value) ?? null);
                  setSettings(null);
                  setDecision(null);
                }}
              >
                {locs.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>

            {/* Jetzt */}
            <div className="rounded-xl border bg-amber-50 px-3 py-2 text-sm">
              <div className="text-xs text-neutral-500">Gerade aktiv</div>
              {decision && settings ? (
                <div className="font-bold">
                  {decision.preset != null ? `${decision.preset} · ${lightPresetName(settings, decision.preset)}` : "– (nichts zugeordnet)"}
                  <span className="ml-2 font-normal text-neutral-600">
                    {situationLabel(decision.situation)}
                    {decision.situation === "manual" ? (manualLeft != null ? ` · noch ${manualLeft} s` : " · fest") : ""}
                  </span>
                </div>
              ) : (
                <div className="text-neutral-500">lädt …</div>
              )}
              {decision?.situation === "manual" ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => post({ auto: true })}
                  className="mt-2 rounded-lg bg-amber-600 px-3 py-1 text-xs font-bold text-white disabled:opacity-40"
                >
                  🔄 zurück zur Automatik
                </button>
              ) : null}
            </div>

            {/* Von Hand */}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-xs font-semibold text-neutral-600">Von Hand schalten</span>
                <div className="flex gap-1">
                  {DURATIONS.map((d) => (
                    <button
                      key={d.label}
                      type="button"
                      onClick={() => setDur(d.sec)}
                      className={
                        "rounded-full border px-2 py-0.5 text-[11px] font-semibold " +
                        (dur === d.sec ? "border-amber-600 bg-amber-600 text-white" : "bg-white text-neutral-600")
                      }
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {presets.map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={busy || !settings}
                    onClick={() => post({ manual: { preset: p, sec: dur } })}
                    className={
                      "truncate rounded-lg border px-2 py-1.5 text-left text-xs font-semibold hover:bg-amber-50 disabled:opacity-40 " +
                      (decision?.preset === p ? "border-amber-500 bg-amber-100" : "bg-white")
                    }
                  >
                    <span className="mr-1 tabular-nums text-amber-700">{p}</span>
                    {settings ? lightPresetName(settings, p) : ""}
                  </button>
                ))}
              </div>
            </div>

            {/* Vorlauf */}
            {settings ? (
              <div className="rounded-xl border px-3 py-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-neutral-600">⏩ Vorlauf</span>
                  <input
                    inputMode="numeric"
                    className="h-7 w-12 rounded border px-1 text-center tabular-nums"
                    value={leadDraft}
                    onChange={(e) => setLeadDraft(e.target.value.replace(/\D/g, "").slice(0, 2))}
                  />
                  <span className="text-neutral-600">Sekunden</span>
                  <button
                    type="button"
                    disabled={busy || leadDraft === "" || Number(leadDraft) === settings.leadSec}
                    onClick={async () => {
                      const j = await post({ leadSec: Number(leadDraft) });
                      if (j?.ok) {
                        setLeadDraft(String(j.settings?.leadSec ?? leadDraft));
                        setMsg("✅ Vorlauf gespeichert");
                      }
                    }}
                    className="ml-auto rounded-lg border px-2 py-0.5 font-semibold disabled:opacity-40"
                  >
                    💾 speichern
                  </button>
                </div>
                <div className="mt-1 text-[11px] text-neutral-500">
                  So viel früher schalten die vorhersehbaren Wechsel (Timer grün/orange/rot, Timer abgelaufen, La-Ola), weil Brücke + WLED
                  ein paar Sekunden brauchen. 0–{LIGHT_MAX_LEAD_SEC} s. Highscores &amp; Co. kommen weiter sofort.
                </div>
              </div>
            ) : null}

            {/* Zuordnung */}
            <div>
              <button type="button" onClick={() => setShowMap((v) => !v)} className="text-xs font-semibold text-neutral-600 underline">
                {showMap ? "▾" : "▸"} Automatik: welche Situation → welches Preset
              </button>
              {showMap && settings ? (
                <div className="mt-2 space-y-1">
                  {LIGHT_SITUATIONS.map((s) => (
                    <div key={s.id} className="flex items-center gap-2 text-xs">
                      <span className="min-w-0 flex-1 truncate">{s.label}</span>
                      <input
                        inputMode="numeric"
                        className="h-7 w-14 rounded border px-1 text-center tabular-nums"
                        placeholder="aus"
                        value={mapDraft[s.id] ?? ""}
                        onChange={(e) => setMapDraft((d) => ({ ...d, [s.id]: e.target.value.replace(/\D/g, "").slice(0, 3) }))}
                      />
                      <input
                        className="h-7 w-28 rounded border px-1"
                        placeholder="Name"
                        value={(() => {
                          const n = mapDraft[s.id];
                          return n ? nameDraft[n] ?? "" : "";
                        })()}
                        disabled={!mapDraft[s.id]}
                        onChange={(e) => {
                          const n = mapDraft[s.id];
                          if (n) setNameDraft((d) => ({ ...d, [n]: e.target.value.slice(0, 30) }));
                        }}
                      />
                    </div>
                  ))}
                  <div className="text-[11px] text-neutral-500">
                    Leer = Situation aus. Oben = wichtiger (z. B. La-Ola vor Timer). Name leer = Standard-Name.
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      const map: Partial<Record<LightSituation, number | null>> = {};
                      for (const s of LIGHT_SITUATIONS) map[s.id] = mapDraft[s.id] ? Number(mapDraft[s.id]) : null;
                      const names = Object.fromEntries(Object.entries(nameDraft).filter(([, v]) => v.trim()));
                      const j = await post({ map, names });
                      if (j?.ok) setMsg("✅ Zuordnung gespeichert");
                    }}
                    className="rounded-lg border px-3 py-1 text-xs font-semibold"
                  >
                    💾 Zuordnung speichern
                  </button>
                </div>
              ) : null}
            </div>

            <div className="text-[11px] text-neutral-500">
              Der Streifen schaltet über die LED-Brücke (PC an der Location), die alle 3 s nachfragt – ohne Brücke ändert sich hier nur die Anzeige.
            </div>
            {msg ? <div className="text-sm">{msg}</div> : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
