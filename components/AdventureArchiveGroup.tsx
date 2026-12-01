"use client";
// 🗺️ Turnier-Archiv: alle Turniere EINES Abenteuers (je Spielweise eins) als eine Zeile – aufklappbar (Nutzer 2026-12-01).

import { formatLabel } from "@/lib/formatLabel";

type T = { id: string; code: string; name: string | null; format?: string | null; status?: string | null; created_at?: string | null };

/** "🗺️ Das Kugeltal · Florian & Flo · ⏱️ Time-Attack" → "🗺️ Das Kugeltal · Florian & Flo" */
export function adventureGroupName(name: string | null | undefined): string {
  const n = String(name ?? "").trim();
  const parts = n.split(" · ");
  return parts.length >= 3 ? parts.slice(0, -1).join(" · ") : n || "🗺️ Abenteuer";
}

export default function AdventureArchiveGroup({
  members,
  open,
  onToggle,
  onOpen,
}: {
  members: T[];
  open: boolean;
  onToggle: () => void;
  onOpen: (code: string) => void;
}) {
  const newest = members[0];
  const running = members.filter((m) => m.status !== "finished");
  const target = running[0] ?? newest;
  const date = newest?.created_at ? new Date(newest.created_at).toLocaleDateString("de-DE") : "";
  return (
    <div className="border-b px-1.5 py-2">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-2.5 py-2.5">
        <button
          type="button"
          onClick={() => target && onOpen(target.code)}
          className="min-w-0 flex-1 text-left"
          title="Abenteuer öffnen (das laufende Turnier)"
        >
          <div className="truncate font-semibold text-indigo-950">{adventureGroupName(newest?.name)}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-neutral-600">
            {members.map((m) => (
              <span key={m.id} className="rounded-full bg-white px-2 py-0.5 ring-1 ring-indigo-100">
                {formatLabel(m.format ?? null)}
              </span>
            ))}
            <span className={running.length ? "font-semibold text-sky-700" : "text-neutral-500"}>{running.length ? "● läuft" : "✓ beendet"}</span>
            {date ? <span className="text-neutral-400">{date}</span> : null}
          </div>
        </button>
        <button
          type="button"
          onClick={onToggle}
          className="shrink-0 rounded-lg border bg-white px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
          title={open ? "Einzelne Turniere ausblenden" : "Einzelne Turniere dieses Abenteuers zeigen"}
        >
          {open ? "▾ zuklappen" : `▸ ${members.length} ${members.length === 1 ? "Turnier" : "Turniere"}`}
        </button>
      </div>
    </div>
  );
}
