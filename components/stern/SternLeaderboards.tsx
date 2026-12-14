"use client";

// ⭐ Stern → Unter-Reiter „Ranglisten“ (nur Admins)
// Stern-Ranglisten an deinen Orten – zu Hause und unterwegs, laufend und beendet, jeweils mit kompletter Liste.
// Daten aus Supabase (/api/stern/leaderboards); „Aktualisieren“ gleicht in Etappen mit Stern ab.

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, CardBody, CardHeader, Input } from "@/components/ui";
import type { LbGame } from "@/lib/stern/leaderboards";
import type { LbEventRow, LbLocationRow, MyRankRow } from "@/lib/stern/leaderboardsStore";

type LbResponse =
  | { ok: true; events: LbEventRow[]; locations: LbLocationRow[]; myRanks: MyRankRow[]; overviewAt: string | null; username: string | null }
  | { ok: false; error: string; tablesMissing?: boolean };
type SyncResponse = { ok: boolean; error?: string; tablesMissing?: boolean; sync?: { remaining: number; scoresFetched: number; overviewRan: boolean } };

const TOP = 5;
const AUTO_SYNC_AFTER_MS = 30 * 60 * 1000;
const fmtScore = (n: number) => n.toLocaleString("de-DE");
const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }) : "–");
const fmtDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "–";

/** Datumszeile einer Rangliste; "now" = Zeitpunkt des letzten Abgleichs */
function dateText(e: LbEventRow, now: number): string {
  if (e.running && !e.stop_at) return `läuft dauerhaft seit ${fmtDate(e.start_at)}`;
  if (e.running) {
    const days = Math.max(0, Math.floor((Date.parse(e.stop_at!) - now) / 86400000));
    return `${fmtDate(e.start_at)} – ${fmtDate(e.stop_at)} · noch ${days} Tag${days === 1 ? "" : "e"}`;
  }
  if (e.past) return `${fmtDate(e.start_at)} – ${fmtDate(e.stop_at)} · beendet`;
  return `beginnt am ${fmtDate(e.start_at)}`;
}

