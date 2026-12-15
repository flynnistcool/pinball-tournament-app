-- 🎰 Finale-Optionen: Flipper fürs Finale sperren/freigeben (z. B. damit Ausgeschiedene dort frei spielen können)
-- Nur eine neue Spalte (leer = alle Flipper des Turniers dürfen im Finale gespielt werden).
-- Die Flipper selbst (machines.active) und die Vorrunde bleiben unverändert.
-- Im Supabase SQL-Editor ausführen.

alter table public.final_stages
  add column if not exists blocked_machine_ids jsonb not null default '[]'::jsonb;
