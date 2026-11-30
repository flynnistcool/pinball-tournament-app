"use client";
// 🌍 Aktuelle IFPA-Weltrangliste – die ersten 30 (Reiter "🌍 IFPA" unter der Vereins-Rangliste)

import { useEffect, useState } from "react";
import type { IfpaWorldRow } from "@/lib/ifpaMore";
import { countryDe, Flag } from "@/components/IfpaBadge";
import IfpaPlayerModal from "@/components/IfpaPlayerModal";

const fmt = (n: number | null | undefined, d = 0) =>
  n === null || n === undefined ? "–" : n.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });

function Trend({ from, to }: { from: number | null; to: number | null }) {
  if (!from || !to || from === to) return <span className="text-neutral-300">–</span>;
  const d = from - to;
  return <span className={"font-semibold " + (d > 0 ? "text-emerald-600" : "text-red-600")}>{d > 0 ? `▲${d}` : `▼${-d}`}</span>;
}

export default function IfpaWorldTop({ count = 30, ourIds }: { count?: number; ourIds?: Set<number> }) {
  const [rows, setRows] = useState<IfpaWorldRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<IfpaWorldRow | null>(null); // 🌍 angeklickter Spieler

  useEffect(() => {
    let off = false;
    fetch(`/api/ifpa/world?count=${count}&ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (off) return;
        if (!j.ok) setErr(j.error ?? "Fehler");
        else setRows(j.rows ?? []);
      })
      .catch(() => !off && setErr("Weltrangliste konnte nicht geladen werden"));
    return () => {
      off = true;
    };
  }, [count]);

  return (
    <div className="space-y-2">
      <div>
        <div className="text-lg font-black">🌍 Aktuelle Weltrangliste – Top {count}</div>
        <div className="text-xs text-neutral-500">IFPA WPPR · wird alle paar Stunden neu geholt</div>
      </div>
      {err ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</div> : null}
      {!rows && !err ? <div className="text-sm text-neutral-500">Weltrangliste wird geladen …</div> : null}
      {rows?.length ? (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
              <tr>
                <th className="px-3 py-2">Rang</th>
                <th className="px-3 py-2">Spieler</th>
                <th className="px-3 py-2 text-right" title="Veränderung zum Rang vor einem Monat">
                  Monat
                </th>
                <th className="px-3 py-2">Land</th>
                <th className="px-3 py-2 text-right">Punkte</th>
                <th className="px-3 py-2 text-right">Rating</th>
                <th className="hidden px-3 py-2 text-right sm:table-cell">Turniere</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const mine = ourIds?.has(r.playerId);
                const medal = r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : null;
                return (
                  <tr
                    key={r.playerId}
                    onClick={() => setOpen(r)}
                    title="Profil anzeigen"
                    className={"cursor-pointer border-t hover:bg-neutral-50 " + (mine ? "bg-sky-50 font-semibold" : "")}
                  >
                    <td className="px-3 py-1.5 tabular-nums text-neutral-600">{medal ?? `#${fmt(r.rank)}`}</td>
                    <td className="px-3 py-1.5">
                      <div className="flex items-center gap-2">
                        {r.photo ? (
                          <img src={r.photo} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" loading="lazy" />
                        ) : (
                          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-[10px] font-bold text-neutral-500">
                            {r.name.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        <span className="truncate">
                          {mine ? "⭐ " : ""}
                          {r.name}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      <Trend from={r.lastMonthRank} to={r.rank} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5" title={countryDe(r.countryCode, r.country)}>
                      <Flag code={r.countryCode} /> <span className="text-xs text-neutral-500">{countryDe(r.countryCode, r.country)}</span>
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{fmt(r.points, 2)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{fmt(r.rating)}</td>
                    <td className="hidden px-3 py-1.5 text-right tabular-nums sm:table-cell">{fmt(r.events)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      {rows?.length ? <div className="text-[11px] text-neutral-400">Zeile antippen → Profil mit großem Foto, Verlauf und Turnieren</div> : null}
      {open ? <IfpaPlayerModal ifpaId={open.playerId} fallbackName={open.name} fallbackPhoto={open.photo} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
