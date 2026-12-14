"use client";

// ⭐ Stern → Unter-Reiter „Verknüpfen“ (nur Admins)
// Einmalig festlegen: Stern-Name je Spieler und Stern-Gerät je Flipper einer Location.
// Grundlage für automatische Turnier-Scores (Stern-Score → Spieler + Flipper + Durchgang).

import { useCallback, useEffect, useMemo, useState } from "react";
import type { LinkLocation, LinkMachine, LinkProfile, LinkSternMachine } from "@/lib/stern/links";

type LinksResponse =
  | { ok: true; profiles: LinkProfile[]; locations: LinkLocation[]; machines: LinkMachine[]; sternMachines: LinkSternMachine[]; knownNames: string[] }
  | { ok: false; error: string; tablesMissing?: boolean };

const LOC_KEY = "stern-links-location";
const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

/** Passendes Stern-Gerät nach Namen raten (z. B. „Fallout“ ↔ „Fallout“, „Godzilla Premium“ ↔ „Godzilla“) */
function guess(name: string, stern: LinkSternMachine[], taken: Set<number>): LinkSternMachine | null {
  const n = norm(name);
  if (!n) return null;
  const free = stern.filter((s) => !taken.has(s.stern_machine_id));
  return (
    free.find((s) => norm(s.title) === n) ||
    free.find((s) => n.includes(norm(s.title)) || norm(s.title).includes(n)) ||
    (n.length >= 5 ? free.find((s) => norm(s.title).startsWith(n.slice(0, 5))) : undefined) ||
    null
  );
}

function PlayerRow({ p, names, onSaved }: { p: LinkProfile; names: string; onSaved: () => void }) {
  const [value, setValue] = useState(p.stern_username || "");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  useEffect(() => setValue(p.stern_username || ""), [p.stern_username]);

  async function save() {
    if ((p.stern_username || "") === value.trim()) return;
    setState("saving");
    try {
      const j = (await (
        await fetch("/api/stern/links/player", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profileId: p.id, sternUsername: value }),
        })
      ).json()) as { ok: boolean };
      setState(j.ok ? "saved" : "error");
      if (j.ok) onSaved();
    } catch {
      setState("error");
    }
  }

  return (
    <li className="flex items-center gap-2 py-1.5">
      <span className="w-40 shrink-0 truncate text-sm font-medium" title={p.name}>
        {p.name}
      </span>
      <input
        value={value}
        list={names}
        placeholder="Stern-Name"
        onChange={(e) => {
          setValue(e.target.value);
          setState("idle");
        }}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        className="min-w-0 flex-1 rounded-lg border px-2 py-1 text-sm"
      />
      <span className="w-5 text-center text-sm">{state === "saving" ? "…" : state === "saved" ? "✅" : state === "error" ? "⚠️" : value ? "🔗" : ""}</span>
    </li>
  );
}

