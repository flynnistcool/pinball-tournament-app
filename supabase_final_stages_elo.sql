-- 📈 Elo im Finale an/aus (Nutzer 2026-12-15)
-- final_stages.elo_enabled = true (Standard): jedes echte Finale-Spiel zählt für die Elo wie ein Vorrunden-Duell.
-- false: das Finale zählt nicht für die Elo. Ohne diese Spalte gilt „an“.
-- Nur Ergänzung (Standardwert) – bestehende Finals bleiben unverändert (= an).

alter table public.final_stages
  add column if not exists elo_enabled boolean not null default true;
