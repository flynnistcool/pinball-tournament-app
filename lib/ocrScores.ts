// 📷 OCR → Score-Kandidaten (reine Logik, für die Handy-Eingabe)
//
// Nimmt den Rohtext von /api/ocr (Google Vision) und sucht plausible Flipper-Scores:
// - Zahlen mit Tausender-Trennern ("164,000,000", "164.000.000", "164 000 000", "164'000'000")
// - oder zusammenhängende Ziffern ab 4 Stellen ("52310000")
// Kurze Zahlen (Ball 3, Credits 0, Spieler 1 …) werden ignoriert.
// Reihenfolge = Auftreten im Bild, doppelte Werte nur einmal.
//
// Verschnörkelte Display-Schriften: Google liest "1" oft als I/l und "0" als O.
// Solche Buchstaben werden nur DIREKT neben Ziffern (bzw. hinter "Ziffer + Trenner")
// in Ziffern umgewandelt – normale Wörter ("SPIELER", "FREISPIEL") bleiben unberührt.

const MIN_DIGITS = 4;
const MAX_CANDIDATES = 6;

const LOOKALIKE: Record<string, string> = {
  O: "0", o: "0", D: "0", Q: "0",
  I: "1", l: "1", i: "1", "|": "1", "!": "1",
  S: "5", s: "5",
  B: "8",
  Z: "2", z: "2",
};
// nur Sonderzeichen escapen (ein "\" vor Buchstaben wie D/S/s wäre eine Regex-Klasse!)
const LOOKALIKE_CHARS = Object.keys(LOOKALIKE).map((c) => (/[a-z0-9]/i.test(c) ? c : "\\" + c)).join("");

/** Buchstaben, die wie Ziffern aussehen, neben Ziffern in Ziffern umwandeln. */
export function fixDigitLookalikes(text: string): string {
  // links: Ziffer direkt davor ODER "Ziffer + Trenner" davor; rechts: Ziffer direkt dahinter
  const re = new RegExp(`(?<=\\d|\\d[.,'])[${LOOKALIKE_CHARS}]|[${LOOKALIKE_CHARS}](?=\\d)`, "g");
  let t = text;
  // mehrfach, damit auch Ketten wie "11O" oder "IIO" ganz umgewandelt werden
  for (let pass = 0; pass < 6; pass++) {
    const next = t.replace(re, (c) => LOOKALIKE[c] ?? c);
    if (next === t) break;
    t = next;
  }
  return t;
}

export function extractScoreCandidates(text: string): number[] {
  const t = fixDigitLookalikes((text || "").replace(/ /g, " "));
  // Trenner nur innerhalb einer Zeile (kein Zeilenumbruch), Gruppen à 3 Ziffern
  const re = /\d{1,3}(?:[.,' ]\d{3})+(?!\d)|\d{4,}/g;
  const out: number[] = [];
  const seen = new Set<number>();
  for (const m of t.matchAll(re)) {
    // Zahl bricht mitten in einer Gruppe ab ("307,713,1X0") → unvollständig, nicht anbieten
    const after = t.slice((m.index ?? 0) + m[0].length);
    if (/^[.,']\S/.test(after)) continue;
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
