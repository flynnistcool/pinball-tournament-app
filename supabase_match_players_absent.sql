-- 🕐 Nachzügler bei Round the Pinball (2026-12-02): Platz "nicht angetreten".
-- absent = true → der Spieler war bei diesem Flipper-Durchgang nicht da:
--   • im laufenden Turnier: zählt als verloren (keine Platzierung = 0 Punkte an diesem Flipper)
--   • KEINE Elo, KEINE Siege/Bilanz, KEIN Score in Statistiken (es gibt ja weder Score noch Platz)
--   • die Durchgänge warten nicht auf ihn
-- Rein additiv (Standard false) – bestehende Daten bleiben unverändert. Im Supabase SQL-Editor ausführen.
alter table public.match_players add column if not exists absent boolean not null default false;

-- absent_final = true → endgültig verpasst (Nachzügler: Flipper, die er nicht mehr spielen kann).
-- Unterschied zu "kommt später": "✅ ist da" gibt diese Plätze NICHT wieder frei.
alter table public.match_players add column if not exists absent_final boolean not null default false;
