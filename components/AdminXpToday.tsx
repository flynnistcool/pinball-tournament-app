"use client";

// ⭐ XP heute (Admin, unter dem Turnier): wie viele Erfahrungspunkte jeder in DIESEM Turnier bekommt + 🎖️ Rang
// (vorher → jetzt, ⬆️ Aufstieg) + 🎭 Rang-Thema (GLOBAL – gilt überall: Admin, Handy, Profil). Gebucht wird beim Turnier-Beenden (lib/xpBookingServer),
// stimmt die Buchung nicht mehr (z. B. späte Meldung), gibt es hier den Knopf „XP neu buchen“.
// Daten: /api/tournaments/xp (lib/xpTournamentServer.ts, Regeln lib/xpRules.ts, Ränge lib/xpRanks.ts).
// KEIN Zeit-Takt – neu geladen wird nur bei einem Anlass:
//   beim Öffnen · ein Match/Flipper ist fertig (15 s später, damit Ticker-Meldungen wie Highscores schon stehen) ·
//   Turnierstatus/Finale-Status ändert sich · Elo neu gerechnet („pb:eloChanged“) · Finale läuft: alle 5 Min. · Knopf ↻

import { useEffect, useRef, useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui";
import { XP_KIND_INFO, type XpKind } from "@/lib/xpRules";
import type { TournamentXp } from "@/lib/xpTournamentServer";
import { XP_RANK_THEMES, xpRank, xpRankTheme } from "@/lib/xpRanks";

type XpRes = TournamentXp & {
  before?: Record<string, number>;
  booked?: Record<string, number>;
  missingTable?: boolean;
  theme?: string | null;
  hint?: string;
};

const DELAY_MS = 15_000;
const FINALE_MS = 5 * 60_000;
const KINDS = Object.keys(XP_KIND_INFO) as XpKind[];
const fmt = (n: number) => Number(n ?? 0).toLocaleString("de-DE");

function medal(place: number) {
  return place === 1 ? "🥇" : place === 2 ? "🥈" : place === 3 ? "🥉" : null;
}

/** Anzahl fertiger Matches (alle, die gespielt haben, haben einen Platz) */
function finishedMatchCount(data: any): number {
  const by = new Map<string, any[]>();
  for (const mp of (data?.match_players ?? []) as any[]) {
    const k = String(mp?.match_id ?? "");
    const arr = by.get(k);
    if (arr) arr.push(mp);
    else by.set(k, [mp]);
  }
  let n = 0;
  for (const list of Array.from(by.values())) {
    const present = list.filter((x) => !x?.absent);
    if (present.length >= 2 && present.every((x) => x?.position != null)) n++;
  }
  return n;
}

export default function AdminXpToday({ code, data }: { code: string; data: any }) {
  const [res, setRes] = useState<XpRes | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const status = String(data?.tournament?.status ?? "");
  const finStatus = String(data?.final_stage?.status ?? "");
  const finRunning = !!data?.final_stage && finStatus !== "finished";
  const doneMatches = finishedMatchCount(data);

  const timer = useRef<number | undefined>(undefined);
  const alive = useRef(true);
  const reqNo = useRef(0);
  const first = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = undefined;
    };
  }, []);

  async function load() {
    timer.current = undefined;
    if (!code) return;
    const no = ++reqNo.current;
    setBusy(true);
    try {
      const r = await fetch(`/api/tournaments/xp?code=${encodeURIComponent(code)}&_ts=${Date.now()}`, { cache: "no-store" });
      const j = await r.json().catch(() => null);
      if (!alive.current || no !== reqNo.current) return;
      if (!j?.ok) setError(String(j?.error ?? `Fehler ${r.status}`));
      else {
        setError(null);
        setRes(j as XpRes);
      }
    } catch {
      if (alive.current && no === reqNo.current) setError("Netzwerkfehler");
    } finally {
      if (alive.current && no === reqNo.current) setBusy(false);
    }
  }
  async function post(body: Record<string, unknown>) {
    setSaving(true);
    try {
      const r = await fetch("/api/tournaments/xp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, ...body }),
      });
      const j = await r.json().catch(() => null);
      if (!j?.ok) alert(`⚠️ ${String(j?.error ?? `Fehler ${r.status}`)}`);
      await load();
    } finally {
      if (alive.current) setSaving(false);
    }
  }
  function schedule(delay: number) {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(load, delay);
  }

  // Anlass: Öffnen, fertiges Match, Status, Finale-Status
  const key = `${status}|${doneMatches}|${finStatus}`;
  useEffect(() => {
    if (!code) return;
    schedule(first.current ? 0 : DELAY_MS);
    first.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, key]);

  // Elo neu gerechnet
  useEffect(() => {
    const on = () => schedule(2_000);
    window.addEventListener("pb:eloChanged", on);
    return () => window.removeEventListener("pb:eloChanged", on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // Finale läuft: Spiele kommen nicht über die Turnierdaten → alle 5 Min. (nicht im Hintergrund-Tab)
  useEffect(() => {
    if (!code || !finRunning) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, FINALE_MS);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, finRunning]);

  if (res?.solo) return null;
  const rows = res?.rows ?? [];
  const places = rows.map((r) => 1 + rows.filter((o) => o.total > r.total).length);
  const finished = status === "finished";
  const themeId = res?.theme ?? null;
  const theme = xpRankTheme(themeId);
  const before = res?.before ?? {};
  const hasRanks = !!res && !res.missingTable && !!res.before;
  const sumToday = rows.reduce((s, r) => s + r.total, 0);
  const sumBooked = rows.reduce((s, r) => s + (res?.booked?.[r.profileId] ?? 0), 0);
  const bookedOk = rows.every((r) => (res?.booked?.[r.profileId] ?? 0) === r.total);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <div className="font-semibold">⭐ XP heute</div>
          <div className="flex items-center gap-2">
          {res ? (
            <select
              className="rounded-md border bg-white px-1 py-0.5 text-xs"
              value={theme.id}
              disabled={saving}
              onChange={(e) => post({ action: "theme", theme: e.target.value })}
              title="🎭 Rang-Namen – gilt überall (Admin, Handy, Profil), bis du es zurückstellst"
            >
              {XP_RANK_THEMES.map((th) => (
                <option key={th.id} value={th.id}>
                  {th.icon} {th.id === "standard" ? "Ränge: Standard" : th.label}
                </option>
              ))}
            </select>
          ) : null}
          <button
            type="button"
            className="rounded-md border px-2 py-0.5 text-xs text-neutral-600 hover:bg-neutral-50 disabled:opacity-50"
            onClick={() => load()}
            disabled={busy}
            title="neu rechnen"
          >
            {busy ? "…" : "↻"}
          </button>
          </div>
        </div>
        <div className="mt-0.5 text-xs text-neutral-500">
          {finished
            ? "Erfahrungspunkte aus diesem Turnier"
            : "Stand jetzt – 🚀 Aufholjagd und 📈 Elo-Gewinner können sich noch ändern, 🥋 Flawless kommt am Ende"}
          {theme.id !== "standard" ? ` · ${theme.icon} Ränge überall im Thema „${theme.label}“` : ""}
        </div>
      </CardHeader>
      <CardBody>
        {error ? <div className="mb-2 text-sm text-red-600">{error}</div> : null}
        {!res ? (
          <div className="text-sm text-neutral-500">Lade…</div>
        ) : !rows.length ? (
          <div className="text-sm text-neutral-500">Noch keine Spieler.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-neutral-500">
                  <th className="py-1 pr-2">#</th>
                  <th className="py-1 pr-2">Spieler</th>
                  <th className="py-1 pr-2 text-right">XP</th>
                  {hasRanks ? <th className="py-1 pr-2">🎖️ Rang</th> : null}
                  <th className="py-1 pr-2">woher</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const kinds = KINDS.filter((k) => (r.byKind[k] ?? 0) > 0);
                  const isOpen = open === r.profileId;
                  return (
                    <tr
                      key={r.profileId}
                      className={`cursor-pointer border-b align-top last:border-0 hover:bg-neutral-50 ${isOpen ? "bg-amber-50" : ""}`}
                      onClick={() => setOpen(isOpen ? null : r.profileId)}
                      title="antippen = Einzelheiten"
                    >
                      <td className="py-1 pr-2 tabular-nums text-neutral-500">{r.total > 0 ? medal(places[i]) ?? `${places[i]}.` : `${places[i]}.`}</td>
                      <td className="py-1 pr-2 whitespace-nowrap">{r.name}</td>
                      <td className="py-1 pr-2 text-right font-semibold tabular-nums">{fmt(r.total)}</td>
                      {hasRanks
                        ? (() => {
                            const xb = before[r.profileId] ?? 0;
                            const rb = xpRank(xb, themeId);
                            const ra = xpRank(xb + r.total, themeId);
                            const up = ra.index - rb.index;
                            return (
                              <td className="py-1 pr-2 text-xs whitespace-nowrap" title={`${fmt(xb + r.total)} XP gesamt${ra.next != null ? ` · noch ${fmt(ra.next - xb - r.total)} bis zum nächsten Rang` : ""}`}>
                                <span className="font-semibold">{ra.label}</span>
                                {up > 0 ? (
                                  <span className="ml-1 rounded bg-emerald-100 px-1 font-semibold text-emerald-700">⬆️{up > 1 ? ` ${up}` : ""}</span>
                                ) : null}
                                <span className="ml-1 inline-block h-1.5 w-10 overflow-hidden rounded bg-neutral-200 align-middle">
                                  <span className="block h-full bg-amber-400" style={{ width: `${Math.round(ra.progress * 100)}%` }} />
                                </span>
                                {isOpen && up > 0 ? <div className="text-[11px] text-neutral-500">vorher {rb.label}</div> : null}
                              </td>
                            );
                          })()
                        : null}
                      <td className="py-1 pr-2 text-xs text-neutral-600">
                        {!kinds.length ? (
                          <span className="text-neutral-300">—</span>
                        ) : isOpen ? (
                          <div className="space-y-0.5">
                            {kinds.map((k) => (
                              <div key={k}>
                                {XP_KIND_INFO[k].icon} {XP_KIND_INFO[k].label}: <b>{fmt(r.byKind[k] as number)}</b>
                                {r.notes[k]?.length ? (
                                  <span className="text-neutral-400">
                                    {" "}
                                    ({r.notes[k]!.length > 3 ? `${r.notes[k]!.length}×` : r.notes[k]!.join(", ")})
                                  </span>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="flex flex-wrap gap-x-2 gap-y-0.5">
                            {kinds.map((k) => (
                              <span key={k} className="whitespace-nowrap" title={XP_KIND_INFO[k].label}>
                                {XP_KIND_INFO[k].icon} {fmt(r.byKind[k] as number)}
                              </span>
                            ))}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {res?.notes?.length ? <div className="mt-2 text-[11px] text-amber-700">{res.notes.join(" · ")}</div> : null}
        {res?.missingTable ? (
          <div className="mt-2 text-[11px] text-amber-700">💾 {res.hint ?? "XP-Speicher fehlt noch – bitte supabase_xp.sql im Supabase SQL-Editor ausführen."}</div>
        ) : finished && rows.length ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            {bookedOk ? (
              <span className="text-emerald-700">✅ {fmt(sumBooked)} XP gebucht</span>
            ) : (
              <>
                <span className="text-amber-700">
                  ⚠️ gebucht {fmt(sumBooked)} XP, nachgerechnet {fmt(sumToday)} XP
                </span>
                <button
                  type="button"
                  className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                  disabled={saving}
                  onClick={() => post({ action: "book" })}
                >
                  {saving ? "…" : "⭐ XP neu buchen"}
                </button>
              </>
            )}
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
