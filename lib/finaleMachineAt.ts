// 🔮 Tippspiel – Uhr fürs Finale-Spiel (Nutzer 2026-12-17): wann wurde der Flipper gewählt?
// Ab da läuft beim Tipp auf ein Duell / Match / Block die Tipp-Uhr (3 Min voller Bonus, dann in 10 Min auf 10 %).
// Gespeichert in final_duels.machine_at bzw. final_stage_games.machine_at (supabase_tournament_tips_finale.sql).
// Fehlt die Spalte noch, wird ohne sie gespeichert – die Flipperwahl selbst darf daran NIE scheitern.

type DbResult = { error: { message: string } | null };

export async function withMachineAt<T extends DbResult>(
  machineId: string | null | undefined,
  run: (extra: { machine_at?: string | null }) => PromiseLike<T>
): Promise<T> {
  const r = await run({ machine_at: machineId ? new Date().toISOString() : null });
  if (r.error && /machine_at/i.test(r.error.message)) return run({});
  return r;
}
