"use client";

// ⭐ XP-Probe (Admin): alle beendeten Turniere nach den XP-Regeln nachgerechnet – nur Anzeige, nichts wird gespeichert.
// Zweck: Werte prüfen und danach die Rang-Grenzen festlegen. Rechnung: lib/xpProbeServer.ts + lib/xpRules.ts

import { Fragment, useEffect, useRef, useState } from "react";
import { XP_KIND_INFO, type XpKind } from "@/lib/xpRules";
import type { XpProbePlayer, XpProbeResult } from "@/lib/xpProbeServer";
import { XP_RANK_NAMES, XP_RANK_THEMES, XP_RANK_THRESHOLDS, xpRank, xpRankTheme } from "@/lib/xpRanks";
import type { XpRebuildResult } from "@/lib/xpBookingServer";

const fmt = (n: number) => Number(n ?? 0).toLocaleString("de-DE");
const KINDS = Object.keys(XP_KIND_INFO) as XpKind[];

/** Turniere (ohne Single Play/Arcade/Abenteuer) und Ø XP je Turnierabend */
function perEvening(p: XpProbePlayer): { n: number; avg: number; first: string | null } {
  const list = p.tournaments.filter((t) => t.id && !t.solo);
  const sum = list.reduce((s, t) => s + t.xp, 0);
  const first = list.reduce<string | null>((mn, t) => (t.at && (!mn || t.at < mn) ? t.at : mn), null);
  return { n: list.length, avg: list.length ? sum / list.length : 0, first };
}

/** Ø XP je Spieler und Abend getrennt nach Turnierformat */
function byFormat(players: readonly XpProbePlayer[]) {
  const m = new Map<string, { ids: Set<string>; sum: number; n: number; max: number }>();
  for (const p of players)
    for (const t of p.tournaments) {
      if (!t.id || t.solo) continue;
      const f = t.format ?? "?";
      const e = m.get(f) ?? { ids: new Set<string>(), sum: 0, n: 0, max: 0 };
      e.ids.add(t.id);
      e.sum += t.xp;
      e.n += 1;
      e.max = Math.max(e.max, t.xp);
      m.set(f, e);
    }
  return Array.from(m.entries())
    .map(([f, e]) => ({ format: f, tournaments: e.ids.size, avg: e.n ? e.sum / e.n : 0, max: e.max }))
    .sort((a, b) => b.tournaments - a.tournaments);
}

