"use client";
// 🌍 IFPA im Spielerprofil: Nummer (Admin: eintragen / suchen / aktualisieren) + WPPR-Rang, Punkte, Rating.

import { useCallback, useEffect, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { IfpaHistory, IfpaSearchHit, IfpaSummary } from "@/lib/ifpa";
import { countryDe, Flag } from "@/components/IfpaBadge";
import IfpaResults from "@/components/IfpaResults";

/** 📈 Rang-Verlauf (aufklappbar, wird erst beim Öffnen geladen) */
export function IfpaHistoryChart({ profileId, ifpaId }: { profileId?: string; ifpaId?: number }) {
  const [h, setH] = useState<IfpaHistory | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [range, setRange] = useState<"3y" | "all">("3y");
  useEffect(() => {
    let off = false;
    const q = ifpaId ? `ifpa=${ifpaId}` : `id=${encodeURIComponent(profileId ?? "")}`;
    fetch(`/api/ifpa/history?${q}&ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (off) return;
        if (!j.ok) setErr(j.error ?? "Fehler");
        else setH({ rank: j.rank ?? [], rating: j.rating ?? [] });
      })
      .catch(() => !off && setErr("Verlauf konnte nicht geladen werden"));
    return () => {
      off = true;
    };
  }, [profileId, ifpaId]);
  if (err) return <div className="text-xs text-amber-700">{err}</div>;
  if (!h) return <div className="text-xs text-neutral-500">📈 Verlauf wird geladen …</div>;
  const from = range === "3y" ? new Date(Date.now() - 3 * 365 * 86400000).toISOString().slice(0, 10) : "";
  const pts = h.rank.filter((r) => r.date >= from);
  if (!pts.length) return <div className="text-xs text-neutral-500">Kein Verlauf vorhanden.</div>;
  const best = Math.min(...pts.map((p) => p.rank));
  const label = (d: string) => {
    const [y, m] = d.split("-");
    return m && y ? `${m}/${y.slice(2)}` : d;
  };
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 text-xs">
        <span className="font-semibold">📈 WPPR-Rang über die Zeit</span>
        {(["3y", "all"] as const).map((k) => (
          <button
            key={k}
            type="button"
            className={"rounded-full border px-2 py-0.5 " + (range === k ? "bg-neutral-900 text-white" : "bg-white")}
            onClick={() => setRange(k)}
          >
            {k === "3y" ? "3 Jahre" : "alles"}
          </button>
        ))}
        <span className="text-neutral-500">bester Rang im Zeitraum #{best.toLocaleString("de-DE")}</span>
      </div>
      <div className="h-44 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={pts} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e5" />
            <XAxis dataKey="date" tickFormatter={label} tick={{ fontSize: 10 }} minTickGap={24} />
            {/* Rang: kleiner = besser → Achse umgedreht (Platz 1 oben) */}
            <YAxis reversed domain={["dataMin", "dataMax"]} tick={{ fontSize: 10 }} width={44} allowDecimals={false} />
            <Tooltip
              formatter={(v) => [`#${Number(v).toLocaleString("de-DE")}`, "WPPR-Rang"]}
              labelFormatter={(d) => new Date(String(d)).toLocaleDateString("de-DE")}
            />
            <Line type="monotone" dataKey="rank" stroke="#0284c7" strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

type Props = { profileId: string; profileName: string; canEdit: boolean };

const fmt = (n: number | null | undefined, d = 0) =>
  n === null || n === undefined ? "–" : n.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });

export default function IfpaProfileCard({ profileId, profileName, canEdit }: Props) {
  const [ifpaId, setIfpaId] = useState<number | null>(null);
  const [data, setData] = useState<IfpaSummary | null>(null);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState(profileName);
  const [hits, setHits] = useState<IfpaSearchHit[] | null>(null);
  const [showHist, setShowHist] = useState(false);
  const [showRes, setShowRes] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/ifpa/profile?id=${encodeURIComponent(profileId)}&ts=${Date.now()}`, { cache: "no-store" });
      const j = await r.json();
      if (!j.ok) setMsg(j.error ?? "Fehler");
      else {
        setIfpaId(j.ifpaId ?? null);
        setData(j.data ?? null);
        setFetchedAt(j.fetchedAt ?? null);
        setMsg(j.warn ?? (j.configured ? null : "IFPA_API_KEY fehlt – Werte werden nicht aktualisiert"));
      }
    } catch {
      setMsg("IFPA-Daten konnten nicht geladen werden");
    } finally {
      setLoading(false);
    }
  }, [profileId]);

  useEffect(() => {
    setEdit(false);
    setHits(null);
    setQuery(profileName);
    void load();
  }, [load, profileName]);

  async function save(next: number | null) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/ifpa/set", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: profileId, ifpaId: next }),
      });
      const j = await r.json();
      if (!j.ok) setMsg(j.error ?? "Konnte nicht speichern");
      else {
        setIfpaId(j.ifpaId ?? null);
        setData(j.data ?? null);
        setFetchedAt(j.fetchedAt ?? null);
        setEdit(false);
        setHits(null);
      }
    } catch {
      setMsg("Konnte nicht speichern");
    } finally {
      setBusy(false);
    }
  }

  async function search() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(`/api/ifpa/search?name=${encodeURIComponent(query.trim())}`, { cache: "no-store" });
      const j = await r.json();
      if (!j.ok) setMsg(j.error ?? "Suche fehlgeschlagen");
      else setHits(j.results ?? []);
    } catch {
      setMsg("Suche fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="rounded-xl border bg-white p-3 text-sm text-neutral-500">🌍 IFPA wird geladen …</div>;
  if (!ifpaId && !canEdit) return null; // Zuschauer: ohne Nummer nichts anzeigen

  return (
    <div className="rounded-xl border bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-semibold text-neutral-900">
            🌍 IFPA {ifpaId ? <span className="font-normal text-neutral-500">#{ifpaId}</span> : null}
          </div>
          {data ? (
            <div className="mt-1 space-y-0.5 text-sm">
              <div>
                <b>WPPR #{fmt(data.wpprRank)}</b> · {fmt(data.wpprPoints, 2)} Punkte · Rating <b>{fmt(data.ratingValue)}</b>
                {data.ratingRank ? <span className="text-neutral-500"> (#{fmt(data.ratingRank)})</span> : null}
              </div>
              {data.countryRank ? (
                <div>
                  <Flag code={data.countryCode} /> <b>#{fmt(data.countryRank)}</b> in {countryDe(data.countryCode, data.country)}
                </div>
              ) : null}
              <div className="text-xs text-neutral-500">
                bester Rang #{fmt(data.highestRank)}
                {data.lastMonthRank ? ` · vor 1 Monat #${fmt(data.lastMonthRank)}` : ""}
                {data.lastYearRank ? ` · vor 1 Jahr #${fmt(data.lastYearRank)}` : ""}
                {data.events ? ` · ${fmt(data.events)} Turniere` : ""}
                {data.country || data.countryCode ? ` · ${countryDe(data.countryCode, data.country)}` : ""}
              </div>
              <div className="text-[11px] text-neutral-400">
                {data.name} · Stand {fetchedAt ? new Date(fetchedAt).toLocaleString("de-DE") : "?"} ·{" "}
                <a className="underline" href={`https://www.ifpapinball.com/players/view.php?p=${ifpaId}`} target="_blank" rel="noreferrer">
                  IFPA-Seite
                </a>{" "}
                ·{" "}
                <button type="button" className="underline" onClick={() => setShowHist((v) => !v)}>
                  📈 Verlauf {showHist ? "zuklappen" : "anzeigen"}
                </button>{" "}
                ·{" "}
                <button type="button" className="underline" onClick={() => setShowRes((v) => !v)}>
                  🏅 Turniere {showRes ? "zuklappen" : "anzeigen"}
                </button>
              </div>
              {showHist && ifpaId ? (
                <div className="pt-1">
                  <IfpaHistoryChart profileId={profileId} />
                </div>
              ) : null}
              {showRes && ifpaId ? (
                <div className="pt-1">
                  <IfpaResults url={`/api/ifpa/results?id=${encodeURIComponent(profileId)}`} />
                </div>
              ) : null}
            </div>
          ) : (
            <div className="text-xs text-neutral-500">{ifpaId ? "Noch keine Werte geladen." : "Keine IFPA-Nummer hinterlegt."}</div>
          )}
        </div>
        {canEdit && !edit ? (
          <div className="flex gap-2">
            {ifpaId ? (
              <button type="button" disabled={busy} className="rounded-lg border px-2 py-1 text-xs" onClick={() => void save(ifpaId)}>
                🔄 aktualisieren
              </button>
            ) : null}
            <button
              type="button"
              className="rounded-lg border px-2 py-1 text-xs"
              onClick={() => {
                setDraft(ifpaId ? String(ifpaId) : "");
                setEdit(true);
              }}
            >
              ✏️ {ifpaId ? "ändern" : "IFPA-Nummer eintragen"}
            </button>
          </div>
        ) : null}
      </div>

      {canEdit && edit ? (
        <div className="mt-2 space-y-2 rounded-lg bg-neutral-50 p-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="w-36 rounded-lg border px-2 py-1 text-sm"
              inputMode="numeric"
              placeholder="IFPA-Nummer"
              value={draft}
              onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
            />
            <button
              type="button"
              disabled={busy || !draft}
              className="rounded-lg bg-indigo-600 px-3 py-1 text-sm font-semibold text-white disabled:opacity-50"
              onClick={() => void save(Number(draft))}
            >
              Speichern
            </button>
            {ifpaId ? (
              <button type="button" disabled={busy} className="rounded-lg border px-2 py-1 text-xs text-red-600" onClick={() => void save(null)}>
                Entfernen
              </button>
            ) : null}
            <button type="button" className="text-xs text-neutral-500 underline" onClick={() => setEdit(false)}>
              Abbrechen
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input className="w-48 rounded-lg border px-2 py-1 text-sm" placeholder="Name suchen" value={query} onChange={(e) => setQuery(e.target.value)} />
            <button type="button" disabled={busy || query.trim().length < 2} className="rounded-lg border px-2 py-1 text-sm" onClick={() => void search()}>
              🔎 suchen
            </button>
          </div>
          {hits ? (
            hits.length ? (
              <div className="max-h-60 space-y-1 overflow-auto">
                {hits.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    className="flex w-full items-center justify-between gap-2 rounded-lg border bg-white px-2 py-1 text-left text-sm hover:bg-indigo-50"
                    onClick={() => setDraft(String(h.id))}
                  >
                    <span>
                      <b>{h.name}</b>{" "}
                      <span className="text-neutral-500">
                        #{h.id}
                        {h.country ? ` · ${h.country}` : ""}
                      </span>
                    </span>
                    <span className="text-xs text-neutral-500">
                      {h.wpprRank ? `WPPR #${fmt(h.wpprRank)}` : ""}
                      {h.rating ? ` · Rating ${fmt(h.rating)}` : ""}
                    </span>
                  </button>
                ))}
                <div className="text-[11px] text-neutral-500">Antippen übernimmt die Nummer – dann „Speichern“.</div>
              </div>
            ) : (
              <div className="text-xs text-neutral-500">Keine Treffer.</div>
            )
          ) : null}
        </div>
      ) : null}

      {msg ? <div className="mt-1 text-xs text-amber-700">{msg}</div> : null}
    </div>
  );
}
