"use client";

// 🗺️ Admin → Abenteuer: Karten bearbeiten. Orte auf der Karte ziehen, antippen zum Bearbeiten (Name, Art, Gegner,
// Belohnung, Voraussetzung, Speichern/Heilen, Wunsch-Flipper/Tags), Wege mit Gefahr (🟢/🟡/🔴).
// Gespeichert wird die ganze Karte (POST /api/adventure/maps). Laufende Abenteuer nutzen sofort den neuen Stand.

import AdventureTestModeToggle from "@/components/AdventureTestModeToggle";
import { useEffect, useMemo, useState } from "react";
import AdventureMapView from "@/components/AdventureMapView";
import { KUGELTAL_TERRAIN, TERRAIN_KINDS, newTerrain, terrainKindDef } from "@/lib/adventureTerrain";
import {
  ADV_BOT_KINDS,
  ADV_ITEMS,
  ADV_PLACE_TYPES,
  ADV_STYLES,
  GROUP_ENEMY_PCT,
  advStyleDef as advStyleDefOf,
  challengeModeText,
  KUGELTAL,
  MAP_H,
  MAP_W,
  type AdvBotKind,
  type AdvDanger,
  type AdvMapData,
  type AdvPlace,
  type AdvPlaceType,
  type AdvStyle,
} from "@/lib/adventure";
import { PLAY_MINUTE_OPTIONS } from "@/lib/playMinutes";
import AdventureRoomsEditor from "@/components/AdventureRoomsEditor";
import AdventurePricesEditor from "@/components/AdventurePricesEditor";
import AdventureMagicEditor, { DEFAULT_MAGIC } from "@/components/AdventureMagicEditor";
import { ADV_GEAR, ADV_SPELLS, ELEMENTS, HERO_SPELLS, RARITY_ICON, type AdvElement, type AdvShopSize, type AdvSpellKey } from "@/lib/adventureItems";
import { MACHINE_TAGS } from "@/lib/machineTags";

type MapRow = { id: string | null; name: string; chapter: number; active: boolean; data: AdvMapData };

const inp = "h-9 w-full rounded-lg border px-2 text-sm";
const lbl = "block text-[11px] font-medium text-neutral-500";

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