export default function XpProbePage() {
  const [res, setRes] = useState<XpProbeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [only, setOnly] = useState<XpKind | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/xp/probe?_ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        if (!j?.ok) setError(String(j?.error ?? "Fehler"));
        else setRes(j as XpProbeResult);
      })
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, []);

  // nur Spalten zeigen, in denen irgendwer XP hat
  const openPlayer = res?.players.find((p) => p.profileId === open) ?? null;
  const shownKinds = res ? KINDS.filter((k) => res.players.some((p) => (p.byKind[k] ?? 0) > 0)) : [];

  return (
    <div className="mx-auto max-w-[1400px] p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">⭐ XP-Probe-Rechnung</h1>
        <ThemePicker />
      </div>
      <p className="mt-1 text-neutral-600">
        Alle beendeten Turniere nach den festgelegten Regeln nachgerechnet. Diese Tabelle speichert nichts – gespeichert wird beim Turnier-Beenden bzw. über „💾 XP von Anfang an neu rechnen“. Spieler antippen = Aufschlüsselung je Turnier darunter.
      </p>

      {error ? (
        <div className="mt-4 text-red-600">Fehler: {error}</div>
      ) : !res ? (
        <div className="mt-4 text-neutral-500">Rechne… (kann bis zu einer Minute dauern)</div>
      ) : (
        <>
          <div className="mt-2 text-xs text-neutral-500">
            {res.meta.tournaments} beendete Turniere · Ticker-Meldungen seit{" "}
            {res.meta.feedSince ? new Date(res.meta.feedSince).toLocaleDateString("de-DE") : "—"} · Tippspiel in {res.meta.tipTournaments} Turnieren ·{" "}
            {res.meta.finaleGames} Finale-Spiele · {(res.meta.ms / 1000).toFixed(1)} s
          </div>
          <div className="mt-2 flex flex-wrap gap-2 text-xs">
            {byFormat(res.players).map((f) => (
              <span key={f.format} className="rounded-lg border bg-neutral-50 px-2 py-1">
                <b>{FORMAT_LABEL[f.format] ?? f.format}</b>: {f.tournaments} Turniere · Ø {fmt(Math.round(f.avg))} XP je Spieler und Abend · bester Abend {fmt(f.max)}
              </span>
            ))}
          </div>
          <RebuildCard />
          <details className="mt-2 text-xs">
            <summary className="cursor-pointer text-neutral-600">🎖️ Rang-Grenzen</summary>
            <div className="mt-1 flex flex-wrap gap-1">
              {XP_RANK_NAMES.map((nm, t) => (
                <span key={nm} className="rounded-lg border bg-white px-2 py-1">
                  <b>{nm}</b> {XP_RANK_THRESHOLDS.slice(t * 5, t * 5 + 5).map(fmt).join(" · ")}
                </span>
              ))}
            </div>
          </details>
          {res.meta.notes.length ? (
            <ul className="mt-2 list-disc pl-5 text-xs text-amber-700">
              {res.meta.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          ) : null}

          <div className="mt-4 max-h-[75vh] overflow-auto rounded-xl border bg-white">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-left text-neutral-500">
                  <th className="sticky left-0 top-0 z-20 bg-white px-2 py-2">#</th>
                  <th className="sticky left-6 top-0 z-20 bg-white px-2 py-2">Spieler</th>
                  <th className="sticky top-0 z-10 bg-white px-2 py-2 text-right">XP gesamt</th>
                  <th className="sticky top-0 z-10 bg-white px-2 py-2 text-right">Turniere</th>
                  <th className="sticky top-0 z-10 bg-white px-2 py-2 text-right whitespace-nowrap">Ø je Abend</th>
                  <th className="sticky top-0 z-10 bg-white px-2 py-2 whitespace-nowrap">🎖️ Rang (Vorschau)</th>
                  {shownKinds.map((k) => (
                    <th key={k} className="sticky top-0 z-10 bg-white px-2 py-2 text-right whitespace-nowrap" title={XP_KIND_INFO[k].label}>
                      {XP_KIND_INFO[k].icon} {XP_KIND_INFO[k].label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {res.players.map((p, i) => (
                  <Fragment key={p.profileId}>
                    <tr
                      className={`cursor-pointer border-b hover:bg-neutral-50 ${open === p.profileId ? "bg-amber-50" : ""}`}
                      onClick={() => {
                        setOpen(open === p.profileId ? null : p.profileId);
                        setOnly(null);
                      }}
                    >
                      <td className={`sticky left-0 px-2 py-1.5 text-neutral-500 ${open === p.profileId ? "bg-amber-50" : "bg-white"}`}>{i + 1}.</td>
                      <td className={`sticky left-6 px-2 py-1.5 font-semibold whitespace-nowrap ${open === p.profileId ? "bg-amber-50" : "bg-white"}`}>
                        {open === p.profileId ? "▾ " : ""}
                        {p.name}
                      </td>
                      <td className="px-2 py-1.5 text-right font-bold tabular-nums">{fmt(p.total)}</td>
                      {(() => {
                        const e = perEvening(p);
                        const r = xpRank(p.total);
                        return (
                          <>
                            <td className="px-2 py-1.5 text-right tabular-nums" title={e.first ? `erstes Turnier ${new Date(e.first).toLocaleDateString("de-DE")}` : ""}>
                              {e.n}
                            </td>
                            <td className="px-2 py-1.5 text-right tabular-nums">{e.n ? fmt(Math.round(e.avg)) : "—"}</td>
                            <td className="px-2 py-1.5 whitespace-nowrap" title={r.next != null ? `noch ${fmt(r.next - p.total)} XP bis zum nächsten Rang` : "höchster Rang"}>
                              <span className="font-semibold">{r.label}</span>
                              <span className="ml-1 inline-block h-1.5 w-12 overflow-hidden rounded bg-neutral-200 align-middle">
                                <span className="block h-full bg-amber-400" style={{ width: `${Math.round(r.progress * 100)}%` }} />
                              </span>
                            </td>
                          </>
                        );
                      })()}
                      {shownKinds.map((k) => (
                        <td key={k} className="px-2 py-1.5 text-right tabular-nums text-neutral-700" title={`${p.count[k] ?? 0}×`}>
                          {p.byKind[k] ? fmt(p.byKind[k] as number) : <span className="text-neutral-300">—</span>}
                        </td>
                      ))}
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          {openPlayer ? <PlayerDetail player={openPlayer} only={only} setOnly={setOnly} onClose={() => setOpen(null)} /> : null}
        </>
      )}
    </div>
  );
}

const FORMAT_LABEL: Record<string, string> = {
  rotation: "Round the Pinball",
  matchplay: "Matchplay",
  timeplay: "Timeplay",
  swiss: "Swiss",
  round_robin: "Jeder gegen jeden",
  dyp_round_robin: "DYP",
  elimination: "Elimination",
  best_score: "Best-Score",
};

/** ein Spieler: je Turnier eine Zeile, je XP-Art eine Spalte; Spaltenkopf antippen = nur Turniere mit dieser Art */
function PlayerDetail({
  player,
  only,
  setOnly,
  onClose,
}: {
  player: XpProbeResult["players"][number];
  only: XpKind | null;
  setOnly: (k: XpKind | null) => void;
  onClose: () => void;
}) {
  const kinds = KINDS.filter((k) => player.tournaments.some((t) => (t.byKind[k] ?? 0) > 0));
  const rows = only ? player.tournaments.filter((t) => (t.byKind[only] ?? 0) > 0) : player.tournaments;
  const sum = rows.reduce((s, t) => s + t.xp, 0);
  const boxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    boxRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [player.profileId]);

  return (
    <div ref={boxRef} className="mt-4 scroll-mt-4 rounded-xl border bg-white p-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-base font-bold">{player.name}</h2>
        <span className="text-neutral-500">
          {rows.length} {rows.length === 1 ? "Eintrag" : "Einträge"} · {fmt(sum)} XP
          {only ? (
            <>
              {" "}
              · nur {XP_KIND_INFO[only].icon} {XP_KIND_INFO[only].label}{" "}
              <button className="ml-1 underline" onClick={() => setOnly(null)}>
                alle zeigen
              </button>
            </>
          ) : (
            " · Spaltenkopf antippen = nur Turniere mit dieser XP-Art"
          )}
        </span>
        <button className="ml-auto rounded-md border px-2 py-0.5 text-xs" onClick={onClose}>
          ✕ schließen
        </button>
      </div>

      <div className="mt-2 max-h-[75vh] overflow-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-left text-neutral-500">
              <th className="sticky left-0 top-0 z-20 bg-white px-2 py-2">Datum</th>
              <th className="sticky top-0 z-10 bg-white px-2 py-2">Turnier</th>
              <th className="sticky top-0 z-10 bg-white px-2 py-2 text-right">XP</th>
              {kinds.map((k) => (
                <th
                  key={k}
                  className={`sticky top-0 z-10 cursor-pointer px-2 py-2 text-right whitespace-nowrap hover:text-neutral-900 ${only === k ? "bg-amber-100 text-neutral-900" : "bg-white"}`}
                  title={XP_KIND_INFO[k].label}
                  onClick={() => setOnly(only === k ? null : k)}
                >
                  {XP_KIND_INFO[k].icon} {XP_KIND_INFO[k].label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={String(t.id ?? "solo")} className="border-b last:border-0 align-top">
                <td className="sticky left-0 bg-white px-2 py-1.5 whitespace-nowrap text-neutral-500 tabular-nums">
                  {t.at ? new Date(t.at).toLocaleDateString("de-DE") : "—"}
                </td>
                <td className="px-2 py-1.5 whitespace-nowrap">
                  {t.code ? (
                    <a href={`/s/${t.code}`} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                      {t.name}
                    </a>
                  ) : (
                    <span className="font-medium">{t.name}</span>
                  )}
                  <span className="ml-1.5 text-neutral-400">
                    {t.code ?? ""}
                    {t.format ? ` · ${FORMAT_LABEL[t.format] ?? t.format}` : ""}
                  </span>
                </td>
                <td className="px-2 py-1.5 text-right font-bold tabular-nums">{fmt(t.xp)}</td>
                {kinds.map((k) => (
                  <td key={k} className={`px-2 py-1.5 text-right tabular-nums ${only === k ? "bg-amber-50" : ""}`}>
                    {t.byKind[k] ? (
                      <>
                        <div className="text-neutral-800" title={t.notes[k]?.join(" · ")}>
                          {fmt(t.byKind[k] as number)}
                        </div>
                        {t.notes[k]?.length ? (
                          <div className="ml-auto max-w-[9rem] text-[10px] leading-tight text-neutral-400">
                            {t.notes[k]!.length > 2 ? `${t.notes[k]!.length} ×` : t.notes[k]!.join(", ")}
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-neutral-300">—</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 💾 gespeicherte XP-Buchungen mit der Nachrechnung vergleichen und auf Wunsch übernehmen */
function RebuildCard() {
  const [res, setRes] = useState<(XpRebuildResult & { hint?: string }) | null>(null);
  const [busy, setBusy] = useState<"check" | "apply" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(apply: boolean) {
    if (apply && !window.confirm("Alle gespeicherten XP durch die nachgerechneten ersetzen?")) return;
    setBusy(apply ? "apply" : "check");
    setError(null);
    try {
      const r = await fetch("/api/xp/rebuild", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apply }) });
      const j = await r.json().catch(() => null);
      if (!j?.ok) setError(String(j?.error ?? `Fehler ${r.status}`));
      else if (apply) {
        // nach dem Übernehmen gleich neu vergleichen → sollte überall ✅ zeigen
        const r2 = await fetch("/api/xp/rebuild", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apply: false }) });
        const j2 = await r2.json().catch(() => null);
        setRes(j2?.ok ? j2 : j);
      } else setRes(j);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  }

  const diffs = res ? res.players.filter((p) => p.diff !== 0 || p.tournamentsDiff > 0) : [];
  return (
    <div className="mt-3 rounded-xl border bg-white p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-sm">💾 XP von Anfang an neu rechnen</b>
        <button type="button" className="rounded-md border px-2 py-1 hover:bg-neutral-50 disabled:opacity-50" disabled={!!busy} onClick={() => run(false)}>
          {busy === "check" ? "Vergleiche…" : "🔍 Vergleichen"}
        </button>
        {res && !res.missingTable && diffs.length ? (
          <button
            type="button"
            className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
            disabled={!!busy}
            onClick={() => run(true)}
          >
            {busy === "apply" ? "Buche…" : "✅ Nachgerechnete übernehmen"}
          </button>
        ) : null}
        <span className="text-neutral-500">Vergleicht die gespeicherten XP mit der Nachrechnung oben (Single Play/Arcade/Abenteuer werden nie gespeichert, sondern immer frisch gezählt).</span>
      </div>
      {error ? <div className="mt-2 text-red-600">{error}</div> : null}
      {res?.missingTable ? <div className="mt-2 text-amber-700">{res.hint ?? "XP-Speicher fehlt – bitte supabase_xp.sql ausführen."}</div> : null}
      {res ? (
        <div className="mt-2">
          <div className="text-neutral-600">
            {res.applied ? "✅ übernommen · " : ""}gespeichert {fmt(res.storedTotal)} XP · nachgerechnet {fmt(res.computedTotal)} XP · {fmt(res.rows)} Buchungszeilen ·{" "}
            {(res.ms / 1000).toFixed(1)} s
          </div>
          {!diffs.length ? (
            <div className="mt-1 font-semibold text-emerald-700">✅ Alles stimmt überein.</div>
          ) : (
            <table className="mt-1 text-xs">
              <thead>
                <tr className="border-b text-left text-neutral-500">
                  <th className="px-2 py-1">Spieler</th>
                  <th className="px-2 py-1 text-right">gespeichert</th>
                  <th className="px-2 py-1 text-right">nachgerechnet</th>
                  <th className="px-2 py-1 text-right">Unterschied</th>
                  <th className="px-2 py-1 text-right">Turniere anders</th>
                </tr>
              </thead>
              <tbody>
                {diffs.map((p) => (
                  <tr key={p.profileId} className="border-b last:border-0">
                    <td className="px-2 py-1 font-semibold">{p.name}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{fmt(p.stored)}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{fmt(p.computed)}</td>
                    <td className={`px-2 py-1 text-right tabular-nums font-semibold ${p.diff > 0 ? "text-emerald-700" : p.diff < 0 ? "text-red-600" : ""}`}>
                      {p.diff > 0 ? "+" : ""}
                      {fmt(p.diff)}
                    </td>
                    <td className="px-2 py-1 text-right tabular-nums">{p.tournamentsDiff}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** 🎭 globales Rang-Thema – gilt überall (Admin, Handy, Profil) */
function ThemePicker() {
  const [theme, setTheme] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch(`/api/xp/theme?_ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => j?.ok && setTheme(j.theme ?? null))
      .catch(() => {});
  }, []);
  async function save(id: string) {
    setBusy(true);
    try {
      const r = await fetch("/api/xp/theme", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ theme: id }) });
      const j = await r.json().catch(() => null);
      if (!j?.ok) alert(`⚠️ ${String(j?.error ?? `Fehler ${r.status}`)}`);
      else setTheme(j.theme ?? null);
    } finally {
      setBusy(false);
    }
  }
  if (theme === undefined) return null;
  return (
    <label className="flex items-center gap-2 text-xs text-neutral-600" title="gilt überall (Admin, Handy, Profil), bis du es zurückstellst">
      🎭 Rang-Namen
      <select className="rounded-md border bg-white px-2 py-1 text-sm" value={xpRankTheme(theme).id} disabled={busy} onChange={(e) => save(e.target.value)}>
        {XP_RANK_THEMES.map((th) => (
          <option key={th.id} value={th.id}>
            {th.icon} {th.label}
          </option>
        ))}
      </select>
    </label>
  );
}