export default function SternLinks() {
  const [locationId, setLocationId] = useState<string>("");
  const [data, setData] = useState<LinksResponse | null>(null);
  const [search, setSearch] = useState("");
  const [showBots, setShowBots] = useState(false);
  const [busyMachine, setBusyMachine] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async (loc: string) => {
    try {
      setData((await (await fetch(`/api/stern/links${loc ? `?locationId=${encodeURIComponent(loc)}` : ""}`, { cache: "no-store" })).json()) as LinksResponse);
    } catch {
      setData({ ok: false, error: "Server nicht erreichbar" });
    }
  }, []);

  useEffect(() => {
    const saved = typeof window !== "undefined" ? window.localStorage.getItem(LOC_KEY) || "" : "";
    setLocationId(saved);
    void load(saved);
  }, [load]);

  // Erste Location vorwählen, wenn noch keine gespeichert ist
  useEffect(() => {
    if (data?.ok && !locationId && data.locations.length) {
      const first = data.locations[0].id;
      setLocationId(first);
      void load(first);
    }
  }, [data, locationId, load]);

  function pickLocation(id: string) {
    setLocationId(id);
    window.localStorage.setItem(LOC_KEY, id);
    void load(id);
  }

  async function setMachine(m: LinkMachine, sternId: number | null) {
    setBusyMachine(m.id);
    try {
      await fetch("/api/stern/links/machine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locationMachineId: m.id, sternMachineId: sternId }),
      });
      await load(locationId);
    } finally {
      setBusyMachine(null);
    }
  }

  async function autoAssign() {
    if (!data?.ok) return;
    const taken = new Set(data.machines.map((m) => m.stern_machine_id).filter((x): x is number => x !== null));
    let count = 0;
    for (const m of data.machines.filter((x) => x.stern_machine_id === null && x.is_pinball)) {
      const g = guess(m.name, data.sternMachines, taken);
      if (!g) continue;
      taken.add(g.stern_machine_id);
      await fetch("/api/stern/links/machine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locationMachineId: m.id, sternMachineId: g.stern_machine_id }),
      });
      count += 1;
    }
    setNotice(count ? `${count} Flipper automatisch zugeordnet – bitte kurz prüfen.` : "Keine weiteren passenden Namen gefunden.");
    await load(locationId);
  }

  const profiles = useMemo(() => {
    if (!data?.ok) return [];
    const q = norm(search);
    return data.profiles.filter((p) => (showBots || !p.is_bot) && (!q || norm(p.name).includes(q) || norm(p.stern_username || "").includes(q)));
  }, [data, search, showBots]);

  if (!data) return <div className="text-neutral-500">Lade …</div>;
  if (!data.ok) {
    return <div className={"rounded-xl p-3 text-sm " + (data.tablesMissing ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-800")}>{data.error}</div>;
  }

  const sternById = new Map(data.sternMachines.map((s) => [s.stern_machine_id, s]));
  const linkedPlayers = data.profiles.filter((p) => p.stern_username).length;
  const pinballs = data.machines.filter((m) => m.is_pinball);
  const linkedMachines = pinballs.filter((m) => m.stern_machine_id !== null).length;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Mit Stern verknüpfen</h2>
        <p className="text-sm text-neutral-500">
          Einmalig festlegen, wer bei Stern wie heißt und welcher Flipper welches Stern-Gerät ist. Daraus kann die App später Turnier-Scores
          automatisch dem richtigen Spieler und Durchgang zuordnen.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border bg-white p-4 shadow-sm">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h3 className="flex-1 font-semibold">
              👤 Spieler <span className="font-normal text-neutral-400">({linkedPlayers} verknüpft)</span>
            </h3>
            <label className="flex items-center gap-1 text-xs text-neutral-500">
              <input type="checkbox" checked={showBots} onChange={(e) => setShowBots(e.target.checked)} /> Bots zeigen
            </label>
          </div>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Spieler suchen …"
            className="mb-2 w-full rounded-lg border px-2 py-1.5 text-sm"
          />
          <p className="mb-2 text-xs text-neutral-500">
            Stern-Name = der Name, mit dem sich der Spieler am Flipper bei Insider Connected anmeldet (steht so in den Stern-Ranglisten). Beim Tippen
            kommen Namen als Vorschlag, die die App schon gesehen hat. Speichert beim Verlassen des Feldes.
          </p>
          <datalist id="stern-known-names">
            {data.knownNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <ul className="max-h-[60vh] divide-y overflow-y-auto pr-1">
            {profiles.map((p) => (
              <PlayerRow key={p.id} p={p} names="stern-known-names" onSaved={() => void load(locationId)} />
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border bg-white p-4 shadow-sm">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h3 className="flex-1 font-semibold">
              🎰 Flipper <span className="font-normal text-neutral-400">({linkedMachines}/{pinballs.length} verknüpft)</span>
            </h3>
            <select value={locationId} onChange={(e) => pickLocation(e.target.value)} className="rounded-lg border px-2 py-1 text-sm">
              {data.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  📍 {l.name}
                </option>
              ))}
            </select>
          </div>
          <p className="mb-2 text-xs text-neutral-500">
            Zur Auswahl stehen deine Stern-Heimgeräte (aus „Highscores“). Flipper ohne Stern-Anbindung einfach leer lassen – dort bleibt es bei Foto
            oder Handeingabe.
          </p>
          <button type="button" onClick={autoAssign} className="mb-2 rounded-full border px-3 py-1 text-sm hover:bg-neutral-100">
            ✨ Nach Namen automatisch zuordnen
          </button>
          {notice ? <div className="mb-2 rounded-lg bg-emerald-50 p-2 text-sm text-emerald-800">{notice}</div> : null}
          {!pinballs.length ? <p className="text-sm text-neutral-500">Diese Location hat keine Flipper.</p> : null}
          <ul className="divide-y">
            {pinballs.map((m) => {
              const s = m.stern_machine_id !== null ? sternById.get(m.stern_machine_id) : null;
              const used = new Set(pinballs.filter((x) => x.id !== m.id).map((x) => x.stern_machine_id));
              return (
                <li key={m.id} className={"flex items-center gap-2 py-1.5 " + (m.active ? "" : "opacity-50")}>
                  {s?.image ? <img src={s.image} alt="" className="h-7 w-7 shrink-0 rounded object-cover" /> : <span className="h-7 w-7 shrink-0 rounded bg-neutral-100" />}
                  <span className="w-36 shrink-0 truncate text-sm font-medium" title={m.name}>
                    {m.name}
                  </span>
                  <select
                    value={m.stern_machine_id ?? ""}
                    disabled={busyMachine === m.id}
                    onChange={(e) => setMachine(m, e.target.value ? Number(e.target.value) : null)}
                    className="min-w-0 flex-1 rounded-lg border px-2 py-1 text-sm"
                  >
                    <option value="">– kein Stern-Gerät –</option>
                    {data.sternMachines.map((x) => (
                      <option key={x.stern_machine_id} value={x.stern_machine_id} disabled={used.has(x.stern_machine_id)}>
                        {x.title}
                        {x.model ? ` (${x.model})` : ""}
                        {used.has(x.stern_machine_id) ? " – schon vergeben" : ""}
                      </option>
                    ))}
                  </select>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