function Rows({ game, showAll }: { game: LbGame; showAll: boolean }) {
  if (!game.entries.length) return <div className="text-sm text-neutral-500">Noch keine Scores.</div>;
  const shown = showAll ? game.entries : game.entries.filter((r) => r.rank <= TOP || r.me);
  return (
    <ol className="space-y-0.5 text-sm">
      {shown.map((r, i) => (
        <li key={`${r.rank}-${r.username}`}>
          {i > 0 && r.rank > shown[i - 1].rank + 1 ? <div className="pl-7 text-neutral-400">…</div> : null}
          <div className={"flex items-center gap-2 rounded-lg px-1.5 py-0.5 " + (r.me ? "bg-amber-100 font-semibold" : "")}>
            <span className="w-6 shrink-0 text-right tabular-nums text-neutral-500">{r.rank}.</span>
            {r.avatar ? (
              <img src={r.avatar} alt="" className="h-5 w-5 shrink-0 rounded-full" style={{ background: r.color || "#ddd" }} />
            ) : (
              <span className="h-5 w-5 shrink-0 rounded-full" style={{ background: r.color || "#ddd" }} />
            )}
            <span className="min-w-0 flex-1 truncate">{r.me ? "Du" : r.username}</span>
            <span className="tabular-nums">{fmtScore(r.score)}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}

function GameCard({ code, game, myRanks }: { code: string; game: LbGame; myRanks: MyRankRow[] }) {
  const [showAll, setShowAll] = useState(false);
  const mine = game.entries.find((r) => r.me);
  const steps = myRanks.filter((h) => h.code === code && h.game === game.name);
  return (
    <div className={"rounded-xl border p-3 " + (mine ? "border-amber-300 bg-amber-50/40" : "border-neutral-200")}>
      <div className="mb-2 flex items-baseline gap-2">
        <div className="min-w-0 flex-1 truncate font-semibold">{game.name}</div>
        {mine ? (
          <span className="shrink-0 rounded-full bg-amber-400 px-2 py-0.5 text-xs font-semibold text-amber-950">
            Platz {mine.rank} von {game.entries.length}
          </span>
        ) : (
          <span className="shrink-0 text-xs text-neutral-500">{game.entries.length} Spieler</span>
        )}
      </div>
      <Rows game={game} showAll={showAll} />
      {game.entries.length > TOP + 1 ? (
        <button type="button" onClick={() => setShowAll(!showAll)} className="mt-1 text-xs text-sky-700 hover:underline">
          {showAll ? "Weniger anzeigen" : `Alle ${game.entries.length} anzeigen`}
        </button>
      ) : null}
      {steps.length > 1 ? (
        <div className="mt-2 text-xs text-neutral-600">
          Dein Verlauf:{" "}
          {steps.map((s, i) => (
            <span key={s.at}>
              {i > 0 ? " → " : ""}
              {s.rank}
              <span className="text-neutral-400"> ({fmtDate(s.at)})</span>
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function EventCard({ e, location, myRanks, now }: { e: LbEventRow; location?: LbLocationRow; myRanks: MyRankRow[]; now: number }) {
  const games = e.games || [];
  const myGames = games.filter((g) => g.entries.some((r) => r.me));
  const best = myGames.map((g) => ({ name: g.name, rank: g.entries.find((r) => r.me)!.rank })).sort((a, b) => a.rank - b.rank)[0];
  const border = e.running ? "border-l-emerald-500" : e.past ? "border-l-neutral-300" : "border-l-sky-500";
  return (
    <Card className={"border-l-4 " + border}>
      <CardHeader>
        <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
          <div className="min-w-0 flex-1">
            <div className="text-lg font-semibold">{e.name}</div>
            <div className="text-xs text-neutral-500">
              📍 {location?.name || "Ort unbekannt"}
              {e.city ? ` · ${e.city}` : ""} · {e.stern_event ? "Stern-Event" : "vom Betreiber angelegt"}
            </div>
          </div>
          <div className="text-right text-xs">
            <div className={e.running ? "font-medium text-emerald-700" : "text-neutral-500"}>{dateText(e, now)}</div>
            <div className="text-neutral-600">
              {best
                ? `${myGames.length} von ${games.length} Spielen · bester Platz: ${best.rank} (${best.name})`
                : e.scores_fetched_at
                ? `${games.length} Spiele · du bist nicht dabei`
                : "Scores werden noch geladen …"}
            </div>
          </div>
        </div>
      </CardHeader>
      {games.length ? (
        <CardBody>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[...games]
              .sort((a, b) => Number(b.entries.some((r) => r.me)) - Number(a.entries.some((r) => r.me)) || a.name.localeCompare(b.name, "de"))
              .map((g) => (
                <GameCard key={g.name} code={e.code} game={g} myRanks={myRanks} />
              ))}
          </div>
        </CardBody>
      ) : null}
    </Card>
  );
}

function LocationsPanel({
  locations,
  events,
  onAdded,
  onRemoved,
}: {
  locations: LbLocationRow[];
  events: LbEventRow[];
  onAdded: () => void;
  onRemoved: () => void;
}) {
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/stern/leaderboards/locations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ link }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || "Ort konnte nicht hinzugefügt werden");
      setLink("");
      onAdded();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(l: LbLocationRow) {
    if (!window.confirm(`„${l.name || l.id}“ nicht mehr verfolgen? Die gespeicherten Ranglisten dieses Ortes werden gelöscht.`)) return;
    await fetch("/api/stern/leaderboards/locations/remove", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: l.id }),
    });
    onRemoved();
  }

  return (
    <Card>
      <CardHeader>
        <div className="font-semibold">📍 Orte</div>
      </CardHeader>
      <CardBody>
        <div className="flex flex-wrap gap-2">
          {locations.map((l) => {
            const all = events.filter((e) => e.location_id === l.id);
            return (
              <span key={l.id} className="inline-flex items-center gap-2 rounded-xl border bg-neutral-50 py-1.5 pl-3 pr-1.5 text-sm">
                <span>
                  <span className="font-medium">{l.name || `Ort ${l.id}`}</span>
                  <span className="block text-xs text-neutral-500">
                    {l.city ? `${l.city} · ` : ""}
                    {all.filter((e) => e.with_me).length}/{all.length} Ranglisten mit dir ·{" "}
                    {l.source === "auto" ? "automatisch gefunden" : "von dir hinzugefügt"}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => remove(l)}
                  title="Ort nicht mehr verfolgen"
                  className="rounded-lg px-2 text-lg leading-none text-neutral-400 hover:bg-red-50 hover:text-red-600"
                >
                  ×
                </button>
              </span>
            );
          })}
          {!locations.length ? <span className="text-sm text-neutral-500">Noch keine Orte.</span> : null}
        </div>
        <div className="mt-3 flex gap-2">
          <Input
            value={link}
            placeholder="Link einer Stern-Rangliste oder eines Ortes einfügen"
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && link.trim() && !busy) void add();
            }}
          />
          <Button disabled={busy || !link.trim()} onClick={add} className="shrink-0">
            {busy ? "Suche …" : "Ort hinzufügen"}
          </Button>
        </div>
        <div className="mt-2 text-xs text-neutral-500">
          Orte mit laufenden Ranglisten, in denen du stehst, findet die App selbst. Andere Orte (z. B. mit Dauer-Ranglisten) fügst du
          hinzu, indem du den Link aus Insider Connected hier einfügst – dann erscheinen alle laufenden und beendeten Ranglisten
          dieses Ortes.
        </div>
        {error ? <div className="mt-2 rounded-xl bg-red-50 p-2 text-sm text-red-800">{error}</div> : null}
      </CardBody>
    </Card>
  );
}

export default function SternLeaderboards() {
  const [data, setData] = useState<LbResponse | null>(null);
  const [onlyMine, setOnlyMine] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const started = useRef(false);

  const load = useCallback(async (all: boolean): Promise<LbResponse> => {
    try {
      const res = await fetch(`/api/stern/leaderboards${all ? "?all=1" : ""}`, { cache: "no-store" });
      const json = (await res.json()) as LbResponse;
      setData(json);
      return json;
    } catch {
      const json: LbResponse = { ok: false, error: "Server nicht erreichbar" };
      setData(json);
      return json;
    }
  }, []);

  /** Gleicht in Etappen ab, bis nichts mehr übrig ist; lädt nach jeder Etappe neu */
  const sync = useCallback(
    async (force: boolean, all: boolean) => {
      setSyncing(true);
      setSyncError(null);
      setProgress("Frage Stern …");
      try {
        for (let step = 0; step < 20; step++) {
          const res = await fetch("/api/stern/leaderboards/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ force: force && step === 0 }),
          });
          const json = (await res.json()) as SyncResponse;
          if (!json.ok) {
            setSyncError(json.error || "Abgleich fehlgeschlagen");
            break;
          }
          await load(all);
          const left = json.sync?.remaining ?? 0;
          if (!left) break;
          setProgress(`Lade Ranglisten von Stern … noch ${left} übrig`);
        }
      } catch {
        setSyncError("Server nicht erreichbar");
      } finally {
        setSyncing(false);
        setProgress(null);
      }
    },
    [load]
  );

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const first = await load(false);
      const stale = first.ok && (!first.overviewAt || Date.now() - Date.parse(first.overviewAt) > AUTO_SYNC_AFTER_MS);
      if (stale) await sync(false, false);
    })();
  }, [load, sync]);

  function toggle(mine: boolean) {
    setOnlyMine(mine);
    void load(!mine);
  }

  if (!data) return <div className="text-neutral-500">Lade Ranglisten …</div>;
  if (!data.ok) {
    return (
      <div className={"rounded-xl p-3 text-sm " + (data.tablesMissing ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-800")}>
        {data.tablesMissing ? "💾 " : ""}
        {data.error}
      </div>
    );
  }

  const now = data.overviewAt ? Date.parse(data.overviewAt) : 0;
  const events = data.events.filter((e) => !onlyMine || e.with_me);
  const locById = new Map(data.locations.map((l) => [l.id, l]));
  const byStart = (a: LbEventRow, b: LbEventRow) => Date.parse(b.start_at || "") - Date.parse(a.start_at || "");
  const groups: [string, LbEventRow[]][] = [
    ["Laufend", events.filter((e) => e.running).sort(byStart)],
    ["Demnächst", events.filter((e) => !e.running && !e.past).sort((a, b) => -byStart(a, b))],
    ["Beendet", events.filter((e) => e.past).sort((a, b) => Date.parse(b.stop_at || "") - Date.parse(a.stop_at || ""))],
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">Ranglisten an deinen Orten</h2>
        <div className="flex rounded-full border p-0.5 text-sm">
          <button
            type="button"
            onClick={() => toggle(true)}
            className={"rounded-full px-3 py-1 " + (onlyMine ? "bg-black text-white" : "text-neutral-600")}
          >
            Mit mir
          </button>
          <button
            type="button"
            onClick={() => toggle(false)}
            className={"rounded-full px-3 py-1 " + (!onlyMine ? "bg-black text-white" : "text-neutral-600")}
          >
            Alle an meinen Orten
          </button>
        </div>
        <div className="flex-1" />
        <span className="text-xs text-neutral-500">Stand {fmtDateTime(data.overviewAt)}</span>
        <Button disabled={syncing} onClick={() => sync(true, !onlyMine)}>
          {syncing ? "Lädt …" : "🔄 Aktualisieren"}
        </Button>
      </div>

      {progress ? <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">⏳ {progress} – die Seite aktualisiert sich von selbst.</div> : null}
      {syncError ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{syncError}</div> : null}

      <LocationsPanel locations={data.locations} events={data.events} onAdded={() => sync(false, !onlyMine)} onRemoved={() => load(!onlyMine)} />

      {groups.every(([, list]) => !list.length) ? (
        <div className="text-sm text-neutral-500">
          {syncing ? "Ranglisten werden geladen …" : "Keine Ranglisten gefunden. Füge oben einen Ort hinzu."}
        </div>
      ) : null}

      {groups.map(([title, list]) =>
        list.length ? (
          <div key={title} className="space-y-3">
            <h3 className="pt-2 text-base font-semibold">
              {title} <span className="font-normal text-neutral-400">({list.length})</span>
            </h3>
            {list.map((e) => (
              <EventCard key={e.code} e={e} location={locById.get(e.location_id || "")} myRanks={data.myRanks} now={now} />
            ))}
          </div>
        ) : null
      )}
    </div>
  );
}
