"use client";

// ⭐ Stern-Leiste oben auf der Turnier-Seite (nur Admins): Stern an/aus, Stand (läuft / Pause), fortsetzen.
// Erscheint nur bei Turnieren mit Stern-Flippern. Gleiche Schalter wie im Stern-Reiter → 🏁 Turniere.

import { useCallback, useEffect, useState } from "react";
import type { TournamentSternStatus } from "@/lib/stern/tournamentBoards";

const POLL_MS = 60 * 1000;
const time = (iso: string) => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

export default function SternTournamentBar({ code }: { code: string }) {
  const [st, setSt] = useState<TournamentSternStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const j = (await (await fetch(`/api/stern/tournaments/status?code=${encodeURIComponent(code)}`, { cache: "no-store" })).json()) as {
        ok?: boolean;
        status?: TournamentSternStatus | null;
      };
      setSt(j?.ok ? j.status ?? null : null);
    } catch {
      /* Zusatz – still */
    }
  }, [code]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  async function enable(on: boolean) {
    if (!st) return;
    setBusy(true);
    setMsg(null);
    try {
      const j = (await (
        await fetch("/api/stern/tournaments/enable", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tournamentId: st.tournamentId, on }),
        })
      ).json()) as { ok?: boolean; error?: string };
      if (!j?.ok) setMsg(j?.error || "Hat nicht geklappt");
      await load();
    } catch {
      setMsg("Server nicht erreichbar");
    } finally {
      setBusy(false);
    }
  }

  if (!st || st.finished || !st.linked) return null;
  const nums = (st.board?.rounds || []).map((r) => r.number).filter((n) => n > 0);
  const isFinal = String(st.board?.rounds?.[0]?.id || "").startsWith("final:"); // 🏆 Liste eines Finale-Spiels
  const state = !st.sternOn
    ? { text: "aus", cls: "bg-neutral-200 text-neutral-600" }
    : st.pause
      ? { text: "⏸ Pause", cls: "bg-sky-100 text-sky-800" }
      : st.board && !st.board.closed
        ? { text: "läuft", cls: "bg-emerald-100 text-emerald-800" }
        : { text: "bereit", cls: "bg-amber-100 text-amber-900" };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-white px-3 py-2 text-sm shadow-sm">
      <label className="flex cursor-pointer items-center gap-1.5 font-semibold" title="Stern für dieses Turnier an/aus">
        <input type="checkbox" checked={st.sternOn} disabled={busy} onChange={(e) => void enable(e.target.checked)} />⭐ Stern
      </label>
      <span className={"rounded-full px-2 py-0.5 text-xs font-semibold " + state.cls}>{state.text}</span>
      <span className="min-w-0 flex-1 truncate text-xs text-neutral-500">
        {st.sternOn && !st.pause && st.board && !st.board.closed
          ? `${st.board.segment ? `Liste ${st.board.segment}` : st.board.name}${nums.length ? ` · Runde ${nums[0]}${nums.length > 1 ? `–${nums[nums.length - 1]}` : ""}` : ""}${
              st.board.fetched_at ? ` · geholt ${time(st.board.fetched_at)}` : ""
            }`
          : st.sternOn && st.pause
            ? st.pause === "idle"
              ? "12 Stunden ohne Aktivität"
              : "anderes Turnier ist das Stern-Turnier"
            : st.sternOn
              ? isFinal
                ? "Finale: Liste entsteht, sobald für ein Spiel ein Flipper gewählt ist"
                : "Liste entsteht mit der ersten Runde"
              : "keine Stern-Scores für dieses Turnier"}
        {` · ${st.linked}/${st.total} Flipper mit Stern`}
      </span>
      {st.sternOn && st.pause ? (
        <button type="button" disabled={busy} onClick={() => void enable(true)} className="rounded-full bg-sky-700 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50">
          ▶ fortsetzen
        </button>
      ) : null}
      {msg ? <span className="w-full text-xs text-red-700">{msg}</span> : null}
    </div>
  );
}
