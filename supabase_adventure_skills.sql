-- ⭐ Abenteuer Schritt 8: Fähigkeiten des Helden (gelten auf allen Karten, bei jedem Stufenaufstieg eine wählen).
-- Nur eine NEUE Spalte mit Standardwert – bestehende Helden haben einfach noch keine Fähigkeit.
-- Kann gefahrlos mehrfach ausgeführt werden. Im Supabase SQL-Editor ausführen.

alter table public.adventure_heroes
  add column if not exists skills jsonb not null default '[]'::jsonb;

-- Kontrolle:
-- select name, xp, skills from public.adventure_heroes;
