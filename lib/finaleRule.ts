// 🏆 Finale-Regel für den Turnier-Endstand (Nutzer 2026-12-15)
// Turniere, die AB diesem Tag angelegt wurden: Endstand = Finale-Tabelle (auch altes 👑 Super-Finale),
// Turnierpunkte danach – KEIN Super-Finale-Bonus (+2 🔥) mehr.
// Ältere Turniere behalten ihre Regel (Vorrunden-Platz + Bonus für den Super-Finale-Sieger),
// auch bei „🔄 Auswertung neu schreiben“.
// (lib/points.ts bleibt unberührt – hier wird nur entschieden, OB der Bonus gilt.)

import { SUPER_FINAL_TP_BONUS } from "@/lib/points";

export const FINALE_RULE_FROM = "2026-12-15";

/** true = Turnier nutzt die neue Regel (Endstand nach Finale, kein Super-Finale-Bonus). */
export function usesFinaleStanding(tournamentCreatedAt: string | null | undefined): boolean {
  return String(tournamentCreatedAt ?? "") >= FINALE_RULE_FROM;
}

/** Super-Finale-Bonus in den Turnierpunkten dieses Eintrags (0 bei neuer Regel oder kein Sieger). */
export function superFinalBonusFor(
  superFinalRank: number | null | undefined,
  tournamentCreatedAt: string | null | undefined
): number {
  return superFinalRank === 1 && !usesFinaleStanding(tournamentCreatedAt) ? SUPER_FINAL_TP_BONUS : 0;
}
