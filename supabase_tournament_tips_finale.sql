-- 🔮 Tippspiel Stufe 2 – Finale-Tipps (Nutzer 2026-12-17)
-- Nur Ergänzungen (leer erlaubt) – vorhandene Daten bleiben unverändert. Mehrfach ausführen schadet nicht.

-- 1) Finale-Duelle, K.-o.-Matches und Super-Finale-Blöcke sind keine Vorrunden-Matches (match_id passt nicht).
--    Deshalb eine eigene, freie Kennung: Duell/Match-ID (final_duels.id) bzw. Block ("<stage_id>:<Feld>").
alter table public.tournament_tips add column if not exists ref text;

-- 2) Tipp-Uhr: wann wurde der Flipper für ein Finale-Spiel gewählt?
--    Ab da: 3 Minuten voller Bonus, dann in 10 Minuten runter auf 10 %. Die Flipperwahl funktioniert auch ohne die Spalten.
alter table public.final_duels add column if not exists machine_at timestamptz;
alter table public.final_stage_games add column if not exists machine_at timestamptz;
