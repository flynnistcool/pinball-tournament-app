-- 📈 Elo-Änderung des letzten Matches je Spieler und Turnier (Nutzer 2026-12-15)
-- Der Server schreibt bei jeder Elo-Neuberechnung (recalc-elo, Finale-Ergebnisse …) die Änderung gegenüber der
-- vorherigen Buchung hinein. Die Spielerliste zeigt sie als „+7“ – auf allen Geräten gleich, auch nach dem Neuladen,
-- ohne dass parallele Turniere sie verfälschen.
-- Nur Ergänzung (leer erlaubt) – bestehende Zeilen bleiben unverändert.

alter table public.tournament_ratings
  add column if not exists last_delta double precision;
