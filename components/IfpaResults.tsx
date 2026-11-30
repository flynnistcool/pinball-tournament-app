"use client";
// 🏅 IFPA-Turnierergebnisse eines Spielers (aufklappbar, wird erst beim Öffnen geladen)
// url: /api/ifpa/results?id=… (eingeloggt) oder /api/public/ifpa?kind=results&profile=… (öffentlich)

import { useEffect, useState } from "react";
import type { IfpaResult } from "@/lib/ifpaMore";

const fmt = (n: number | null | undefined, d = 2) =>
  n === null || n === undefined ? "–" : n.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });

function place(p: number | null) {
  if (!p) return "–";
  return p === 1 ? "🥇 1." : p === 2 ? "🥈 2." : p === 3 ? "🥉 3." : `${p}.`;
}

export default function IfpaResults({ url, dark = false }: { url: string; dark?: boolean }) {
  const [rows, setRows] = useState<IfpaResult[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let off = false;
    setRows(null);
    fetch(`${url}${url.includes("?") ? "&" : "?"}ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (off) return;
        if (!j.ok) setErr(j.error ?? "Fehler");
        else setRows(j.results ?? []);
      })
      .catch(() => !off && setErr("Ergebnisse konnten nicht geladen werden"));
    return () => {
      off = true;
    };
  }, [url]);

  if (err) return <div className="text-xs text-amber-700">{err}</div>;
  if (!rows) return <div className={"text-xs " + (dark ? "text-white/60" : "text-neutral-500")}>🏅 Turniere werden geladen …</div>;
  if (!rows.length) return <div className="text-xs text-neutral-500">Keine IFPA-Turniere gefunden.</div>;

  const wins = rows.filter((r) => r.position === 1).length;
  const podiums = rows.filter((r) => r.position && r.position <= 3).length;
  const shown = all ? rows : rows.slice(0, 10);

  return (
    <div className="space-y-1">
      <div className="text-xs">
        <b>🏅 IFPA-Turniere:</b> {rows.length} · 🥇 {wins} Siege · 🏆 {podiums}× Podium
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-xs">
          <thead className="bg-neutral-50 text-left text-neutral-500">
            <tr>
              <th className="px-2 py-1">Datum</th>
              <th className="px-2 py-1">Turnier</th>
              <th className="px-2 py-1 text-right">Platz</th>
              <th className="px-2 py-1 text-right" title="aktueller Wert (WPPR-Punkte verlieren mit der Zeit an Wert)">
                Punkte
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={`${r.tournamentId}-${r.type}`} className={"border-t " + (r.type === "ACTIVE" ? "" : "text-neutral-400")}>
                <td className="whitespace-nowrap px-2 py-1 tabular-nums">{r.date ? new Date(r.date).toLocaleDateString("de-DE") : "–"}</td>
                <td className="px-2 py-1">
                  <a className="hover:underline" href={`https://www.ifpapinball.com/tournaments/view.php?t=${r.tournamentId}`} target="_blank" rel="noreferrer">
                    {r.name}
                  </a>
                  {r.countryCode && r.countryCode !== "DE" ? <span className="text-neutral-400"> · {r.countryCode}</span> : null}
                </td>
                <td className="whitespace-nowrap px-2 py-1 text-right font-semibold">{place(r.position)}</td>
                <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums" title={`ursprünglich ${fmt(r.originalPoints)}`}>
                  {fmt(r.points)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-[11px] text-neutral-400">
        <span>grau = zählt nicht mehr für den aktuellen Rang</span>
        {rows.length > 10 ? (
          <button type="button" className="underline" onClick={() => setAll((v) => !v)}>
            {all ? "weniger" : `alle ${rows.length} anzeigen`}
          </button>
        ) : null}
      </div>
    </div>
  );
}
