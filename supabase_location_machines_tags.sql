-- 🏷️ Tags an den Flippern einer Location (z. B. {wasser,monster}) – Liste in lib/machineTags.ts.
-- Wird zuerst vom Abenteuer-Modus genutzt (passender Flipper zum Ort). Nur Stimmung, kein Bonus.
-- Standard leer = alle bisherigen Flipper haben keine Tags.
-- Im Supabase SQL-Editor ausführen.

alter table location_machines add column if not exists tags text[] not null default '{}';
