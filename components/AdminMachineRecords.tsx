"use client";

// 🏆 Highscore-Tabellen unter dem Turnier (Admin):
//   🏆 Allzeit-Highscores der Flipper · 🥇 30-Tage-Highscores der Flipper · 💪 Persönliche Highscores (Gitter Spieler × Flipper)
// Kein eigener Abruf: die bisherigen Rekorde kommen aus demselben geteilten Zwischenspeicher wie die Zeile im Match-Kopf
// (useMachineRecords → /api/public/machine-records, beendete Turniere an der Location, ohne Timeplay/DYP),
// die Scores von heute aus den Turnierdaten (gleiche Regeln wie die Highscore-Meldungen: lib/matchRecords, lib/recordWatch).
// Turnier ohne Location bzw. Timeplay/DYP → keine Karten.

import { Fragment, useMemo } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui";
import { useMachineRecords } from "@/components/MatchRecordsLine";
import { liveEntriesFrom, machineKey, type LiveEntry } from "@/lib/recordWatch";
import { personalForMachine, recordsForMachine, type ShownRecord } from "@/lib/matchRecords";

const fmt = (n: number) => Number(n ?? 0).toLocaleString("de-DE");

function isToday(at: string | null | undefined) {
  if (!at) return false;
  const d = new Date(at);
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}
function dateText(at: string | null | undefined) {
  if (!at) return "";
  return isToday(at) ? "heute" : new Date(at).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

type Machine = { key: string; name: string; icon: string | null };

function RecordTable({ rows }: { rows: { m: Machine; rec: ShownRecord | null }[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-neutral-500 border-b">
            <th className="py-1 pr-2">Flipper</th>
            <th className="py-1 pr-2 text-right">Highscore</th>
            <th className="py-1 pr-0 text-right">Halter</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ m, rec }) => {
            const today = isToday(rec?.at);
            return (
              <tr key={m.key} className={`border-b last:border-0 hover:bg-neutral-50 ${today ? "bg-emerald-50" : ""}`}>
                <td className="py-1.5 pr-2 align-top text-[13px] font-semibold">
                  {m.icon ? `${m.icon} ` : ""}
                  {m.name}
                </td>
                <td className="py-1.5 pr-2 text-right align-top tabular-nums text-[13px] font-bold whitespace-nowrap">
                  {rec ? (
                    <>
                      {today ? <span className="mr-1" title="heute aufgestellt">🆕</span> : null}
                      {fmt(rec.score)}
                    </>
                  ) : (
                    <span className="font-normal text-neutral-400">—</span>
                  )}
                </td>
                <td className="py-1.5 pr-0 text-right align-top">
                  {rec ? (
                    <>
                      <div className="text-[12px] text-neutral-700">{rec.holder ?? "—"}</div>
                      <div className="text-[11px] text-neutral-500">{dateText(rec.at)}</div>
                    </>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function AdminMachineRecords({ code, data }: { code: string; data: any }) {
  // Menschen des Turniers (🤖 Bots / 🚫 Platzhalter nicht)
  const humans = useMemo(() => {
    const out: { id: string; name: string; profileId: string }[] = [];
    const seen = new Set<string>();
    for (const p of (data?.players ?? []) as any[]) {
      const pid = p?.profile_id ? String(p.profile_id) : "";
      if (!pid || p?.is_bot || seen.has(pid)) continue;
      seen.add(pid);
      out.push({ id: String(p.id), name: String(p.name ?? "?"), profileId: pid });
    }
    return out;
  }, [data?.players]);

  const loaded = useMachineRecords(
    code,
    !!code,
    humans.map((h) => h.profileId)
  );

  const machines: Machine[] = useMemo(() => {
    const byKey = new Map<string, Machine>();
    for (const m of (data?.machines ?? []) as any[]) {
      const key = machineKey(m?.name);
      if (!key || byKey.has(key)) continue;
      byKey.set(key, { key, name: String(m.name ?? "").trim(), icon: String(m?.icon_emoji ?? "").trim() || null });
    }
    return Array.from(byKey.values()).sort((a, b) => a.name.localeCompare(b.name, "de"));
  }, [data?.machines]);

  const live: LiveEntry[] = useMemo(() => (data ? liveEntriesFrom(data) : []), [data]);

  if (!loaded || !loaded.enabled || !machines.length) return null;

  const excluded = new Set(loaded.prior.excludedProfiles ?? []);
  const people = humans.filter((h) => !excluded.has(h.profileId));

  const recs = machines.map((m) => ({ m, r: recordsForMachine(m.name, loaded.prior, live) }));

  // 💪 Gitter: bester Wert je Spieler × Flipper (bisher + heute)
  const grid = people.map((h) => ({
    h,
    cells: machines.map((m) => {
      const { before, today } = personalForMachine(h.profileId, m.name, loaded.personal, live);
      const best = Math.max(before ?? -Infinity, today ?? -Infinity);
      return {
        best: Number.isFinite(best) ? best : null,
        // heute verbessert (es gab schon einen Bestwert) bzw. heute zum ersten Mal gespielt
        improved: today != null && before != null && today > before,
        first: today != null && before == null,
      };
    }),
  }));
  const colMax = machines.map((_, i) => Math.max(-Infinity, ...grid.map((g) => g.cells[i].best ?? -Infinity)));

  return (
    <Fragment>
      {/* 🏆 Allzeit */}
      <Card>
        <CardHeader>
          <div className="font-semibold">🏆 Allzeit-Highscores</div>
          <div className="mt-0.5 text-xs text-neutral-500">Bester Score je Flipper an dieser Location (heute mitgezählt)</div>
        </CardHeader>
        <CardBody>
          <RecordTable rows={recs.map(({ m, r }) => ({ m, rec: r.best }))} />
        </CardBody>
      </Card>

      {/* 🥇 30 Tage */}
      <Card>
        <CardHeader>
          <div className="font-semibold">🥇 30-Tage-Highscores</div>
          <div className="mt-0.5 text-xs text-neutral-500">Bester Score je Flipper der letzten 30 Tage (heute mitgezählt)</div>
        </CardHeader>
        <CardBody>
          <RecordTable rows={recs.map(({ m, r }) => ({ m, rec: r.month }))} />
        </CardBody>
      </Card>

      {/* 💪 Persönliche Highscores – breit */}
      <Card className="lg:col-span-2">
        <CardHeader>
          <div className="font-semibold">💪 Persönliche Highscores</div>
          <div className="mt-0.5 text-xs text-neutral-500">
            Bestwert jedes Spielers je Flipper an dieser Location · <span className="text-emerald-700">🆕 heute verbessert</span> ·
            fett = Bester am Flipper
          </div>
        </CardHeader>
        <CardBody>
          {!people.length ? (
            <div className="text-sm text-neutral-500">Keine Spieler.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b text-left text-neutral-500">
                    <th className="sticky left-0 z-10 bg-white py-1 pr-3">Spieler</th>
                    {machines.map((m) => (
                      <th key={m.key} className="py-1 px-2 text-right font-semibold whitespace-nowrap" title={m.name}>
                        {m.icon ? `${m.icon} ` : ""}
                        {m.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {grid.map(({ h, cells }) => (
                    <tr key={h.profileId} className="border-b last:border-0 hover:bg-neutral-50">
                      <td className="sticky left-0 z-10 bg-white py-1.5 pr-3 text-[13px] whitespace-nowrap">{h.name}</td>
                      {cells.map((c, i) => {
                        const top = c.best != null && c.best === colMax[i];
                        return (
                          <td
                            key={machines[i].key}
                            className={
                              "py-1.5 px-2 text-right tabular-nums whitespace-nowrap " +
                              (c.improved ? "bg-emerald-50 text-emerald-800 " : "") +
                              (top ? "font-bold" : "text-neutral-700")
                            }
                            title={c.first ? "heute zum ersten Mal gespielt" : c.improved ? "heute verbessert" : undefined}
                          >
                            {c.best == null ? (
                              <span className="text-neutral-300">—</span>
                            ) : (
                              <>
                                {c.improved ? <span className="mr-1">🆕</span> : null}
                                {fmt(c.best)}
                              </>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>
    </Fragment>
  );
}
