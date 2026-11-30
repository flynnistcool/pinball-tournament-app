-- 🌍 IFPA-Anbindung (2026-11-30): IFPA-Nummer am Spielerprofil + zwischengespeicherte Werte.
-- Rein additiv – bestehende Daten bleiben unverändert. Im Supabase SQL-Editor ausführen.
alter table public.profiles add column if not exists ifpa_id integer null;
alter table public.profiles add column if not exists ifpa_data jsonb null;
alter table public.profiles add column if not exists ifpa_fetched_at timestamptz null;
