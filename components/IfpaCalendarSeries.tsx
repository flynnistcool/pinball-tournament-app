"use client";
// 📅 IFPA-Turnierkalender + 🏅 Meisterschafts-Serien (Reiter "🌍 IFPA")

import { useEffect, useMemo, useState } from "react";
import type { IfpaEvent, IfpaEventTry, IfpaRegion, IfpaSeries, IfpaStanding } from "@/lib/ifpaMore";
import { Flag } from "@/components/IfpaBadge";

const COUNTRIES: { name: string; label: string }[] = [
  { name: "Germany", label: "🇩🇪 Deutschland" },
  { name: "Austria", label: "🇦🇹 Österreich" },
  { name: "Switzerland", label: "🇨🇭 Schweiz" },
  { name: "Netherlands", label: "🇳🇱 Niederlande" },
  { name: "Belgium", label: "🇧🇪 Belgien" },
  { name: "Denmark", label: "🇩🇰 Dänemark" },
  { name: "Czech Republic", label: "🇨🇿 Tschechien" },
  { name: "Poland", label: "🇵🇱 Polen" },
  { name: "France", label: "🇫🇷 Frankreich" },
  { name: "United Kingdom", label: "🇬🇧 Großbritannien" },
];

const fmtDay = (iso: string) => {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" }) : iso;
};
const monthKey = (iso: string) => {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("de-DE", { month: "long", year: "numeric" }) : "?";
};

type Home = { label: string; lat: number; lng: number };

/** Luftlinie in km (Haversine) */
function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = (x: number) => (x * Math.PI) / 180;
  const dLat = r(b.lat - a.lat);
  const dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** 🏠 Heimatort (nur Admin): Koordinaten selbst eintragen – keine Adresse an fremde Dienste */
function HomeEditor({ home, onSaved }: { home: Home | null; onSaved: (h: Home | null) => void }) {
  const [edit, setEdit] = useState(false);
  const [label, setLabel] = useState(home?.label ?? "");
  const [coords, setCoords] = useState(home ? `${home.lat}, ${home.lng}` : "");
  const [msg, setMsg] = useState<string | null>(null);
  async function save() {
    // erlaubt "50.0175, 10.9367" · "50.0175 10.9367" · deutsch "50,0175 10,9367" / "50,0175; 10,9367"
    const nums = coords.match(/-?\d+(?:[.,]\d+)?/g) ?? [];
    const [lat, lng] = nums.length === 2 ? nums.map((x) => x.replace(",", ".")) : coords.split(/[,;\s]+/).filter(Boolean);
    if (!lat || !lng || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
      return setMsg("Bitte zwei Zahlen eintragen (Breite, Länge), z. B. 50.0175, 10.9367");
    }
    const r = await fetch("/api/ifpa/home", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label, lat, lng }),
    });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) return setMsg(j.error ?? "Fehler");
    setMsg(null);
    setEdit(false);
    onSaved(j.home);
  }
  if (!edit)
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-600">
        🏠{" "}
        {home ? (
          <>
            Entfernung ab <b>{home.label}</b> (Luftlinie) <span className="text-neutral-400">· {home.lat.toFixed(4)}, {home.lng.toFixed(4)}</span>
          </>
        ) : (
          "Kein Heimatort – Entfernung aus"
        )}
        <button type="button" className="underline" onClick={() => setEdit(true)}>
          {home ? "ändern" : "Heimatort eintragen"}
        </button>
        <span className="text-[10px] text-neutral-400">nur für Admins sichtbar</span>
      </div>
    );
  return (
    <div className="space-y-1 rounded-xl border bg-white p-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <input className="h-8 w-36 rounded-lg border px-2" placeholder="Name (z. B. Zuhause)" value={label} onChange={(e) => setLabel(e.target.value)} />
        <input className="h-8 w-52 rounded-lg border px-2" placeholder="Breite, Länge (z. B. 50.02, 10.93)" value={coords} onChange={(e) => setCoords(e.target.value)} />
        <button type="button" className="rounded-lg bg-indigo-600 px-3 py-1 font-semibold text-white" onClick={() => void save()}>
          Speichern
        </button>
        <button type="button" className="underline" onClick={() => setEdit(false)}>
          Abbrechen
        </button>
      </div>
      <div className="text-[11px] text-neutral-500">
        Koordinaten finden: Google Maps → Rechtsklick auf dein Haus → oberste Zeile (z. B. „50.0177, 10.9339“) anklicken = kopiert.
      </div>
      {msg ? <div className="text-red-600">{msg}</div> : null}
    </div>
  );
}

