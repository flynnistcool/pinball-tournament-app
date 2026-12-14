"use client";

// ⭐ Stern → Unter-Reiter „Technik-Meldungen“ (nur Admins)
// Was deine Flipper selbst an Stern melden (Schalter, Motoren, WLAN …). Stern zeigt nur 7 Tage –
// die App sammelt alles beim Highscore-Abgleich, damit auch ältere Meldungen sichtbar bleiben.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui";
import type { AlertMachine, AlertRow } from "@/lib/stern/alertsStore";
import { fmtDateTime, fmtNum, Segmented } from "./format";

type AlertsResponse = { ok: true; alerts: AlertRow[]; machines: AlertMachine[]; lastFetched: string | null } | { ok: false; error: string; tablesMissing?: boolean };

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Grobe Einteilung der Stern-Texte, damit ähnliche Probleme auffallen */
function category(message: string): { label: string; className: string } {
  const m = message.toLowerCase();
  if (m.includes("wifi") || m.includes("wlan") || m.includes("network")) return { label: "WLAN", className: "bg-sky-100 text-sky-800" };
  if (["motor", "coil", "spule", "malfunction", "device"].some((w) => m.includes(w))) return { label: "Mechanik", className: "bg-orange-100 text-orange-800" };
  if (m.includes("schalter") || m.includes("switch") || /\bsw\.?\s*\d/.test(m)) return { label: "Schalter", className: "bg-purple-100 text-purple-800" };
  return { label: "Sonstiges", className: "bg-neutral-100 text-neutral-700" };
}

export default function SternAlerts() {
  const [data, setData] = useState<AlertsResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [range, setRange] = useState<"week" | "all">("week");
  const [machine, setMachine] = useState("");

  const load = useCallback(async () => {
    try {
      setData((await (await fetch("/api/stern/alerts", { cache: "no-store" })).json()) as AlertsResponse);
    } catch {
      setData({ ok: false, error: "Server nicht erreichbar" });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function refresh() {
    setBusy(true);
    setSyncError(null);
    try {
      const j = (await (await fetch("/api/stern/sync", { method: "POST" })).json()) as { ok: boolean; error?: string };
      if (!j.ok) setSyncError(j.error || "Abgleich fehlgeschlagen");
      await load();
    } catch {
      setSyncError("Server nicht erreichbar");
    } finally {
      setBusy(false);
    }
  }

  const groups = useMemo(() => {
    if (!data?.ok) return [];
    const now = data.lastFetched ? Date.parse(data.lastFetched) : Date.now(); // „7 Tage“ ab dem letzten Abgleich
    const byMachine = new Map(
      data.machines.map((m) => [m.stern_machine_id, { ...m, messages: new Map<string, { message: string; count: number; last: string }>(), total: 0 }])
    );
    for (const a of data.alerts) {
      const g = byMachine.get(a.stern_machine_id);
      if (!g) continue;
      const when = a.event_at || a.first_seen_at;
      if (range === "week" && now - Date.parse(when) > WEEK_MS) continue;
      g.total += 1;
      const msg = g.messages.get(a.message) || { message: a.message, count: 0, last: when };
      msg.count += 1;
      if (Date.parse(when) > Date.parse(msg.last)) msg.last = when;
      g.messages.set(a.message, msg);
    }
    return [...byMachine.values()]
      .filter((g) => !machine || String(g.stern_machine_id) === machine)
      .sort((a, b) => b.total - a.total || a.title.localeCompare(b.title, "de"));
  }, [data, range, machine]);

  if (!data) return <div className="text-neutral-500">Lade Technik-Meldungen …</div>;
  if (!data.ok) {
    return <div className={"rounded-xl p-3 text-sm " + (data.tablesMissing ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-800")}>{data.error}</div>;
  }

  const withAlerts = groups.filter((g) => g.total > 0);
  const without = groups.filter((g) => g.total === 0);
  const total = withAlerts.reduce((s, g) => s + g.total, 0);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Technik-Meldungen</h2>
        <p className="text-sm text-neutral-500">
          Was deine Flipper selbst an Stern melden (z. B. Schalter, Motoren, WLAN). Stern zeigt nur die letzten 7 Tage – die App sammelt alles, was sie
          einmal gesehen hat.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={range} onChange={setRange} options={[["week", "Letzte 7 Tage"], ["all", "Alle gesammelten"]]} />
        <label className="text-sm text-neutral-600">
          Gerät{" "}
          <select value={machine} onChange={(e) => setMachine(e.target.value)} className="rounded-lg border px-2 py-1">
            <option value="">Alle Geräte</option>
            {[...data.machines]
              .sort((a, b) => a.title.localeCompare(b.title, "de"))
              .map((m) => (
                <option key={m.stern_machine_id} value={m.stern_machine_id}>
                  {m.title} {m.model}
                </option>
              ))}
          </select>
        </label>
        <div className="flex-1" />
        <span className="text-xs text-neutral-500">Stand {fmtDateTime(data.lastFetched)}</span>
        <Button disabled={busy} onClick={refresh}>
          {busy ? "Lädt …" : "🔄 Aktualisieren"}
        </Button>
      </div>
      {syncError ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{syncError}</div> : null}

      <p className="font-medium">
        {total === 0
          ? "Keine Meldungen in diesem Zeitraum. 👍"
          : `${fmtNum(total)} Meldung${total === 1 ? "" : "en"} an ${withAlerts.length} Gerät${withAlerts.length === 1 ? "" : "en"}`}
      </p>

      {withAlerts.map((g) => (
        <section key={g.stern_machine_id} className="rounded-2xl border bg-white shadow-sm">
          <header className="flex items-center gap-2 border-b px-4 py-2">
            <h3 className="flex-1 font-semibold">
              {g.title} <span className="font-normal text-neutral-500">{g.model}</span>
            </h3>
            <span className="rounded-full bg-amber-100 px-2 text-sm font-semibold text-amber-900">{g.total}</span>
            <span className={"text-xs " + (g.online ? "text-emerald-700" : "text-neutral-400")}>{g.online ? "online" : "offline"}</span>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-neutral-500">
                <tr>
                  <th className="px-4 py-1.5 font-normal">Art</th>
                  <th className="py-1.5 pr-2 font-normal">Meldung</th>
                  <th className="py-1.5 pr-2 font-normal">Anzahl</th>
                  <th className="py-1.5 pr-4 font-normal">Zuletzt</th>
                </tr>
              </thead>
              <tbody>
                {[...g.messages.values()]
                  .sort((a, b) => Date.parse(b.last) - Date.parse(a.last))
                  .map((m) => {
                    const c = category(m.message);
                    return (
                      <tr key={m.message} className="border-t">
                        <td className="px-4 py-1.5">
                          <span className={"rounded px-1.5 text-xs font-semibold " + c.className}>{c.label}</span>
                        </td>
                        <td className="py-1.5 pr-2">{m.message}</td>
                        <td className="py-1.5 pr-2 tabular-nums">{m.count}×</td>
                        <td className="whitespace-nowrap py-1.5 pr-4 text-neutral-500">{fmtDateTime(m.last)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {without.length ? <p className="text-sm text-neutral-500">Ohne Meldungen: {without.map((g) => `${g.title}${g.model ? ` ${g.model}` : ""}`).join(", ")}</p> : null}
    </div>
  );
}
