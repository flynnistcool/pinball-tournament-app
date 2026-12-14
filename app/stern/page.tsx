"use client";

// 🎯 Stern-Seite (nur Admins): deine Stern-Heimgeräte mit Highscores und Technik-Meldungen.
// Daten kommen aus Supabase (/api/stern/home). "Aktualisieren" holt sie neu von Stern (/api/stern/sync).
// Solange supabase_stern.sql nicht ausgeführt ist, kommen sie direkt von Stern (wie Schritt 1).

import { useCallback, useEffect, useRef, useState } from "react";
import { Card, CardBody, CardHeader, Button } from "@/components/ui";
import type { SternMachine } from "@/lib/stern/homeMachines";

type SyncInfo = { at: string; machines: number; newHighScores: number; requests: number };
type RecentRow = { stern_machine_id: number; title: string; score: number; name: string; rank_when_seen: number | null; first_seen_at: string };
type HomeResponse =
  | {
      ok: true;
      source: "db" | "stern";
      tablesMissing?: boolean;
      machines: SternMachine[];
      sync: SyncInfo | null;
      lastError: { at: string; error: string } | null;
      recent: RecentRow[];
    }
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
  const [note, setNote] = useState<string | null>(null);
  const started = useRef(false); // Startabgleich nur einmal (React ruft den Effekt im Testmodus doppelt auf)

  const read = useCallback(async (refresh = false): Promise<HomeResponse> => {
    try {
      const res = await fetch(`/api/stern/home${refresh ? "?refresh=1" : ""}`, { cache: "no-store" });
      const json = (await res.json()) as HomeResponse;
      setData(json);
      return json;
    } catch {
      const json: HomeResponse = { ok: false, error: "Server nicht erreichbar" };
      setData(json);
      return json;
    }
  }, []);

  const sync = useCallback(async () => {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/stern/sync", { method: "POST", cache: "no-store" });
      const json = (await res.json()) as { ok: boolean; error?: string; sync?: SyncInfo & { skipped?: boolean } };
      if (!json.ok) setNote(json.error || "Abgleich fehlgeschlagen");
      else if (json.sync?.skipped) setNote("Gerade erst abgeglichen – Stern wird höchstens alle 2 Minuten gefragt.");
      else if (json.sync) setNote(`Abgeglichen: ${json.sync.machines} Geräte, ${json.sync.newHighScores} neue Highscore-Einträge, ${json.sync.requests} Stern-Anfragen.`);
      await read();
    } finally {
      setBusy(false);
    }
  }, [read]);

  const refresh = useCallback(async () => {
    if (data?.ok && data.tablesMissing) {
      setBusy(true);
      try {
        await read(true);
      } finally {
        setBusy(false);
      }
    } else {
      await sync();
    }
  }, [data, read, sync]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      setBusy(true);
      try {
        const first = await read();
        setBusy(false);
        // Tabellen da, aber noch nie abgeglichen → gleich einmal holen
        if (first.ok && first.source === "db" && !first.sync) await sync();
      } finally {
        setBusy(false);
      }
    })();
  }, [read, sync]);

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <a href="/t" className="text-sm text-neutral-500 hover:underline">
          ← Zur App
        </a>
        <h1 className="flex-1 text-2xl font-bold">🎯 Stern – meine Heimgeräte</h1>
        {data?.ok && data.sync ? (
          <span className="text-xs text-neutral-500">
            Stand {fmtDateTime(data.sync.at)} · {data.source === "db" ? "aus der Datenbank" : "direkt von Stern"}
          </span>
        ) : null}
        <Button disabled={busy} onClick={refresh}>
          {busy ? "Lädt …" : "🔄 Aktualisieren"}
        </Button>
      </div>

      {data?.ok && data.tablesMissing ? (
        <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          💾 Die Stern-Tabellen fehlen noch – bitte <b>supabase_stern.sql</b> im Supabase SQL-Editor ausführen. Bis dahin kommen
          die Daten direkt von Stern und werden nicht gespeichert.
        </div>
      ) : null}
      {note ? <div className="rounded-xl bg-neutral-100 p-3 text-sm text-neutral-700">{note}</div> : null}
      {data?.ok && data.lastError ? (
        <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          Letzter Abgleich am {fmtDateTime(data.lastError.at)} fehlgeschlagen: {data.lastError.error}
        </div>
      ) : null}
      {!data && busy ? <div className="text-neutral-500">Lade … (beim ersten Mal von Stern ca. 15–30 Sekunden)</div> : null}
      {data && !data.ok ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{data.error}</div> : null}

      {data?.ok && data.recent.length ? (
        <Card>
          <CardHeader>
            <div className="font-semibold">🆕 Neu in den Highscore-Tabellen</div>
          </CardHeader>
          <CardBody>
            <ul className="space-y-1 text-sm">
              {data.recent.map((r) => (
                <li key={`${r.stern_machine_id}-${r.score}-${r.name}`} className="flex flex-wrap items-baseline gap-2">
                  <span className="w-32 shrink-0 text-xs text-neutral-500">{fmtDateTime(r.first_seen_at)}</span>
                  <span className="font-medium">{r.title}</span>
                  <span className="text-neutral-600">
                    {r.name || "?"} · {fmtScore(r.score)}
                    {r.rank_when_seen ? ` · ${HS_LABELS[r.rank_when_seen - 1] || `Platz ${r.rank_when_seen}`}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}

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
