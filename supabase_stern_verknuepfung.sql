-- ⭐ Stern-Anbindung Teil 1: Spieler und Flipper mit Stern verknüpfen (für automatische Turnier-Scores)
-- Zwei NEUE, leere Spalten – bestehende Daten bleiben unverändert.
-- Kann gefahrlos mehrfach ausgeführt werden. Im Supabase SQL-Editor ausführen.

-- 1) Stern-Name (Insider-Connected-Benutzername) je Spieler-Profil
alter table public.profiles add column if not exists stern_username text;

-- 2) Stern-Gerät je Flipper einer Location (Geräte-Nummer bei Stern, wie in stern_machines)
alter table public.location_machines add column if not exists stern_machine_id bigint;

-- Kontrolle: sollte 2 Zeilen liefern
select table_name, column_name from information_schema.columns
where table_schema = 'public'
  and ((table_name = 'profiles' and column_name = 'stern_username')
    or (table_name = 'location_machines' and column_name = 'stern_machine_id'));
