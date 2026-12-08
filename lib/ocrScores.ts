// 📷 OCR → Score-Kandidaten (reine Logik, für die Handy-Eingabe)
//
// Nimmt den Rohtext von /api/ocr (Google Vision) und sucht plausible Flipper-Scores:
// - Zahlen mit Tausender-Trennern ("164,000,000", "164.000.000", "164 000 000", "164'000'000")
// - oder zusammenhängende Ziffern ab 4 Stellen ("52310000")
// Kurze Zahlen (Ball 3, Credits 0, Spieler 1 …) werden ignoriert.
// Reihenfolge = Auftreten im Bild, doppelte Werte nur einmal.

const MIN_DIGITS = 4;
const MAX_CANDIDATES = 6;

export function extractScoreCandidates(text: string): number[] {
  const t = (text || "").replace(/ /g, " ");
  // Trenner nur innerhalb einer Zeile (kein Zeilenumbruch), Gruppen à 3 Ziffern
  const re = /\d{1,3}(?:[.,' ]\d{3})+(?!\d)|\d{4,}/g;
  const out: number[] = [];
  const seen = new Set<number>();
  for (const m of t.matchAll(re)) {
    const digits = m[0].replace(/\D/g, "");
    if (digits.length < MIN_DIGITS || digits.length > 15) continue;
    const n = Number(digits);
    if (!Number.isSafeInteger(n) || n <= 0 || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
    if (out.length >= MAX_CANDIDATES) break;
  }
  return out;
}
