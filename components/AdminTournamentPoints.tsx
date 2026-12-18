"use client";

// 🏆 Turnierpunkte (Admin, unter dem Turnier) – je eine eigene Karte:
//   🏆 Turnierkategorie (Serie) · 🏷️ Turniername – lädt page.tsx (loadCategoryTournamentLeaderboard) und reicht sie herein.
// 👥 Gleiche Turnierrunde (AdminSameRound, eigene Karte): genau dieselben Spieler – holt sich die Daten selbst von
// /api/tournaments/extra-tables?parts=same, nur beim Öffnen und wenn sich Spieler oder Turnierstatus ändern.
//
// 📅 Teilnahme: Spalte „Turniere“ in Turnierkategorie und Turniername – wer bei wie vielen beendeten Turnieren
// dieser Serie bzw. mit diesem Namen dabei war (tournamentsPlayed aus denselben Daten, kein eigener Abruf).

import { useEffect, useRef, useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui";
import type { SamePlayers } from "@/lib/adminExtraTablesServer";

type TpRow = { profileId?: string; profile_id?: string; name?: string; tournamentPoints?: number; tournamentsPlayed?: number };

const fmt = (n: number) => Number(n ?? 0).toLocaleString("de-DE");

function medal(place: number) {
  return place === 1 ? "🥇" : place === 2 ? "🥈" : place === 3 ? "🥉" : null;
}
function rowBg(place: number) {
  return place === 1 ? "bg-yellow-50" : place === 2 ? "bg-neutral-100" : place === 3 ? "bg-orange-50" : "";
}

type PtRow = { key: string; place: number; name: string; points: number; played?: number };

/** withPlayed → zusätzliche Spalte „Turniere“ (📅 Serien-Teilnahme), dafür etwas kleinere Schrift */
function PointsTable({ rows, withPlayed = false, playedHint = "" }: { rows: PtRow[]; withPlayed?: boolean; playedHint?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className={"w-full " + (withPlayed ? "text-[13px]" : "text-sm")}>
        <thead>
          <tr className="text-left text-xs text-neutral-500 border-b">
            <th className="py-1 pr-2">#</th>
            <th className="py-1 pr-2">Spieler</th>
            {withPlayed ? (
              <th className="py-1 pr-2 text-right" title={`📅 Teilnahme: bei so vielen beendeten Turnieren ${playedHint} dabei`}>
                Turniere
              </th>
            ) : null}
            <th className="py-1 pr-2 text-right">{withPlayed ? "Punkte" : "Turnierpunkte"}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={`border-b last:border-0 hover:bg-neutral-50 ${rowBg(r.place)}`}>
              <td className="py-1 pr-2 text-neutral-500 tabular-nums">{medal(r.place) ?? `${r.place}.`}</td>
              <td className="py-1 pr-2">{r.name || "—"}</td>
              {withPlayed ? (
                <td className="py-1 pr-2 text-right tabular-nums text-neutral-600">{r.played ?? "—"}</td>
              ) : null}
              <td className="py-1 pr-2 text-right tabular-nums font-semibold">{fmt(r.points)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function toRows(rows: TpRow[], places: number[]): PtRow[] {
  return rows.map((r, idx) => ({
    key: String(r.profileId ?? r.profile_id ?? r.name ?? idx),
    place: places[idx] ?? idx + 1,
    name: String(r.name ?? "—"),
    points: Number(r.tournamentPoints ?? 0),
    played: r.tournamentsPlayed == null ? undefined : Number(r.tournamentsPlayed),
  }));
}

/** 🏆 Turnierpunkte einer Auswahl (Serie bzw. Turniername) als eigene Karte – mit Spalte „Turniere“ */
export default function AdminTournamentPoints({
  icon,
  title,
  value,
  missingText,
  emptyText,
  playedHint,
  rows,
  places,
  loading,
  className,
}: {
  icon: string;
  title: string;
  /** Kategorie bzw. Turniername ("" = nicht gesetzt) */
  value: string;
  missingText: string;
  emptyText: string;
  playedHint: string;
  rows: TpRow[];
  places: number[];
  loading: boolean;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader>
        <div className="font-semibold">
          {icon} {title}
        </div>
        <div className="mt-0.5 truncate text-xs text-neutral-500" title={value}>
          {value ? `${value} · ` : ""}Turnierpunkte, nur beendete Turniere
        </div>
      </CardHeader>
      <CardBody>
        {!value ? (
          <div className="text-sm text-neutral-500">{missingText}</div>
        ) : loading ? (
          <div className="text-sm text-neutral-500">Lade…</div>
        ) : !rows.length ? (
          <div className="text-sm text-neutral-500">{emptyText}</div>
        ) : (
          <PointsTable rows={toRows(rows, places)} withPlayed playedHint={playedHint} />
        )}
      </CardBody>
    </Card>
  );
}

/** 👥 Gleiche Turnierrunde – eigene Karte: beendete Turniere mit genau denselben Spielern, Turnierpunkte summiert */
export function AdminSameRound({ code, data }: { code: string; data: any }) {
  const [same, setSame] = useState<SamePlayers | null>(null);
  const [sameLoading, setSameLoading] = useState(true);
  const [sameError, setSameError] = useState<string | null>(null);
  const reqNo = useRef(0);

  const status = String(data?.tournament?.status ?? "");
  const sameKey = `${status}|${Array.from(new Set((data?.players ?? []).map((p: any) => String(p?.profile_id ?? ""))))
    .sort()
    .join(",")}`;

  useEffect(() => {
    if (!code) return;
    const my = ++reqNo.current;
    (async () => {
      try {
        const res = await fetch(
          `/api/tournaments/extra-tables?code=${encodeURIComponent(code)}&parts=same&_ts=${Date.now()}`,
          { cache: "no-store" }
        );
        const j = await res.json().catch(() => null);
        if (my !== reqNo.current) return; // inzwischen neuer Abruf
        if (!j?.ok) {
          setSameError(String(j?.error ?? `Fehler ${res.status}`));
          return;
        }
        setSameError(null);
        if (j.same) setSame(j.same as SamePlayers);
      } catch {
        if (my === reqNo.current) setSameError("Netzwerkfehler");
      } finally {
        if (my === reqNo.current) setSameLoading(false);
      }
    })();
  }, [code, sameKey]);

  const sameSub =
    same && same.players >= 2
      ? `Beendete Turniere mit genau diesen ${same.players} Spielern: ${same.tournaments.length}`
      : "Beendete Turniere mit genau denselben Spielern";

  return (
    <Card>
      <CardHeader>
        <div className="font-semibold">👥 Gleiche Turnierrunde</div>
        <div className="mt-0.5 text-xs text-neutral-500">{sameSub}</div>
      </CardHeader>
      <CardBody>
        {!same && sameError ? (
          <div className="text-sm text-red-600">Konnte nicht laden: {sameError}</div>
        ) : sameLoading && !same ? (
          <div className="text-sm text-neutral-500">Lade…</div>
        ) : !same || same.players < 2 ? (
          <div className="text-sm text-neutral-500">Erst ab 2 Spielern.</div>
        ) : same.tournaments.length === 0 ? (
          <div className="text-sm text-neutral-500">Noch kein beendetes Turnier mit genau diesen {same.players} Spielern.</div>
        ) : (
          <>
            <PointsTable rows={same.rows.map((r) => ({ key: r.profileId, place: r.place, name: r.name, points: r.points }))} />
            <details className="mt-2 text-xs text-neutral-500">
              <summary className="cursor-pointer select-none">Welche Turniere?</summary>
              <ul className="mt-1 space-y-0.5">
                {same.tournaments.map((x) => (
                  <li key={x.id}>
                    {x.created_at ? new Date(x.created_at).toLocaleDateString("de-DE") : "—"} · {x.name || x.code || "Turnier"}
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
      </CardBody>
    </Card>
  );
}
