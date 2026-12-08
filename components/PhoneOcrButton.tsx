"use client";
// 📷 Handy: Score per Foto (OCR) ins Score-Feld übernehmen.
// Foto wird verkleinert an /api/ocr geschickt (nicht gespeichert). Eine Zahl → sofort übernehmen,
// mehrere → Auswahl "Welcher ist deiner?". Gespeichert wird erst mit dem normalen 💾-Knopf.

import { useRef, useState } from "react";
import { extractScoreCandidates } from "@/lib/ocrScores";

const fmt = new Intl.NumberFormat("de-DE");

/** Bild verkleinern (kleinere Übertragung, schnellere Erkennung) */
async function fileToDownscaledBase64(file: File, maxW = 1400, quality = 0.85): Promise<string> {
  const dataUrl: string = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ""));
    r.onerror = () => reject(new Error("Foto konnte nicht gelesen werden"));
    r.readAsDataURL(file);
  });
  const img = document.createElement("img");
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Foto konnte nicht geladen werden"));
    img.src = dataUrl;
  });
  let out = dataUrl;
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (w && h) {
    const scale = Math.min(1, maxW / w);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      out = canvas.toDataURL("image/jpeg", quality);
    }
  }
  const idx = out.indexOf("base64,");
  return idx >= 0 ? out.slice(idx + "base64,".length) : out;
}

export default function PhoneOcrButton({
  onScore,
  disabled,
}: {
  /** erkannte Ziffern (ohne Trenner) ins Score-Feld */
  onScore: (digits: string) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState<number[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setErr(null);
    setChoices(null);
    try {
      const imageBase64 = await fileToDownscaledBase64(file);
      const res = await fetch(`/api/ocr?t=${Date.now()}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ imageBase64 }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr("Erkennung fehlgeschlagen – bitte nochmal versuchen oder eintippen.");
        return;
      }
      const found = extractScoreCandidates(String(j?.text ?? ""));
      if (found.length === 0) setErr("Kein Score erkannt – bitte näher ran und ohne Spiegelung fotografieren.");
      else if (found.length === 1) onScore(String(found[0]));
      else setChoices(found);
    } catch {
      setErr("Keine Verbindung – bitte nochmal versuchen.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = ""; // gleiches Foto erneut wählbar
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled || busy}
        onClick={() => inputRef.current?.click()}
        title="Score fotografieren"
        aria-label="Score fotografieren"
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-neutral-200 bg-white text-xl shadow-sm disabled:opacity-40"
      >
        {busy ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-neutral-300 border-t-indigo-600" /> : "📷"}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => void onFile(e.target.files?.[0])}
      />
      {choices || err ? (
        <div className="basis-full">
          {err ? <div className="mt-1 text-xs text-red-600">{err}</div> : null}
          {choices ? (
            <div className="mt-2 rounded-xl bg-white p-2 shadow-sm">
              <div className="mb-1.5 text-xs font-semibold text-neutral-600">📷 Welcher ist deiner?</div>
              <div className="flex flex-wrap gap-1.5">
                {choices.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      onScore(String(n));
                      setChoices(null);
                    }}
                    className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-sm font-bold tabular-nums text-indigo-900"
                  >
                    {fmt.format(n)}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setChoices(null)}
                  className="rounded-full px-2 py-1.5 text-xs text-neutral-500"
                >
                  keiner
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
