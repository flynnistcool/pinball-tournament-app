"use client";

// 🏅 Alle Achievements eines Spiels (Fenster über „Meine Statistiken“). Daten aus Supabase.

import { useEffect, useMemo, useState } from "react";
import type { StoredDetail } from "@/lib/stern/stats";
import type { TrophyLevel } from "@/lib/stern/trophy";
import { fmtDate, fmtNum, fmtPercent, RarityTag, Segmented } from "./format";
import type { StatsGame } from "./SternStats";

type Level = TrophyLevel & { group: string };
const SORTS: Record<string, { label: string; fn: (a: Level, b: Level) => number }> = {
  rarity: { label: "Seltenheit", fn: (a, b) => a.rarity - b.rarity },
  common: { label: "Am häufigsten (leicht zuerst)", fn: (a, b) => b.rarity - a.rarity },
  points: { label: "Punkte", fn: (a, b) => (b.points ?? 0) - (a.points ?? 0) },
  date: { label: "Datum", fn: (a, b) => Date.parse(b.date || "1970") - Date.parse(a.date || "1970") },
  name: { label: "Name", fn: (a, b) => a.name.localeCompare(b.name, "de") },
};

export default function SternTrophyDetail({ game, onClose }: { game: StatsGame; onClose: () => void }) {
  const [detail, setDetail] = useState<StoredDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "open" | "earned">("all");
  const [sortKey, setSortKey] = useState("rarity");

  useEffect(() => {
    let active = true;
    fetch(`/api/stern/stats/trophy?title=${encodeURIComponent(game.id)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok: boolean; detail?: StoredDetail; error?: string }) => {
        if (!active) return;
        if (j.ok && j.detail) setDetail(j.detail);
        else setError(j.error || "Konnte Achievements nicht laden");
      })
      .catch(() => active && setError("Server nicht erreichbar"));
    return () => {
      active = false;
    };
  }, [game.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  const all = useMemo(() => (detail?.groups || []).flatMap((g) => g.levels.map((l) => ({ ...l, group: g.name }))), [detail]);
  const levels = useMemo(
    () => all.filter((l) => filter === "all" || (filter === "earned" ? l.earned : !l.earned)).sort(SORTS[sortKey].fn),
    [all, filter, sortKey]
  );
  const earned = all.filter((l) => l.earned).length;
  const t = game.trophy;
  const percent = t?.total ? Math.round(((t.earned || 0) / t.total) * 100) : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-2 md:p-6" onClick={onClose} role="presentation">
      <div className="flex max-h-[95vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <header
          className="flex items-center gap-3 px-4 py-3 text-white"
          style={{ background: `linear-gradient(135deg, ${game.gradientStart || "#333"}, ${game.gradientStop || "#111"})` }}
        >
          {game.wideLogo ? <img src={game.wideLogo} alt={game.name} className="h-10 max-w-[40%] object-contain" /> : <h2 className="text-lg font-semibold">{game.name}</h2>}
          <div className="flex-1 text-sm">
            <strong>
              {fmtNum(t?.earned)} / {fmtNum(t?.total)}
            </strong>{" "}
            Achievements · {fmtNum(t?.xp)} XP
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/20">
              <div className="h-full rounded-full bg-emerald-400" style={{ width: `${percent}%` }} />
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Schließen" className="rounded-lg px-2 text-2xl leading-none hover:bg-white/10">
            ✕
          </button>
        </header>
        <div className="flex flex-wrap items-center gap-3 border-b px-4 py-2">
          <Segmented
            value={filter}
            onChange={setFilter}
            options={[
              ["all", `Alle (${all.length})`],
              ["open", `Offen (${all.length - earned})`],
              ["earned", `Erreicht (${earned})`],
            ]}
          />
          <label className="text-sm text-neutral-600">
            Sortieren{" "}
            <select value={sortKey} onChange={(e) => setSortKey(e.target.value)} className="rounded-lg border px-2 py-1">
              {Object.entries(SORTS).map(([key, s]) => (
                <option key={key} value={key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="overflow-y-auto px-4 py-3">
          {error ? <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{error}</p> : null}
          {!detail && !error ? <p className="text-sm text-neutral-500">Lade Achievements …</p> : null}
          <ul className="space-y-2">
            {levels.map((l) => (
              <li key={`${l.group}-${l.name}`} className={"flex gap-3 rounded-xl p-2 " + (l.earned ? "bg-emerald-50/60" : "opacity-70")}>
                {l.icon ? (
                  <img src={l.icon} alt="" loading="lazy" className={"h-11 w-11 shrink-0 rounded " + (l.earned ? "" : "grayscale")} />
                ) : (
                  <span className="h-11 w-11 shrink-0 rounded bg-neutral-100" />
                )}
                <div className="min-w-0 text-sm">
                  <div className="font-medium">
                    {l.name}
                    {l.verified ? <span className="ml-2 text-xs text-emerald-700">✔ verifiziert</span> : null}
                  </div>
                  {l.description ? <div className="text-xs text-neutral-600">{l.description}</div> : null}
                  <div className="mt-0.5 text-xs text-neutral-500">
                    <RarityTag percent={l.rarity} /> {fmtPercent(l.rarity)} aller Spieler
                    {l.points !== null ? ` · ${l.points} Punkte` : ""}
                    {l.earned ? ` · erreicht am ${fmtDate(l.date)}` : " · noch offen"}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