export function IfpaCalendar({ isAdmin = false }: { isAdmin?: boolean }) {
  const [home, setHome] = useState<Home | null>(null);
  const [radius, setRadius] = useState(0); // 0 = alle
  const [byDist, setByDist] = useState(false);
  useEffect(() => {
    if (!isAdmin) return;
    fetch(`/api/ifpa/home?ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setHome(j?.ok ? j.home ?? null : null))
      .catch(() => undefined);
  }, [isAdmin]);
  const distOf = (e: IfpaEvent): number | null =>
    isAdmin && home && e.lat != null && e.lng != null && (e.lat !== 0 || e.lng !== 0) ? kmBetween(home, { lat: e.lat, lng: e.lng }) : null;
  const [country, setCountry] = useState("Germany");
  const [days, setDays] = useState(180);
  const [events, setEvents] = useState<IfpaEvent[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [tries, setTries] = useState<IfpaEventTry[]>([]);

  useEffect(() => {
    let off = false;
    setEvents(null);
    setErr(null);
    fetch(`/api/ifpa/events?country=${encodeURIComponent(country)}&days=${days}&ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (off) return;
        if (!j.ok) setErr(j.error ?? "Fehler");
        else {
          setEvents(j.events ?? []);
          setTries(j.tries ?? []);
        }
      })
      .catch(() => !off && setErr("Kalender konnte nicht geladen werden"));
    return () => {
      off = true;
    };
  }, [country, days]);

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = (events ?? [])
      .filter((e) => !needle || [e.name, e.event, e.city, e.location, e.director].some((x) => String(x ?? "").toLowerCase().includes(needle)))
      .filter((e) => {
        if (!radius) return true;
        const km = distOf(e);
        return km !== null && km <= radius;
      });
    if (byDist) {
      // 🚗 nach Entfernung: eine Gruppe, nächste zuerst (ohne Koordinaten ans Ende)
      const sorted = list.slice().sort((a, b) => (distOf(a) ?? 1e9) - (distOf(b) ?? 1e9));
      return sorted.length ? ([["nach Entfernung", sorted]] as [string, IfpaEvent[]][]) : [];
    }
    const m = new Map<string, IfpaEvent[]>();
    for (const e of list) {
      const k = monthKey(e.start);
      m.set(k, [...(m.get(k) ?? []), e]);
    }
    return Array.from(m.entries());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, q, radius, byDist, home, isAdmin]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-lg font-black">📅 Kommende IFPA-Turniere</div>
        <select className="h-9 rounded-lg border px-2 text-sm" value={country} onChange={(e) => setCountry(e.target.value)}>
          {COUNTRIES.map((c) => (
            <option key={c.name} value={c.name}>
              {c.label}
            </option>
          ))}
        </select>
        <select className="h-9 rounded-lg border px-2 text-sm" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={30}>nächste 30 Tage</option>
          <option value={90}>nächste 3 Monate</option>
          <option value={180}>nächste 6 Monate</option>
          <option value={365}>nächstes Jahr</option>
        </select>
        <input className="h-9 w-40 rounded-lg border px-2 text-sm" placeholder="🔎 Ort / Name" value={q} onChange={(e) => setQ(e.target.value)} />
        {isAdmin && home ? (
          <>
            <select className="h-9 rounded-lg border px-2 text-sm" value={radius} onChange={(e) => setRadius(Number(e.target.value))}>
              <option value={0}>🚗 alle Entfernungen</option>
              <option value={50}>bis 50 km</option>
              <option value={100}>bis 100 km</option>
              <option value={200}>bis 200 km</option>
              <option value={300}>bis 300 km</option>
              <option value={500}>bis 500 km</option>
            </select>
            <label className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={byDist} onChange={(e) => setByDist(e.target.checked)} /> nächste zuerst
            </label>
          </>
        ) : null}
      </div>
      {isAdmin ? <HomeEditor home={home} onSaved={setHome} /> : null}

      {err ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</div> : null}
      {!events && !err ? <div className="text-sm text-neutral-500">Kalender wird geladen …</div> : null}
      {events && !groups.length ? (
        <div className="rounded-xl border bg-white p-4 text-sm text-neutral-600">
          Keine Turniere im Zeitraum gefunden.
          {tries.length ? (
            <div className="mt-2 text-[11px] text-neutral-400">
              🔧 Abfragen bei der IFPA: {tries.map((t) => `${t.label}: ${t.status}, passend ${t.count}`).join(" · ")}
            </div>
          ) : null}
        </div>
      ) : null}

      {groups.map(([month, list]) => (
        <div key={month}>
          <div className="mb-1 text-sm font-semibold text-neutral-600">{month}</div>
          <div className="space-y-2">
            {list.map((e) => {
              const multi = e.end && e.end.slice(0, 10) !== e.start.slice(0, 10);
              return (
                <div key={e.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border bg-white p-3">
                  <div className="min-w-0">
                    <div className="font-semibold">
                      {e.type === "League" ? "📆 " : "🏆 "}
                      <a className="hover:underline" href={`https://www.ifpapinball.com/tournaments/view.php?t=${e.id}`} target="_blank" rel="noreferrer">
                        {e.name}
                      </a>
                    </div>
                    <div className="text-xs text-neutral-500">
                      {fmtDay(e.start)}
                      {multi && e.end ? ` – ${fmtDay(e.end)}` : ""}
                      {e.city ? ` · 📍 ${e.city}` : ""}
                      {e.location ? ` (${e.location})` : ""}
                      {e.director ? ` · Leitung: ${e.director}` : ""}
                      {(() => {
                        const km = distOf(e);
                        return km !== null ? (
                          <span className="ml-1 rounded-full bg-indigo-50 px-1.5 py-px font-semibold text-indigo-700">🚗 {Math.round(km)} km</span>
                        ) : null;
                      })()}
                    </div>
                    {e.qualifying || e.finals ? (
                      <div className="text-[11px] text-neutral-400">
                        {[e.qualifying, e.finals].filter(Boolean).join(" → ")}
                      </div>
                    ) : null}
                  </div>
                  {e.website ? (
                    <a className="shrink-0 rounded-lg border px-2 py-1 text-xs" href={e.website} target="_blank" rel="noreferrer">
                      🔗 Website
                    </a>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <div className="text-[11px] text-neutral-400">Quelle: IFPA-Kalender (wird alle paar Stunden neu geholt).</div>
    </div>
  );
}

export function IfpaSeriesView() {
  const [series, setSeries] = useState<IfpaSeries[] | null>(null);
  const [code, setCode] = useState("");
  const [year, setYear] = useState(new Date().getFullYear());
  const [regions, setRegions] = useState<IfpaRegion[] | null>(null);
  const [region, setRegion] = useState("");
  const [rows, setRows] = useState<IfpaStanding[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [clubIds, setClubIds] = useState<Map<number, string>>(new Map());

  const get = async (url: string) => {
    const r = await fetch(`${url}${url.includes("?") ? "&" : "?"}ts=${Date.now()}`, { cache: "no-store" });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error ?? "Fehler");
    return j;
  };

  useEffect(() => {
    get("/api/ifpa/series")
      .then((j) => {
        setSeries(j.series ?? []);
        if (j.series?.[0]) setCode(j.series[0].code);
      })
      .catch((e) => setErr(e instanceof Error ? e.message : "Fehler"));
    // eigene Spieler hervorheben
    get("/api/ifpa/club")
      .then((j) => setClubIds(new Map((j.players ?? []).map((p: { ifpa_id: number; name: string }) => [Number(p.ifpa_id), p.name]))))
      .catch(() => undefined);
  }, []);

  const cur = series?.find((s) => s.code === code) ?? null;

  useEffect(() => {
    if (!code) return;
    setRegions(null);
    setRegion("");
    setRows(null);
    setErr(null);
    get(`/api/ifpa/series?code=${encodeURIComponent(code)}&year=${year}`)
      .then((j) => {
        setRegions(j.regions ?? []);
        const de = (j.regions ?? []).find((r: IfpaRegion) => /^(DE|GER)/i.test(r.code) || /germany|deutschland/i.test(r.name));
        setRegion((de ?? j.regions?.[0])?.code ?? "");
      })
      .catch((e) => setErr(e instanceof Error ? e.message : "Fehler"));
  }, [code, year]);

  useEffect(() => {
    if (!code || !region) return;
    setRows(null);
    get(`/api/ifpa/series?code=${encodeURIComponent(code)}&year=${year}&region=${encodeURIComponent(region)}`)
      .then((j) => setRows(j.standings ?? []))
      .catch((e) => setErr(e instanceof Error ? e.message : "Fehler"));
  }, [code, year, region]);

  const years = cur?.years?.length ? cur.years.slice().sort((a, b) => b - a) : [new Date().getFullYear()];
  const ours = (rows ?? []).filter((r) => clubIds.has(r.playerId));

  return (
    <div className="space-y-3">
      <div className="text-lg font-black">🏅 Meisterschafts-Serien</div>
      {err ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</div> : null}
      {!series && !err ? <div className="text-sm text-neutral-500">Serien werden geladen …</div> : null}
      {series ? (
        <div className="flex flex-wrap items-center gap-2">
          <select className="h-9 rounded-lg border px-2 text-sm" value={code} onChange={(e) => setCode(e.target.value)}>
            {series.map((s) => (
              <option key={s.code} value={s.code}>
                {s.title} ({s.code})
              </option>
            ))}
          </select>
          <select className="h-9 rounded-lg border px-2 text-sm" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          {regions?.length ? (
            <select className="h-9 rounded-lg border px-2 text-sm" value={region} onChange={(e) => setRegion(e.target.value)}>
              {regions.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      ) : null}

      {regions && !regions.length ? <div className="text-sm text-neutral-500">Für diese Serie/dieses Jahr gibt es keine Regionen.</div> : null}

      {ours.length ? (
        <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm">
          <b>⭐ Unsere Spieler:</b>{" "}
          {ours.map((r) => `${clubIds.get(r.playerId)} #${r.rank ?? "?"}`).join(" · ")}
        </div>
      ) : null}

      {rows ? (
        rows.length ? (
          <div className="overflow-x-auto rounded-xl border bg-white">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
                <tr>
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">Spieler</th>
                  <th className="px-3 py-2 text-right">Punkte</th>
                  <th className="px-3 py-2 text-right">Turniere</th>
                  <th className="px-3 py-2 text-right">Siege</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const mine = clubIds.has(r.playerId);
                  return (
                    <tr key={r.playerId} className={"border-t " + (mine ? "bg-sky-50 font-semibold" : "")}>
                      <td className="px-3 py-1.5 tabular-nums">{r.rank ?? "–"}</td>
                      <td className="px-3 py-1.5">
                        {mine ? "⭐ " : ""}
                        {r.name}
                        <span className="text-xs font-normal text-neutral-400">
                          {" "}
                          {r.countryCode ? <Flag code={r.countryCode} /> : null} {r.city ?? ""}
                        </span>
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums">
                        {r.points != null ? r.points.toLocaleString("de-DE", { maximumFractionDigits: 2 }) : "–"}
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{r.events ?? "–"}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{r.wins ?? "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-sm text-neutral-500">Noch keine Wertung.</div>
        )
      ) : region ? (
        <div className="text-sm text-neutral-500">Wertung wird geladen …</div>
      ) : null}
    </div>
  );
}
