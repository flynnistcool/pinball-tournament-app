// 🏆 Super-Finale (Top 4) in Tabellen markieren – reine Logik (Admin, Handy, TV).
//
// Kein Schalter "mit Finale": die Markierung zeigt nur, wer JETZT im Super-Finale wäre.
// Reihenfolge = die der jeweiligen Tabelle (keine eigene Berechnung). Steht der letzte
// Finalplatz im Gleichstand (gleicher Platz wie der nächste Spieler), wird er als "tie" (⚖️)
// markiert – beim Finale-Start entscheiden dann Siege und Direktvergleich.
//
// Darstellung (global, app_settings → FINAL_MARK_STYLE_KEY):
//   "line" = Linie "🏆 Super-Finale" über Platz 1, schlichte Linie unter dem letzten Finalplatz, 🏆 am Namen
//   "bg"   = Finalisten-Zeilen farbig hinterlegt (Gleichstand gestrichelt)
//   "off"  = keine Markierung

export const FINAL_SIZE = 4;
export const FINAL_MARK_STYLE_KEY = "final_mark_style";

export type FinalMarkStyle = "line" | "bg" | "off";
export const FINAL_MARK_STYLES: readonly FinalMarkStyle[] = ["line", "bg", "off"];
export const DEFAULT_FINAL_MARK_STYLE: FinalMarkStyle = "line";

export function normalizeFinalMarkStyle(v: unknown): FinalMarkStyle {
  return v === "line" || v === "bg" || v === "off" ? v : DEFAULT_FINAL_MARK_STYLE;
}

export type FinalMarkRow = {
  /** Platz in der Tabelle (Gleichstand = gleicher Platz); 0/null = ohne Platz (Platzhalter) */
  place: number | null | undefined;
  /** Wert, nach dem die Tabelle sortiert ist (Punkte bzw. vorläufige Punkte) */
  value: number;
  placeholder?: boolean;
  isBot?: boolean;
};

export type FinalMark = "in" | "tie" | null;

export type FinalMarkResult = {
  show: boolean;
  /** je Zeile (gleiche Reihenfolge wie rows) */
  marks: FinalMark[];
  /** Index der Zeile, nach der die untere Linie kommt (-1 = keine) */
  cutAfter: number;
};

const NONE = (n: number): FinalMarkResult => ({ show: false, marks: new Array(n).fill(null), cutAfter: -1 });

/**
 * Wer wäre jetzt im Super-Finale? Keine Markierung bei Turnierende, KI-Bots,
 * höchstens 4 echten Spielern oder solange niemand Punkte hat.
 */
export function computeFinalMarks(rows: readonly FinalMarkRow[], opts: { finished?: boolean; size?: number } = {}): FinalMarkResult {
  const size = opts.size ?? FINAL_SIZE;
  if (opts.finished) return NONE(rows.length);
  if (rows.some((r) => r.isBot)) return NONE(rows.length);

  const humanIdx: number[] = [];
  rows.forEach((r, i) => {
    if (!r.placeholder && Number(r.place) > 0) humanIdx.push(i);
  });
  if (humanIdx.length <= size) return NONE(rows.length);
  if (!humanIdx.some((i) => Number(rows[i].value) > 0)) return NONE(rows.length);

  const placeAt = (i: number) => Number(rows[i].place);
  const borderPlace = placeAt(humanIdx[size - 1]);
  const tie = placeAt(humanIdx[size]) === borderPlace;

  const marks: FinalMark[] = rows.map((r) => {
    if (r.placeholder || !(Number(r.place) > 0)) return null;
    const p = Number(r.place);
    if (p > borderPlace) return null;
    return tie && p === borderPlace ? "tie" : "in";
  });
  let cutAfter = -1;
  for (const i of humanIdx) if (placeAt(i) <= borderPlace) cutAfter = i;
  // Linie nur, wenn danach noch jemand kommt
  if (cutAfter >= rows.length - 1) cutAfter = -1;

  return { show: true, marks, cutAfter };
}

export const FINAL_MARK_TITLES = {
  in: "Wäre jetzt im Super-Finale (Top 4)",
  tie: "Gleichstand um den letzten Finalplatz – beim Finale-Start entscheiden Siege und Direktvergleich",
} as const;