export default function AdventureMapsAdmin() {
  const [maps, setMaps] = useState<MapRow[]>([]);
  const [idx, setIdx] = useState(0);
  const [draft, setDraft] = useState<MapRow | null>(null);
  const [dirty, setDirty] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  // 🏞️ Landschaft bearbeiten (Griffe auf der Karte) + angetipptes Gelände-Teil
  const [terrainEdit, setTerrainEdit] = useState(false);
  const [selT, setSelT] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  async function load(keepId?: string | null) {
    setErr(null);
    try {
      const r = await fetch(`/api/adventure/maps?ts=${Date.now()}`, { cache: "no-store" });
      const j = await r.json();
      if (!j?.ok) {
        setErr(j?.error ?? "Karten konnten nicht geladen werden");
        return;
      }
      const list = (j.maps ?? []) as MapRow[];
      setMaps(list);
      const i = keepId ? Math.max(0, list.findIndex((m) => m.id === keepId)) : 0;
      setIdx(i);
      setDraft(list[i] ? clone(list[i]) : null);
      setDirty(false);
    } catch {
      setErr("Karten konnten nicht geladen werden");
    }
  }
  useEffect(() => {
    load();
  }, []);

  const place = useMemo(() => draft?.data.places.find((p) => p.id === sel) ?? null, [draft, sel]);

  function update(fn: (d: MapRow) => void) {
    setDraft((cur) => {
      if (!cur) return cur;
      const d = clone(cur);
      fn(d);
      return d;
    });
    setDirty(true);
    setOkMsg(null);
  }
  function updPlace(fn: (p: AdvPlace) => void) {
    if (!sel) return;
    update((d) => {
      const p = d.data.places.find((x) => x.id === sel);
      if (p) fn(p);
    });
  }

  async function save() {
    if (!draft) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/adventure/maps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.ok) setErr(j?.error ?? "Speichern fehlgeschlagen");
      else {
        await load(String(j.id));
        setOkMsg("✅ Gespeichert");
      }
    } finally {
      setBusy(false);
    }
  }

  function switchTo(i: number) {
    if (dirty && !confirm("Ungespeicherte Änderungen verwerfen?")) return;
    setIdx(i);
    setDraft(maps[i] ? clone(maps[i]) : null);
    setDirty(false);
    setSel(null);
  }

  function addPlace() {
    if (!draft) return;
    let n = draft.data.places.length + 1;
    while (draft.data.places.some((p) => p.id === `ort-${n}`)) n++;
    const id = `ort-${n}`;
    update((d) => {
      d.data.places.push({
        id,
        name: `Neuer Ort ${n}`,
        icon: "📍",
        x: Math.round(MAP_W / 2),
        y: Math.round(MAP_H / 2),
        type: "empty",
        text: "",
        enemies: [],
        style: "matchplay",
        playMinutes: null,
        rewardGold: 0,
        rewardXp: 0,
        rewardItem: null,
        requiresWins: 0,
        requiresItem: null,
        save: false,
        healHearts: 0,
        healCost: 0,
        repeat: "once",
        final: false,
        wishMachine: null,
        wishTags: [],
        shop: "none",
        teach: [],
        rewardSpell: null,
        noRetreat: false,
        together: false,
        random: null,
        timeTight: 100,
        rooms: null,
        challenge: null,
        board: false,
      });
    });
    setSel(id);
  }

  function deletePlace() {
    if (!place || !draft) return;
    if (draft.data.start === place.id) {
      alert("Das ist der Startort – erst einen anderen Startort wählen.");
      return;
    }
    if (!confirm(`„${place.name}“ mit allen Wegen löschen?`)) return;
    const id = place.id;
    update((d) => {
      d.data.places = d.data.places.filter((p) => p.id !== id);
      d.data.paths = d.data.paths.filter((q) => q.from !== id && q.to !== id);
    });
    setSel(null);
  }

  if (err && !draft) return <div className="text-sm text-red-600">{err}</div>;
  if (!draft) return <div className="text-sm text-neutral-500">Lade Karten …</div>;

  const others = draft.data.places.filter((p) => p.id !== sel);
  const myPaths = sel ? draft.data.paths.filter((q) => q.from === sel || q.to === sel) : [];
  const nameOf = (id: string) => draft.data.places.find((p) => p.id === id)?.name ?? id;

  return (
    <div className="space-y-3">
      {/* 🧪 Testmodus: ⏪ Zurück im Abenteuer an/aus */}
      <AdventureTestModeToggle />
      {/* Kartenwahl */}
      <div className="flex flex-wrap items-center gap-2">
        {maps.map((m, i) => (
          <button
            key={m.id ?? i}
            type="button"
            onClick={() => switchTo(i)}
            className={"rounded-full border px-3 py-1 text-sm " + (i === idx ? "border-indigo-300 bg-indigo-50 font-semibold" : "bg-white")}
          >
            Kap. {m.chapter}: {m.name} {m.active ? "" : "· aus"}
          </button>
        ))}
        <button
          type="button"
          className="rounded-full border border-dashed px-3 py-1 text-sm text-neutral-600"
          onClick={() => {
            if (dirty && !confirm("Ungespeicherte Änderungen verwerfen?")) return;
            setDraft({ id: null, name: "Neue Karte", chapter: (maps[maps.length - 1]?.chapter ?? 0) + 1, active: false, data: clone(KUGELTAL.data) });
            setIdx(-1);
            setDirty(true);
            setSel(null);
          }}
        >
          ＋ Neue Karte (Vorlage Kugeltal)
        </button>
      </div>

      {/* Kopf der Karte */}
      <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_6rem_minmax(0,1fr)_auto]">
        <label className={lbl}>
          Name
          <input className={inp} value={draft.name} onChange={(e) => update((d) => void (d.name = e.target.value))} />
        </label>
        <label className={lbl}>
          Kapitel
          <input
            type="number"
            className={inp}
            value={draft.chapter}
            onChange={(e) => update((d) => void (d.chapter = Math.max(1, Number(e.target.value) || 1)))}
          />
        </label>
        <label className={lbl}>
          🚩 Startort
          <select className={inp} value={draft.data.start} onChange={(e) => update((d) => void (d.data.start = e.target.value))}>
            {draft.data.places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.icon} {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input type="checkbox" checked={draft.active} onChange={(e) => update((d) => void (d.active = e.target.checked))} />
          spielbar
        </label>
      </div>
      {/* 💰 Preise dieser Karte (Händler, Tempel, Herz des Flippers) */}
      <AdventurePricesEditor data={draft.data} onChange={(prices) => update((d) => void (d.data.prices = prices))} />
      {/* 👥 Gruppen-Zuschlag dieser Karte */}
      <label className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-100 bg-indigo-50/60 px-3 py-2 text-sm">
        <span className="font-semibold">👥 Gruppen-Zuschlag</span>
        <input
          type="number"
          min={0}
          max={50}
          className="h-9 w-20 rounded-lg border px-2 text-right"
          value={draft.data.groupPct ?? GROUP_ENEMY_PCT}
          onChange={(e) => update((d) => void (d.data.groupPct = Math.max(0, Math.min(50, Math.round(Number(e.target.value) || 0)))))}
        />
        <span>%</span>
        <span className="text-xs text-neutral-500">
          Nur wenn zu zweit gespielt wird: Gegner-Scores um so viel stärker, Time-Attack-Limits um so viel knapper (zusätzlich, außerhalb der 30-%-Grenze). 0 = kein
          Ausgleich. Standard {GROUP_ENEMY_PCT} %.
        </span>
      </label>
      <div>
        <button
          type="button"
          className="text-xs font-semibold text-indigo-600 hover:underline"
          onClick={() => {
            if (!confirm("Orte und Wege dieser Karte durch die aktuelle Kugeltal-Vorlage ersetzen (mit Händlern, Gegner-Zaubern, Spielweisen)? Eigene Änderungen an der Karte gehen verloren – erst nach „Karte speichern“ endgültig.")) return;
            update((d) => void (d.data = clone(KUGELTAL.data)));
            setSel(null);
          }}
        >
          ↺ Kugeltal-Vorlage übernehmen
        </button>
      </div>

      <div className="grid gap-3">
        <div className="space-y-1">
          <AdventureMapView
            map={draft.data}
            world={null}
            selectedId={sel}
            onSelect={setSel}
            edit
            onMove={(id, x, y) =>
              update((d) => {
                const p = d.data.places.find((q) => q.id === id);
                if (p) {
                  p.x = x;
                  p.y = y;
                }
              })
            }
            terrainEdit={terrainEdit}
            selectedTerrain={selT}
            onSelectTerrain={setSelT}
            onMoveTerrain={(id, i, x, y) =>
              update((d) => {
                const t = d.data.terrain?.find((q) => q.id === id);
                if (!t) return;
                if (i < 0) {
                  t.x = x;
                  t.y = y;
                } else if (t.points[i]) t.points[i] = { x, y };
              })
            }
          />
          <div className="text-[11px] text-neutral-500">
            Orte antippen zum Bearbeiten, ziehen zum Verschieben. Wege: 🟢 sicher · 🟡 normal · 🔴 gefährlich (so oft passiert unterwegs etwas). Darunter: den angetippten Ort bearbeiten.
          </div>
          <button type="button" onClick={addPlace} className="rounded-lg border px-3 py-1.5 text-sm">
            ＋ Ort hinzufügen
          </button>

          {/* 🏞️ Landschaft (nur Optik) */}
          <div className="mt-2 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="text-sm font-bold text-emerald-900">🏞️ Landschaft</div>
              <label className="flex items-center gap-1 text-sm">
                <input type="checkbox" checked={terrainEdit} onChange={(e) => setTerrainEdit(e.target.checked)} />
                auf der Karte bearbeiten (Griffe ziehen)
              </label>
              <button
                type="button"
                className="text-xs font-semibold text-indigo-600 hover:underline"
                onClick={() => {
                  if ((draft.data.terrain?.length ?? 0) > 0 && !confirm("Landschaft durch die Kugeltal-Landschaft ersetzen? Orte und Wege bleiben unverändert.")) return;
                  update((d) => void (d.data.terrain = clone(KUGELTAL_TERRAIN)));
                  setSelT(null);
                }}
              >
                ↺ Kugeltal-Landschaft übernehmen
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {TERRAIN_KINDS.map((k) => (
                <button
                  key={k.kind}
                  type="button"
                  className="rounded-full border bg-white px-3 py-1 text-sm"
                  onClick={() => {
                    const t = newTerrain(k.kind, draft.data.terrain ?? [], MAP_W, MAP_H);
                    update((d) => void (d.data.terrain = [...(d.data.terrain ?? []), t]));
                    setSelT(t.id);
                    setTerrainEdit(true);
                  }}
                >
                  ＋ {k.icon} {k.label}
                </button>
              ))}
            </div>
            {(draft.data.terrain ?? []).length ? (
              <div className="space-y-1">
                {(draft.data.terrain ?? []).map((t) => {
                  const def = terrainKindDef(t.kind);
                  return (
                    <div
                      key={t.id}
                      className={"flex flex-wrap items-center gap-2 rounded-lg border px-2 py-1 text-sm " + (t.id === selT ? "border-amber-400 bg-amber-50" : "bg-white")}
                      onClick={() => setSelT(t.id)}
                    >
                      <span className="w-24 font-semibold">
                        {def.icon} {def.label}
                      </span>
                      <label className="flex items-center gap-1 text-xs text-neutral-600">
                        {t.kind === "river" ? "Breite" : "Größe"}
                        <input
                          type="range"
                          min={def.min}
                          max={def.max}
                          value={t.size}
                          onChange={(e) =>
                            update((d) => {
                              const x = d.data.terrain?.find((q) => q.id === t.id);
                              if (x) x.size = Number(e.target.value);
                            })
                          }
                        />
                      </label>
                      {t.kind === "river" ? (
                        <>
                          <button
                            type="button"
                            className="rounded border px-2 text-xs"
                            title="Punkt am Ende anhängen"
                            onClick={() =>
                              update((d) => {
                                const x = d.data.terrain?.find((q) => q.id === t.id);
                                if (!x || x.points.length >= 30) return;
                                const a = x.points[x.points.length - 1];
                                const b = x.points[x.points.length - 2] ?? { x: a.x - 60, y: a.y };
                                x.points.push({ x: Math.max(0, Math.min(MAP_W, a.x + (a.x - b.x))), y: Math.max(0, Math.min(MAP_H, a.y + (a.y - b.y))) });
                              })
                            }
                          >
                            ＋ Punkt
                          </button>
                          <button
                            type="button"
                            className="rounded border px-2 text-xs"
                            disabled={t.points.length <= 2}
                            title="letzten Punkt entfernen"
                            onClick={() =>
                              update((d) => {
                                const x = d.data.terrain?.find((q) => q.id === t.id);
                                if (x && x.points.length > 2) x.points.pop();
                              })
                            }
                          >
                            − Punkt
                          </button>
                        </>
                      ) : null}
                      <button
                        type="button"
                        className="ml-auto px-2 text-red-600"
                        title="entfernen"
                        onClick={(e) => {
                          e.stopPropagation();
                          update((d) => void (d.data.terrain = (d.data.terrain ?? []).filter((q) => q.id !== t.id)));
                          if (selT === t.id) setSelT(null);
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-xs text-neutral-500">Noch keine Landschaft – oben ein Teil hinzufügen oder die Kugeltal-Landschaft übernehmen.</div>
            )}
            <div className="text-[11px] text-neutral-500">
              Nur Optik, liegt immer unter Orten und Wegen und ist im Spiel immer sichtbar. Beim Fluss die nummerierten Punkte ziehen. Erst „Karte speichern“ macht es dauerhaft.
            </div>
          </div>
        </div>

        {/* Ort bearbeiten */}
        <div className="space-y-2 rounded-xl border bg-neutral-50 p-3">
          {!place ? (
            <div className="text-sm text-neutral-500">Einen Ort auf der Karte antippen.</div>
          ) : (
            <>
              <div className="grid grid-cols-[4rem_minmax(0,1fr)] gap-2">
                <label className={lbl}>
                  Icon
                  <input className={inp + " text-center text-lg"} value={place.icon} maxLength={4} onChange={(e) => updPlace((p) => void (p.icon = e.target.value))} />
                </label>
                <label className={lbl}>
                  Name
                  <input className={inp} value={place.name} onChange={(e) => updPlace((p) => void (p.name = e.target.value))} />
                </label>
              </div>
              <label className={lbl}>
                Art
                <select className={inp} value={place.type} onChange={(e) => updPlace((p) => void (p.type = e.target.value as AdvPlaceType))}>
                  {ADV_PLACE_TYPES.map((t) => (
                    <option key={t.type} value={t.type}>
                      {t.icon} {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className={lbl}>
                Beschreibung
                <textarea className="w-full rounded-lg border px-2 py-1 text-sm" rows={2} value={place.text} onChange={(e) => updPlace((p) => void (p.text = e.target.value))} />
              </label>

              {/* Gegner */}
              <div className="space-y-1 rounded-lg bg-white p-2">
                <div className="text-xs font-semibold">⚔️ Gegner (nacheinander)</div>
                {place.enemies.map((en, i) => (
                  // zwei Zeilen, damit alles lesbar bleibt: oben Icon + Name + ✕, unten Bot-Art + Elo
                  <div key={i} className="space-y-1 rounded-lg border border-neutral-100 p-1.5">
                    <div className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-1">
                      <input className={inp + " text-center"} value={en.icon} maxLength={4} onChange={(e) => updPlace((p) => void (p.enemies[i].icon = e.target.value))} />
                      <input className={inp} value={en.name} placeholder="Name" onChange={(e) => updPlace((p) => void (p.enemies[i].name = e.target.value))} />
                      <button type="button" className="px-2 text-red-600" title="Gegner entfernen" onClick={() => updPlace((p) => void p.enemies.splice(i, 1))}>
                        ✕
                      </button>
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-1">
                    <select className={inp} value={en.kind} onChange={(e) => updPlace((p) => void (p.enemies[i].kind = e.target.value as AdvBotKind))}>
                      {ADV_BOT_KINDS.map((k) => (
                        <option key={k.kind} value={k.kind}>
                          {k.icon} {k.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      className={inp}
                      value={en.elo}
                      step={50}
                      onChange={(e) => updPlace((p) => void (p.enemies[i].elo = Number(e.target.value) || 1400))}
                    />
                    </div>
                    {/* 🔮 Zauber des Gegners + wie oft (in % der Kämpfe) */}
                    <div className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-1">
                      <select
                        className={inp}
                        value={en.spell ?? ""}
                        onChange={(e) =>
                          updPlace((p) => {
                            p.enemies[i].spell = (e.target.value || null) as AdvSpellKey | null;
                            if (e.target.value && !p.enemies[i].spellChance) p.enemies[i].spellChance = 30;
                          })
                        }
                      >
                        <option value="">🔮 kein Zauber</option>
                        {ADV_SPELLS.map((x) => (
                          <option key={x.key} value={x.key}>
                            {x.icon} {x.name} – {x.hint}
                          </option>
                        ))}
                      </select>
                      {en.spell ? (
                        <label className="flex items-center gap-1 text-xs text-neutral-500" title="so oft wirkt er den Zauber">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step={10}
                            className={inp}
                            value={en.spellChance ?? 0}
                            onChange={(e) => updPlace((p) => void (p.enemies[i].spellChance = Math.max(0, Math.min(100, Number(e.target.value) || 0))))}
                          />
                          %
                        </label>
                      ) : null}
                    </div>
                    {/* 🔥🧊💀🌿 Element + 👑 Boss-Zuschlag */}
                    <div className="grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-1">
                      <select
                        className={inp}
                        value={en.element ?? ""}
                        onChange={(e) => updPlace((p) => void (p.enemies[i].element = (e.target.value || null) as AdvElement | null))}
                      >
                        <option value="">kein Element</option>
                        {ELEMENTS.map((x) => (
                          <option key={x.key} value={x.key}>
                            {x.icon} {x.name}
                          </option>
                        ))}
                      </select>
                      <label className="flex items-center gap-1 text-xs text-neutral-500" title="👑 Boss-Zuschlag auf seinen Score (zusätzlich zur ±30-%-Grenze)">
                        👑+
                        <input
                          type="number"
                          min={0}
                          max={200}
                          step={10}
                          className={inp}
                          value={en.bossPct ?? 0}
                          onChange={(e) => updPlace((p) => void (p.enemies[i].bossPct = Math.max(0, Math.min(200, Number(e.target.value) || 0))))}
                        />
                        %
                      </label>
                    </div>
                    {/* 🎁 Beute-Chance (leer = Standard) */}
                    <label className="flex items-center gap-2 text-xs text-neutral-500">
                      🎁 Beute-Chance
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={5}
                        placeholder="Standard"
                        className="h-8 w-24 rounded-lg border px-2 text-sm"
                        value={en.lootChance ?? ""}
                        onChange={(e) =>
                          updPlace((p) => void (p.enemies[i].lootChance = e.target.value === "" ? null : Math.max(0, Math.min(100, Number(e.target.value) || 0))))
                        }
                      />
                      % <span className="text-[10px]">(leer: normal 10 · ab Elo 2000: 25 · Boss: 100)</span>
                    </label>
                  </div>
                ))}
                <button
                  type="button"
                  className="text-xs font-semibold text-indigo-600"
                  onClick={() => updPlace((p) => void p.enemies.push({ name: "Gegner", icon: "👹", kind: "fixed", elo: 1400 }))}
                >
                  ＋ Gegner
                </button>
                {/* 🎲 Zufallsort */}
                <div className="space-y-1 rounded-lg border border-dashed border-neutral-200 p-2">
                  <label className="flex items-center gap-1 text-xs font-semibold">
                    <input
                      type="checkbox"
                      checked={!!place.random}
                      onChange={(e) =>
                        updPlace(
                          (p) => void (p.random = e.target.checked ? { count: 1, eloMin: 1300, eloMax: 1600, kinds: ["fixed", "gambler"] } : null)
                        )
                      }
                    />
                    🎲 Zufallsort – Gegner bei jedem Besuch neu auswürfeln (die Liste oben wird dann nicht benutzt)
                  </label>
                  {place.random ? (
                    <>
                      <div className="grid grid-cols-3 gap-2">
                        <label className={lbl}>
                          Anzahl
                          <input
                            type="number"
                            min={1}
                            max={4}
                            className={inp}
                            value={place.random.count}
                            onChange={(e) => updPlace((p) => void (p.random && (p.random.count = Math.max(1, Math.min(4, Number(e.target.value) || 1)))))}
                          />
                        </label>
                        <label className={lbl}>
                          Elo von
                          <input
                            type="number"
                            step={50}
                            className={inp}
                            value={place.random.eloMin}
                            onChange={(e) => updPlace((p) => void (p.random && (p.random.eloMin = Number(e.target.value) || 1300)))}
                          />
                        </label>
                        <label className={lbl}>
                          Elo bis
                          <input
                            type="number"
                            step={50}
                            className={inp}
                            value={place.random.eloMax}
                            onChange={(e) => updPlace((p) => void (p.random && (p.random.eloMax = Number(e.target.value) || 1600)))}
                          />
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {ADV_BOT_KINDS.map((k) => {
                          const on = place.random?.kinds.includes(k.kind) ?? false;
                          return (
                            <button
                              key={k.kind}
                              type="button"
                              onClick={() =>
                                updPlace((p) => {
                                  if (!p.random) return;
                                  p.random.kinds = on ? p.random.kinds.filter((x) => x !== k.kind) : [...p.random.kinds, k.kind];
                                })
                              }
                              className={"rounded-full border px-2 py-0.5 text-xs " + (on ? "border-indigo-300 bg-indigo-100" : "bg-white text-neutral-600")}
                            >
                              {k.icon} {k.label}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  ) : null}
                </div>
                {place.enemies.length ? (
                  <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
                    <label className={lbl}>
                      Spielweise
                      <select
                        className={inp}
                        value={place.style}
                        onChange={(e) =>
                          updPlace((p) => {
                            p.style = e.target.value as AdvStyle;
                            p.playMinutes = p.style === "rotation" ? p.playMinutes ?? 10 : null;
                          })
                        }
                      >
                        {ADV_STYLES.map((x) => (
                          <option key={x.style} value={x.style}>
                            {x.icon} {x.label}
                          </option>
                        ))}
                      </select>
                      <span className="mt-0.5 block text-[11px] font-normal text-neutral-500">{advStyleDefOf(place.style).hint}</span>
                    </label>
                    {place.style === "timeplay" ? (
                      <label className={lbl} title="⏱️ so viel % vom normalen Zeitlimit (leicht 3 / mittel 5 / schwer 8 min bzw. euer Ø + 20 %)">
                        ⏱️ Zeit %
                        <input
                          type="number"
                          min={30}
                          max={200}
                          step={5}
                          className={inp}
                          value={place.timeTight}
                          onChange={(e) => updPlace((p) => void (p.timeTight = Math.max(30, Math.min(200, Number(e.target.value) || 100))))}
                        />
                      </label>
                    ) : null}
                    {place.style === "rotation" ? (
                      <label className={lbl}>
                        ⏱️ Spielzeit
                        <select className={inp} value={place.playMinutes ?? 10} onChange={(e) => updPlace((p) => void (p.playMinutes = Number(e.target.value)))}>
                          {PLAY_MINUTE_OPTIONS.map((m) => (
                            <option key={m} value={m}>
                              {m} min
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                  </div>
                ) : null}
                {place.enemies.length ? (
                  <div className="flex flex-wrap gap-3 text-xs">
                    <label className="flex items-center gap-1">
                      <input
                        type="radio"
                        checked={place.repeat === "once"}
                        onChange={() => updPlace((p) => void (p.repeat = "once"))}
                      />
                      👑 einmalig (bleibt besiegt)
                    </label>
                    <label className="flex items-center gap-1">
                      <input
                        type="radio"
                        checked={place.repeat === "respawn"}
                        onChange={() => updPlace((p) => void (p.repeat = "respawn"))}
                      />
                      🐀 Wiederkehrer
                    </label>
                    <label className="flex items-center gap-1">
                      <input type="checkbox" checked={place.final} onChange={(e) => updPlace((p) => void (p.final = e.target.checked))} />
                      🏁 Kapitel geschafft, wenn besiegt
                    </label>
                    <label className="flex items-center gap-1" title="Ein Matchplay-Match: du gegen alle (höchstens 3) – gewonnen nur mit Platz 1">
                      <input type="checkbox" checked={place.together} onChange={(e) => updPlace((p) => void (p.together = e.target.checked))} />
                      ⚔️ alle gleichzeitig
                    </label>
                    <label className="flex items-center gap-1" title="Wer hier ist, kommt erst raus, wenn alle Gegner besiegt sind – oder mit 🏃 Fluchttrank">
                      <input type="checkbox" checked={place.noRetreat} onChange={(e) => updPlace((p) => void (p.noRetreat = e.target.checked))} />
                      🚪 kein Rückzug
                    </label>
                  </div>
                ) : null}
              </div>

              {/* Belohnung + Voraussetzung */}
              <div className="grid grid-cols-3 gap-2">
                <label className={lbl}>
                  💰 Gold
                  <input type="number" className={inp} value={place.rewardGold} onChange={(e) => updPlace((p) => void (p.rewardGold = Number(e.target.value) || 0))} />
                </label>
                <label className={lbl}>
                  ⭐ je Sieg
                  <input type="number" className={inp} value={place.rewardXp} onChange={(e) => updPlace((p) => void (p.rewardXp = Number(e.target.value) || 0))} />
                </label>
                <label className={lbl}>
                  🎁 Gegenstand
                  <select className={inp} value={place.rewardItem ?? ""} onChange={(e) => updPlace((p) => void (p.rewardItem = e.target.value || null))}>
                    <option value="">–</option>
                    <optgroup label="Geschichte">
                      {ADV_ITEMS.filter((it) => it.key !== "ritterruestung").map((it) => (
                        <option key={it.key} value={it.key}>
                          {it.icon} {it.name}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Ausrüstung">
                      {ADV_GEAR.map((g) => (
                        <option key={g.key} value={g.key}>
                          {g.icon} {g.name} {RARITY_ICON[g.rarity]}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </label>
                <label className={lbl}>
                  🔒 braucht Siege
                  <input type="number" className={inp} value={place.requiresWins} onChange={(e) => updPlace((p) => void (p.requiresWins = Number(e.target.value) || 0))} />
                </label>
                <label className={lbl + " col-span-2"}>
                  🔒 braucht Gegenstand
                  <select className={inp} value={place.requiresItem ?? ""} onChange={(e) => updPlace((p) => void (p.requiresItem = e.target.value || null))}>
                    <option value="">–</option>
                    {ADV_ITEMS.map((it) => (
                      <option key={it.key} value={it.key}>
                        {it.icon} {it.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* 🎸 Herausforderung + 📋 Anschlagbrett */}
              <div className="space-y-1 rounded-lg border border-fuchsia-200 bg-white p-2">
                <label className="flex items-center gap-1 text-sm font-semibold">
                  <input
                    type="checkbox"
                    checked={!!place.challenge}
                    onChange={(e) =>
                      updPlace(
                        (p) =>
                          void (p.challenge = e.target.checked
                            ? { npc: "Straßenmusiker", npcIcon: "🎸", offer: "", kind: "score", scorePct: 15, fallbackScore: 30000000, stake: 0, rewardGold: 30, rewardItem: null, rewardSpell: null, reveal: false, repeat: "once" }
                            : null)
                      )
                    }
                  />
                  🎸 Herausforderung (Figur mit Angebot statt Kampf)
                </label>
                {place.challenge ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-[4rem_minmax(0,1fr)_minmax(0,1fr)] gap-2">
                      <label className={lbl}>
                        Icon
                        <input className={inp + " text-center"} value={place.challenge.npcIcon} maxLength={4} onChange={(e) => updPlace((p) => void (p.challenge && (p.challenge.npcIcon = e.target.value)))} />
                      </label>
                      <label className={lbl}>
                        Figur
                        <input className={inp} value={place.challenge.npc} onChange={(e) => updPlace((p) => void (p.challenge && (p.challenge.npc = e.target.value)))} />
                      </label>
                      <label className={lbl}>
                        Art
                        <select
                          className={inp}
                          value={place.challenge.kind}
                          onChange={(e) => updPlace((p) => void (p.challenge && (p.challenge.kind = e.target.value as "score" | "task" | "duel")))}
                        >
                          <option value="score">🎯 Score-Ziel</option>
                          <option value="task">📋 Aufgabe (Time-Attack)</option>
                          <option value="duel">⚔️ Duell (Gegner oben)</option>
                        </select>
                      </label>
                    </div>
                    <div className="text-xs font-semibold text-fuchsia-800">{challengeModeText(place)}</div>
                    <label className={lbl}>
                      Angebot (was die Figur sagt)
                      <input className={inp} value={place.challenge.offer} onChange={(e) => updPlace((p) => void (p.challenge && (p.challenge.offer = e.target.value)))} />
                    </label>
                    {place.challenge.kind === "score" ? (
                      <div className="grid grid-cols-2 gap-2">
                        <label className={lbl}>
                          Ziel: eigener Ø + %
                          <input type="number" className={inp} value={place.challenge.scorePct} onChange={(e) => updPlace((p) => void (p.challenge && (p.challenge.scorePct = Number(e.target.value) || 0)))} />
                        </label>
                        <label className={lbl}>
                          Ziel ohne Ø (fester Score)
                          <input type="number" step={1000000} className={inp} value={place.challenge.fallbackScore} onChange={(e) => updPlace((p) => void (p.challenge && (p.challenge.fallbackScore = Number(e.target.value) || 0)))} />
                        </label>
                        {/* 🎯 Ausnahmen je Flipper (anderes Punkteniveau, z. B. Royal Flush) */}
                        <div className="col-span-full space-y-1 rounded-lg border border-fuchsia-100 bg-white p-2">
                          <div className="text-xs font-semibold">🎯 Ausnahmen „ohne Ø“ je Flipper</div>
                          {(place.challenge.fallbackByMachine ?? []).map((x, i) => (
                            <div key={i} className="grid grid-cols-[minmax(0,1fr)_10rem_auto] items-center gap-1">
                              <input
                                className={inp}
                                placeholder="Flipper-Name (z. B. Royal Flush)"
                                value={x.machine}
                                onChange={(e) => updPlace((p) => void (p.challenge?.fallbackByMachine && (p.challenge.fallbackByMachine[i].machine = e.target.value)))}
                              />
                              <input
                                type="number"
                                className={inp}
                                value={x.score}
                                onChange={(e) => updPlace((p) => void (p.challenge?.fallbackByMachine && (p.challenge.fallbackByMachine[i].score = Number(e.target.value) || 0)))}
                              />
                              <button type="button" className="px-2 text-red-600" title="Ausnahme entfernen" onClick={() => updPlace((p) => void p.challenge?.fallbackByMachine?.splice(i, 1))}>
                                ✕
                              </button>
                            </div>
                          ))}
                          <button
                            type="button"
                            className="text-xs font-semibold text-indigo-600 hover:underline"
                            onClick={() =>
                              updPlace((p) => {
                                if (!p.challenge) return;
                                p.challenge.fallbackByMachine = [...(p.challenge.fallbackByMachine ?? []), { machine: "", score: 50000 }];
                              })
                            }
                          >
                            ＋ Ausnahme
                          </button>
                          <div className="text-[11px] text-neutral-500">Gilt nur, wenn der Held an diesem Flipper noch keinen Ø hat (unter 3 Scores).</div>
                        </div>
                      </div>
                    ) : null}
                    <div className="grid grid-cols-3 gap-2">
                      <label className={lbl}>
                        💰 Einsatz (0 = keiner)
                        <input type="number" className={inp} value={place.challenge.stake} onChange={(e) => updPlace((p) => void (p.challenge && (p.challenge.stake = Number(e.target.value) || 0)))} />
                      </label>
                      <label className={lbl}>
                        💰 Belohnung Gold
                        <input type="number" className={inp} value={place.challenge.rewardGold} onChange={(e) => updPlace((p) => void (p.challenge && (p.challenge.rewardGold = Number(e.target.value) || 0)))} />
                      </label>
                      <label className={lbl}>
                        Wiederholung
                        <select
                          className={inp}
                          value={place.challenge.repeat}
                          onChange={(e) =>
                            updPlace((p) => void (p.challenge && (p.challenge.repeat = e.target.value === "visit" || e.target.value === "visitOnce" ? e.target.value : "once")))
                          }
                        >
                          <option value="once">einmal – beliebig oft versuchen, bis geschafft</option>
                          <option value="visitOnce">einmal – je Besuch ein Versuch, bis geschafft</option>
                          <option value="visit">je Besuch – Belohnung jedes Mal</option>
                        </select>
                      </label>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className={lbl}>
                        🎁 Gegenstand
                        <select className={inp} value={place.challenge.rewardItem ?? ""} onChange={(e) => updPlace((p) => void (p.challenge && (p.challenge.rewardItem = e.target.value || null)))}>
                          <option value="">–</option>
                          {ADV_GEAR.map((g) => (
                            <option key={g.key} value={g.key}>
                              {g.icon} {g.name} {RARITY_ICON[g.rarity]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className={lbl}>
                        📜 Zauber
                        <select className={inp} value={place.challenge.rewardSpell ?? ""} onChange={(e) => updPlace((p) => void (p.challenge && (p.challenge.rewardSpell = e.target.value || null)))}>
                          <option value="">–</option>
                          {HERO_SPELLS.map((hs) => (
                            <option key={hs.key} value={hs.key}>
                              {hs.icon} {hs.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label className="flex items-center gap-1 text-xs">
                      <input type="checkbox" checked={place.challenge.reveal} onChange={(e) => updPlace((p) => void (p.challenge && (p.challenge.reveal = e.target.checked)))} />
                      🧭 Hinweis: deckt einen versteckten Ort auf
                    </label>
                  </div>
                ) : null}
                <label className="flex items-center gap-1 text-sm font-semibold">
                  <input type="checkbox" checked={place.board} onChange={(e) => updPlace((p) => void (p.board = e.target.checked))} />
                  📋 Anschlagbrett (3 Aufträge je Tag)
                </label>
              </div>

              {/* 🌀 Zauberpfad (Räume werden beim Betreten gewürfelt) */}
              <div className="space-y-1">
                <label className="flex items-center gap-1 text-sm font-semibold">
                  <input
                    type="checkbox"
                    checked={!!place.magic}
                    onChange={(e) =>
                      updPlace((p) => {
                        p.magic = e.target.checked ? JSON.parse(JSON.stringify(DEFAULT_MAGIC)) : null;
                        if (e.target.checked) p.rooms = null; // Zauberpfad statt fester Ortskarte
                      })
                    }
                  />
                  🌀 Zauberpfad (Räume bei jedem Betreten neu gewürfelt, Pfad-Wächter am Ende)
                </label>
                {place.magic ? <AdventureMagicEditor magic={place.magic} onChange={(m) => updPlace((p) => void (p.magic = m))} /> : null}
              </div>

              {/* 🏰 Ortskarte */}
              <div className={"space-y-1" + (place.magic ? " hidden" : "")}>
                <label className="flex items-center gap-1 text-sm font-semibold">
                  <input
                    type="checkbox"
                    checked={!!place.rooms}
                    onChange={(e) =>
                      updPlace(
                        (p) =>
                          void (p.rooms = e.target.checked
                            ? {
                                list: [
                                  { id: "eingang", name: "Eingang", icon: "🚪", x: 0, y: 1, type: "entry", text: "", enemies: [], together: false, treasureGold: 0, treasureItem: null, givesKey: null, trapHeart: false, trapGold: 0 },
                                ],
                                links: [],
                              }
                            : null)
                      )
                    }
                  />
                  🏰 Ortskarte (eigener Grundriss mit Räumen – die Gegner oben gelten dann nicht, sondern die in den Räumen)
                </label>
                {place.rooms ? <AdventureRoomsEditor rooms={place.rooms} onChange={(r) => updPlace((p) => void (p.rooms = r))} /> : null}
              </div>

              {/* 🏪 Händler */}
              <label className={lbl}>
                🛒 Händler hier
                <select className={inp} value={place.shop} onChange={(e) => updPlace((p) => void (p.shop = e.target.value as AdvShopSize))}>
                  <option value="none">kein Händler</option>
                  <option value="small">klein (Tränke + Einfaches)</option>
                  <option value="big">groß (wechselndes Angebot je Besuch)</option>
                </select>
              </label>

              {/* 📜 Zauber lehren / als Belohnung */}
              <div className="space-y-1">
                <div className={lbl}>📜 Zauber, die man hier lernen kann (z. B. Tempel)</div>
                <div className="flex flex-wrap gap-1">
                  {HERO_SPELLS.map((hs) => {
                    const on = place.teach.includes(hs.key);
                    return (
                      <button
                        key={hs.key}
                        type="button"
                        onClick={() => updPlace((p) => void (p.teach = on ? p.teach.filter((x) => x !== hs.key) : [...p.teach, hs.key]))}
                        className={"rounded-full border px-2 py-0.5 text-xs " + (on ? "border-indigo-300 bg-indigo-100 text-indigo-900" : "bg-white text-neutral-600")}
                      >
                        {hs.icon} {hs.name} ({hs.price})
                      </button>
                    );
                  })}
                </div>
                <label className={lbl}>
                  📜 Zauber als Belohnung (wenn alle Gegner hier besiegt sind)
                  <select className={inp} value={place.rewardSpell ?? ""} onChange={(e) => updPlace((p) => void (p.rewardSpell = e.target.value || null))}>
                    <option value="">–</option>
                    {HERO_SPELLS.map((hs) => (
                      <option key={hs.key} value={hs.key}>
                        {hs.icon} {hs.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Speichern / Heilen */}
              <div className="grid grid-cols-3 items-end gap-2">
                <label className="flex items-center gap-1 pb-2 text-sm">
                  <input type="checkbox" checked={place.save} onChange={(e) => updPlace((p) => void (p.save = e.target.checked))} />
                  💾 Speicherpunkt
                </label>
                <label className={lbl}>
                  ❤️ heilt
                  <select className={inp} value={place.healHearts} onChange={(e) => updPlace((p) => void (p.healHearts = Number(e.target.value)))}>
                    <option value={0}>nichts</option>
                    <option value={1}>1 Herz</option>
                    <option value={2}>2 Herzen</option>
                    <option value={99}>alle</option>
                  </select>
                </label>
                <label className={lbl}>
                  für Gold
                  <input type="number" className={inp} value={place.healCost} onChange={(e) => updPlace((p) => void (p.healCost = Number(e.target.value) || 0))} />
                </label>
              </div>

              {/* Flipper-Wunsch */}
              <div className="space-y-1">
                <label className={lbl}>
                  🎱 Wunschflipper (Name, optional)
                  <input
                    className={inp}
                    value={place.wishMachine ?? ""}
                    placeholder="z. B. Jaws Premium"
                    onChange={(e) => updPlace((p) => void (p.wishMachine = e.target.value || null))}
                  />
                </label>
                <div className={lbl}>🏷️ Wunsch-Tags (passt keiner: zufälliger Flipper mit Hinweis „🔄 Ausweich-Flipper“)</div>
                <div className="flex flex-wrap gap-1">
                  {MACHINE_TAGS.map((t) => {
                    const on = place.wishTags.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => updPlace((p) => void (p.wishTags = on ? p.wishTags.filter((x) => x !== t.id) : [...p.wishTags, t.id]))}
                        className={"rounded-full border px-2 py-0.5 text-xs " + (on ? "border-violet-300 bg-violet-100 text-violet-900" : "bg-white text-neutral-600")}
                      >
                        {t.icon} {t.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Wege */}
              <div className="space-y-1 rounded-lg bg-white p-2">
                <div className="text-xs font-semibold">🛤️ Wege von hier</div>
                {myPaths.map((q) => {
                  const other = q.from === sel ? q.to : q.from;
                  return (
                    <div key={`${q.from}-${q.to}`} className="flex items-center gap-2 text-sm">
                      <span className="min-w-0 flex-1 truncate">→ {nameOf(other)}</span>
                      <select
                        className="h-8 rounded-lg border px-1 text-xs"
                        value={q.danger}
                        onChange={(e) =>
                          update((d) => {
                            const x = d.data.paths.find((y) => y.from === q.from && y.to === q.to);
                            if (x) x.danger = e.target.value as AdvDanger;
                          })
                        }
                      >
                        <option value="safe">🟢 sicher</option>
                        <option value="normal">🟡 normal</option>
                        <option value="danger">🔴 gefährlich</option>
                      </select>
                      <button
                        type="button"
                        className="text-red-600"
                        title="Weg entfernen"
                        onClick={() => update((d) => void (d.data.paths = d.data.paths.filter((y) => !(y.from === q.from && y.to === q.to))))}
                      >
                        ✕
                      </button>
                    </div>
                  );
                })}
                <select
                  className="h-8 w-full rounded-lg border px-1 text-xs"
                  value=""
                  onChange={(e) => {
                    const to = e.target.value;
                    if (!to || !sel) return;
                    update((d) => void d.data.paths.push({ from: sel, to, danger: "normal" }));
                  }}
                >
                  <option value="">＋ Weg hinzufügen zu …</option>
                  {others
                    .filter((o) => !myPaths.some((q) => q.from === o.id || q.to === o.id))
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.icon} {o.name}
                      </option>
                    ))}
                </select>
              </div>

              <button type="button" onClick={deletePlace} className="text-xs font-semibold text-red-600">
                🗑 Ort löschen
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy || !dirty}
          onClick={save}
          className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white shadow disabled:opacity-40"
        >
          💾 Karte speichern
        </button>
        {dirty ? <span className="text-xs text-amber-700">ungespeicherte Änderungen</span> : null}
        {okMsg ? <span className="text-xs text-emerald-700">{okMsg}</span> : null}
        {err ? <span className="text-xs text-red-600">{err}</span> : null}
      </div>
    </div>
  );
}
