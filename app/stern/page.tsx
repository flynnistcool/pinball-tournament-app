"use client";

// 🎯 Stern-Seite (nur Admins): deine Stern-Heimgeräte mit Highscores und Technik-Meldungen.
// Daten kommen von /api/stern/home (Server fragt Stern höchstens alle 10 Min.).
// Schritt 1 der Stern-Anbindung – noch ohne Datenbank.

import { useCallback, useEffect, useState } from "react";
import { Card, CardBody, CardHeader, Button } from "@/components/ui";
import type { SternMachine } from "@/lib/stern/homeMachines";

type HomeResponse =
  | { ok: true; machines: SternMachine[]; fetchedAt: string; fromCache: boolean; sternRequests: number }
  | { ok: false; error: string };

const fmtScore = (n: number) => n.toLocaleString("de-DE");
const fmtDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "–";
const HS_LABELS = ["Grand Champion", "Highscore 1", "Highscore 2", "Highscore 3", "Highscore 4"];

function MachineCard({ m }: { m: SternMachine }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-3">
          {m.image ? <img src={m.image} alt="" className="h-10 w-10 rounded-lg object-cover" /> : null}
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{m.title}</div>
            <div className="text-xs text-neutral-500">
              {m.model} · {m.online ? "🟢 online" : "⚪ offline"} · zuletzt gespielt {fmtDateTime(m.lastPlayed)}
            </div>
          </div>
        </div>
      </CardHeader>
      <CardBody>
        {m.highScores.length ? (
          <ol className="space-y-1 text-sm">
            {m.highScores.slice(0, 5).map((h) => (
              <li key={h.rank} className="flex items-baseline gap-2">
                <span className="w-28 shrink-0 text-xs text-neutral-500">{HS_LABELS[h.rank - 1] || `Platz ${h.rank}`}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{h.name || h.initials || "?"}</span>
                <span className="tabular-nums">{fmtScore(h.score)}</span>
              </li>
            ))}
          </ol>
        ) : (
          <div className="text-sm text-neutral-500">Keine Highscores von Stern.</div>
        )}
        {m.alerts.length ? (
          <div className="mt-3 rounded-xl bg-amber-50 p-2 text-xs text-amber-900">
            <div className="mb-1 font-semibold">⚠️ Technik-Meldungen (letzte 7 Tage)</div>
            <ul className="space-y-0.5">
              {m.alerts.map((a, i) => (
                <li key={i}>
                  {a.message}
                  {a.date ? <span className="text-amber-700"> · {fmtDateTime(a.date)}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}

export default function SternPage() {
  const [data, setData] = useState<HomeResponse | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (refresh: boolean) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/stern/home${refresh ? "?refresh=1" : ""}`, { cache: "no-store" });
      setData((await res.json()) as HomeResponse);
    } catch {
      setData({ ok: false, error: "Server nicht erreichbar" });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <a href="/t" className="text-sm text-neutral-500 hover:underline">
          ← Zur App
        </a>
        <h1 className="flex-1 text-2xl font-bold">🎯 Stern – meine Heimgeräte</h1>
        {data?.ok ? (
          <span className="text-xs text-neutral-500">
            Stand {fmtDateTime(data.fetchedAt)}
            {data.fromCache ? " (gespeichert)" : ""} · {data.sternRequests} Stern-Anfragen seit Serverstart
          </span>
        ) : null}
        <Button disabled={busy} onClick={() => load(true)}>
          {busy ? "Lädt …" : "🔄 Aktualisieren"}
        </Button>
      </div>

      {!data && busy ? <div className="text-neutral-500">Lade von Stern … (beim ersten Mal ca. 15–30 Sekunden)</div> : null}
      {data && !data.ok ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{data.error}</div> : null}

      {data?.ok ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.machines.map((m) => (
            <MachineCard key={m.id} m={m} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
