"use client";

// ⭐ XP-Probe (Admin): alle beendeten Turniere nach den XP-Regeln nachgerechnet – nur Anzeige, nichts wird gespeichert.
// Zweck: Werte prüfen und danach die Rang-Grenzen festlegen. Rechnung: lib/xpProbeServer.ts + lib/xpRules.ts

import { Fragment, useEffect, useRef, useState } from "react";
import { XP_KIND_INFO, type XpKind } from "@/lib/xpRules";
import type { XpProbeResult } from "@/lib/xpProbeServer";

const fmt = (n: number) => Number(n ?? 0).toLocaleString("de-DE");
const KINDS = Object.keys(XP_KIND_INFO) as XpKind[];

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
      <h1 className="text-xl font-bold">⭐ XP-Probe-Rechnung</h1>
      <p className="mt-1 text-neutral-600">
        Alle beendeten Turniere nach den festgelegten Regeln nachgerechnet. <b>Es wird nichts gespeichert.</b> Spieler antippen = Aufschlüsselung je Turnier darunter.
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
