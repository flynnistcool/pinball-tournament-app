-- 🏆 Turnier-Endstand nach Finale (Nutzer 2026-12-15)
-- tournament_results.final_rank = Endstand (bei Finale: Finale-Tabelle, sonst Vorrunde)
-- tournament_results.qual_rank  = Platz nach der Vorrunde (zum Vergleich „Vorrunde 3. → Endstand 1.“)
-- Nur Ergänzung (leer erlaubt) – bestehende Turniere bleiben unverändert.

alter table public.tournament_results
  add column if not exists qual_rank integer;
