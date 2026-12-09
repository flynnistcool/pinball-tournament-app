"use client";
// 📷 Score-Fotos anzeigen (Admin: alle des Turniers · Handy: nur eigene).
// Lädt nur beim Öffnen (kein Polling). Antippen → Foto groß.

import { useEffect, useMemo, useRef, useState } from "react";
import type { ScorePhotoItem } from "@/lib/scorePhotosServer";
import { SCORE_PHOTO_RETENTION_DAYS } from "@/lib/scorePhotos";
import { extractScoreCandidates } from "@/lib/ocrScores";
import { fileToDownscaledBase64 } from "@/lib/imageDownscale";

const fmt = new Intl.NumberFormat("de-DE");
const timeFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" });

export default function ScorePhotosDialog({
  url,
  title,
  onClose,
  allowPlayerFilter = false,
  initialPlayer,
  onPick,
  upload,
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
  /** Handy: "➕ Foto aus Mediathek" – lädt wie 📷 hoch (/api/public/me/photo) und zeigt das Foto danach groß */
  upload?: { code: string; token: string; matchId: string; onPhoto: (photoId: string) => void };
}) {
  const [photos, setPhotos] = useState<ScorePhotoItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [big, setBig] = useState<ScorePhotoItem | null>(null);
  const [player, setPlayer] = useState<string>(initialPlayer ?? "");
  // ➕ Hochladen aus der Mediathek
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const openAfterLoad = useRef<string | null>(null); // dieses Foto nach dem Neuladen groß zeigen
  // 🔍 "Score auslesen" (Texterkennung für ein gespeichertes Foto nochmal) – je Foto-Id
  const [reading, setReading] = useState<Record<string, boolean>>({});
  const [readMsg, setReadMsg] = useState<Record<string, string>>({});

  async function readScore(p: ScorePhotoItem) {
    if (!upload || reading[p.id]) return;
    setReading((r) => ({ ...r, [p.id]: true }));
    setReadMsg((m) => ({ ...m, [p.id]: "" }));
    try {
      const res = await fetch(`/api/public/me/photo/ocr?ts=${Date.now()}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ code: upload.code, t: upload.token, photo_id: p.id }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.ok) {
        setReadMsg((m) => ({ ...m, [p.id]: String(j?.error ?? "Auslesen fehlgeschlagen – bitte Score eintippen") }));
        return;
      }
      const text = String(j.text ?? "");
      const upd = (x: ScorePhotoItem) => (x.id === p.id ? { ...x, ocr_text: text } : x);
      setPhotos((list) => (list ? list.map(upd) : list));
      setBig((b) => (b ? upd(b) : b));
      if (extractScoreCandidates(text).length === 0) {
        setReadMsg((m) => ({ ...m, [p.id]: "Kein Score erkannt – bitte eintippen" }));
      }
    } catch {
      setReadMsg((m) => ({ ...m, [p.id]: "Keine Verbindung – bitte nochmal versuchen" }));
    } finally {
      setReading((r) => ({ ...r, [p.id]: false }));
    }
  }

  async function onUploadFile(file: File | undefined) {
    if (!file || !upload) return;
    setUploading(true);
    setUploadMsg(null);
    try {
      const imageBase64 = await fileToDownscaledBase64(file);
      const res = await fetch(`/api/public/me/photo?ts=${Date.now()}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ code: upload.code, t: upload.token, match_id: upload.matchId, imageBase64 }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.ok) {
        setUploadMsg(String(j?.error ?? "Foto konnte nicht gespeichert werden – bitte nochmal versuchen."));
        return;
      }
      upload.onPhoto(String(j.photo_id));
      if (!j.ocr_ok || extractScoreCandidates(String(j.text ?? "")).length === 0) {
        setUploadMsg("Foto gespeichert ✓ – kein Score erkannt, bitte eintippen.");
      }
      openAfterLoad.current = String(j.photo_id);
      setReloadKey((k) => k + 1);
    } catch {
      setUploadMsg("Keine Verbindung – bitte nochmal versuchen.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = ""; // gleiches Foto erneut wählbar
    }
  }

  useEffect(() => {
    let alive = true;
    fetch(url + (url.includes("?") ? "&" : "?") + `ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!alive) return;
        if (!ok || !j?.ok) setErr(String(j?.error ?? "Fotos konnten nicht geladen werden"));
        else {
          const list: ScorePhotoItem[] = Array.isArray(j.photos) ? j.photos : [];
          setPhotos(list);
          // ➕ frisch hochgeladenes Foto gleich groß zeigen (mit "↩️ übernehmen")
          if (openAfterLoad.current) {
            const hit = list.find((p) => p.id === openAfterLoad.current);
            openAfterLoad.current = null;
            if (hit) setBig(hit);
          }
        }
      })
      .catch(() => alive && setErr("Fotos konnten nicht geladen werden"));
    return () => {
      alive = false;
    };
  }, [url, reloadKey]);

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

  /** Handy: "↩️ übernehmen" (bis 3 Zahlen) – oder "🔍 Score auslesen", wenn noch keine Zahl bekannt ist */
  const pickRow = (p: ScorePhotoItem, dark: boolean) => {
    if (!onPick) return null;
    const nums = scoresOf(p).slice(0, 3);
    const msg = readMsg[p.id];
    return (
      <div className={dark ? "mt-3 flex flex-wrap justify-center gap-2" : "flex flex-wrap gap-1.5 px-2 pb-2"}>
        {nums.map((n) => (
          <button
            key={n}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPick(String(n));
              setBig(null);
              onClose();
            }}
            className={
              dark
                ? "rounded-full bg-white px-4 py-2 text-sm font-black tabular-nums text-neutral-900"
                : "rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-bold tabular-nums text-indigo-900"
            }
          >
            ↩️ {fmt.format(n)} übernehmen
          </button>
        ))}
        {nums.length === 0 && upload ? (
          <button
            type="button"
            disabled={!!reading[p.id]}
            onClick={(e) => {
              e.stopPropagation();
              void readScore(p);
            }}
            className={
              (dark
                ? "rounded-full bg-white px-4 py-2 text-sm font-black text-neutral-900"
                : "rounded-full border border-neutral-300 bg-white px-2.5 py-1 text-xs font-bold text-neutral-800") +
              " inline-flex items-center gap-1.5 disabled:opacity-60"
            }
          >
            {reading[p.id] ? (
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-neutral-300 border-t-indigo-600" />
            ) : (
              "🔍"
            )}
            {reading[p.id] ? "wird ausgelesen …" : "Score auslesen"}
          </button>
        ) : null}
        {msg ? (
          <div className={(dark ? "text-amber-300" : "text-amber-700") + " basis-full text-xs"}>{msg}</div>
        ) : null}
      </div>
    );
  };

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
          {upload ? (
            <div className="mb-3">
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-sm font-bold text-indigo-900 disabled:opacity-50"
              >
                {uploading ? (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
                ) : (
                  "➕"
                )}
                {uploading ? "Foto wird hochgeladen …" : "Foto aus Mediathek"}
              </button>
              {/* ohne capture → iPhone bietet Fotomediathek an */}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void onUploadFile(e.target.files?.[0])}
              />
              {uploadMsg ? <div className="mt-1 text-xs text-amber-700">{uploadMsg}</div> : null}
            </div>
          ) : null}
          {err ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</div> : null}
          {!photos && !err ? <div className="text-sm text-neutral-500">Fotos werden geladen …</div> : null}
          {photos && shown.length === 0 ? (
            <div className="text-sm text-neutral-500">Noch keine Score-Fotos.</div>
          ) : null}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {shown.map((p) => (
              <div key={p.id} className="overflow-hidden rounded-xl border bg-neutral-50 text-left">
              <button type="button" onClick={() => setBig(p)} className="block w-full text-left">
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
              {pickRow(p, false)}
              </div>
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
            {pickRow(big, true)}
            <div className="mt-2 text-xs text-white/60">Antippen zum Schließen</div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
