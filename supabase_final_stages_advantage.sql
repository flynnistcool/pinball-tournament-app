-- ⚖️ Finale: Vorteil aus der Vorrunde (Nutzer 2026-12-15)
-- final_stages.advantage = { choose, order, start, rrStep, koLead }
--   choose  = 1. Spiel: Vorrunden-Bessere wählt den Flipper (sonst ausgelost)
--   order   = Vorrunden-Bessere spielt als Zweiter (sonst ausgelost)
--   start   = Startvorteil (Super-Finale Startpunkte / Jeder gegen jeden Bonus / K.-o. 1:0-Vorsprung)
--   rrStep  = Jeder gegen jeden: Bonus je Platz mit Rückrunde (0.25 / 0.5 / 0.75)
--   koLead  = K.-o.: Vorsprung in jeder Serie ('all') oder nur in Runde 1 ('r1')
-- NULL = Standard des Formats (= Verhalten wie bisher). Nur Ergänzung – laufende Finals bleiben unverändert.

alter table public.final_stages
  add column if not exists advantage jsonb;
