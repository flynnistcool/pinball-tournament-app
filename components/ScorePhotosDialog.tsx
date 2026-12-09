"use client";
// 📷 Score-Fotos anzeigen (Admin: alle des Turniers · Handy: nur eigene).
// Lädt nur beim Öffnen (kein Polling). Antippen → Foto groß.

import { useEffect, useMemo, useState } from "react";
import type { ScorePhotoItem } from "@/lib/scorePhotosServer";
import { SCORE_PHOTO_RETENTION_DAYS } from "@/lib/scorePhotos";
import { extractScoreCandidates } from "@/lib/ocrScores";

const fmt = new Intl.NumberFormat("de-DE");
const timeFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" });

export default function ScorePhotosDialog({
  url,
  title,
  onClose,
  allowPlayerFilter = false,
  initialPlayer,
  onPick,
}: {
  /** API, die { ok, photos } liefert */
  url: string;
  title: string;
  onClose: () => void;
  /** Admin: Auswahl nach Spieler */
  allowPlayerFilter?: boolean;
  /** Admin: Spieler vorauswählen (z. B. 🖼️ am Spieler im Match) */
  initialPlayer?: string;
  /** Handy: "↩️ Score übernehmen" → Ziffern ins Score-Feld (Dialog schließt danach) */
  onPick?: (digits: string) => void;
}) {
  const [photos, setPhotos] = useState<ScorePhotoItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [big, setBig] = useState<ScorePhotoItem | null>(null);
  const [player, setPlayer] = useState<string>(initialPlayer ?? "");

  useEffect(() => {
    let alive = true;
    fetch(url + (url.includes("?") ? "&" : "?") + `ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!alive) return;
        if (!ok || !j?.ok) setErr(String(j?.error ?? "Fotos konnten nicht geladen werden"));
        else setPhotos(Array.isArray(j.photos) ? j.photos : []);
      })
      .catch(() => alive && setErr("Fotos konnten nicht geladen werden"));
    return () => {
      alive = false;
    };
  }, [url]);

  const playerOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of photos ?? []) {
      for (const x of p.players) m.set(x.id, x.name);
      if (p.uploaded_by) m.set(p.uploaded_by.id, p.uploaded_by.name);
    }
    return Array.from(m.entries()).sort((a, b) => a[1].localeCompare(b[1], "de"));
  }, [photos]);

  const shown = (photos ?? []).filter(
    (p) => !player || p.uploaded_by?.id === player || p.players.some((x) => x.id === player)
  );

  /** Scores zu einem Foto: gespeicherte + vom Foto erkannte (ohne doppelte) */
  const scoresOf = (p: ScorePhotoItem): number[] => {
    const out: number[] = [];
    for (const x of p.players) if (x.score != null && !out.includes(x.score)) out.push(x.score);
    for (const n of extractScoreCandidates(p.ocr_text ?? "")) if (!out.includes(n)) out.push(n);
    return out;
  };

  const label = (p: ScorePhotoItem) =>
    [p.round != null ? `Runde ${p.round}` : null, p.machine].filter(Boolean).join(" · ") || "Match";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" onClick={onClose}>
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <div className="flex-1 text-lg font-black">{title}</div>
          {allowPlayerFilter && playerOptions.length ? (
            <select
              value={player}
              onChange={(e) => setPlayer(e.target.value)}
              className="rounded-lg border px-2 py-1 text-sm"
            >
              <option value="">Alle Spieler</option>
              {playerOptions.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          ) : null}
          <button type="button" onClick={onClose} className="rounded-lg px-2 py-1 text-xl text-neutral-500">
            ✕
          </button>
        </div>

        <div className="overflow-y-auto p-4">
          {err ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</div> : null}
          {!photos && !err ? <div className="text-sm text-neutral-500">Fotos werden geladen …</div> : null}
          {photos && shown.length === 0 ? (
            <div className="text-sm text-neutral-500">Noch keine Score-Fotos.</div>
          ) : null}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {shown.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setBig(p)}
                className="overflow-hidden rounded-xl border bg-neutral-50 text-left"
              >
                {p.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.url} alt="Score-Foto" className="aspect-[4/3] w-full bg-black object-contain" loading="lazy" />
                ) : (
                  <div className="flex aspect-[4/3] items-center justify-center text-xs text-neutral-400">Foto fehlt</div>
                )}
                <div className="space-y-0.5 p-2 text-xs">
                  <div className="font-semibold text-neutral-800">{label(p)}</div>
                  {p.players.map((x) => (
                    <div key={x.id} className="flex justify-between gap-2">
                      <span className="truncate">{x.name}</span>
                      <span className="tabular-nums font-semibold">{x.score != null ? fmt.format(x.score) : "–"}</span>
                    </div>
                  ))}
                  {p.unused ? (
                    <div className="text-amber-700">
                      ohne gespeicherten Score
                      {scoresOf(p).length ? ` · erkannt: ${fmt.format(scoresOf(p)[0])}` : ""}
                    </div>
                  ) : null}
                  <div className="text-neutral-400">
                    {timeFmt.format(new Date(p.created_at))} Uhr{p.uploaded_by ? ` · 📷 ${p.uploaded_by.name}` : ""}
                  </div>
                </div>
              </button>
            ))}
          </div>

          <div className="mt-4 text-[11px] text-neutral-400">
            Fotos werden {SCORE_PHOTO_RETENTION_DAYS} Tage nach Turnierende automatisch gelöscht.
          </div>
        </div>
      </div>

      {big ? (
        <div
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-black/90 p-3"
          onClick={(e) => {
            e.stopPropagation();
            setBig(null);
          }}
        >
          {big.url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={big.url} alt="Score-Foto groß" className="max-h-[80vh] max-w-full object-contain" />
          ) : null}
          <div className="mt-3 text-center text-sm text-white">
            <div className="font-semibold">{label(big)}</div>
            {big.players.map((x) => (
              <div key={x.id}>
                {x.name}: <b className="tabular-nums">{x.score != null ? fmt.format(x.score) : "–"}</b>
              </div>
            ))}
            {onPick && scoresOf(big).length ? (
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {scoresOf(big).map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPick(String(n));
                      setBig(null);
                      onClose();
                    }}
                    className="rounded-full bg-white px-4 py-2 text-sm font-black tabular-nums text-neutral-900"
                  >
                    ↩️ {fmt.format(n)} übernehmen
                  </button>
                ))}
              </div>
            ) : null}
            <div className="mt-2 text-xs text-white/60">Antippen zum Schließen</div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
