// 🔢 Tippfehler-Prüfung für Scores (Vorrunde Admin/Handy + Finale) – reine Funktionen.
// Vergleich mit dem üblichen Score (Median) des Flippers: mehr als FACTOR× drüber oder unter 1/FACTOR
// → wahrscheinlich eine Ziffer zu viel/zu wenig (das wäre Faktor 10) → nachfragen.
// Unter MIN_SAMPLES bekannten Scores wird nicht geprüft (sonst falscher Alarm bei neuen Flippern).

export const SCORE_CHECK_FACTOR = 5;
export const SCORE_CHECK_MIN_SAMPLES = 5;

/** Median einer Liste (null, wenn zu wenige Werte). */
export function typicalScore(values: readonly number[]): number | null {
  const v = values.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (v.length < SCORE_CHECK_MIN_SAMPLES) return null;
  return v[Math.floor(v.length / 2)];
}

/** Warnzeile, wenn der Score ungewöhnlich ist – sonst null. */
export function scoreCheckLine(
  name: string,
  score: number,
  typical: number | null | undefined,
  machineName?: string | null
): string | null {
  if (!typical || !(score > 0)) return null;
  if (score <= typical * SCORE_CHECK_FACTOR && score >= typical / SCORE_CHECK_FACTOR) return null;
  const f = (n: number) => n.toLocaleString("de-DE");
  const where = machineName ? `auf ${machineName} ` : "";
  return `${name}: ${f(score)} (${String(Math.round(score)).length} Stellen) – ${where}üblich ≈ ${f(typical)} (${String(Math.round(typical)).length} Stellen)`;
}

/** Text für die Rückfrage (window.confirm). */
export function scoreCheckQuestion(lines: readonly string[]): string {
  return (
    "🔢 Bitte Score prüfen – vielleicht eine Ziffer zu viel oder zu wenig?\n\n" +
    lines.map((l) => "• " + l).join("\n") +
    "\n\nOK = trotzdem speichern · Abbrechen = nochmal ändern"
  );
}
