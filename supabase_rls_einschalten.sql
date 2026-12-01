-- 🔒 Sicherheit (Supabase-Warnung "rls_disabled_in_public", 2026-12-01)
-- Problem: Tabellen ohne Row-Level-Security sind über den öffentlichen "anon key" (steckt in jeder Webseite)
--          für JEDEN lesbar, änderbar und löschbar – an der App vorbei.
-- Lösung:  RLS für ALLE Tabellen im Schema public einschalten.
--          • Die App-Server-Schnittstellen (/api/...) benutzen den Service-Role-Schlüssel → RLS gilt dort nicht,
--            alles läuft weiter wie bisher.
--          • Der Browser liest nur an 2 Stellen direkt aus der Datenbank → dafür je eine Lese-Regel,
--            NUR für eingeloggte Nutzer (Rolle "authenticated").
-- Im Supabase SQL-Editor ausführen. Ändert keine Daten.

-- 1) RLS für alle Tabellen in public einschalten
do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', r.tablename);
  end loop;
end $$;

-- 2) Turnier-Start-Elo: eingeloggte Nutzer dürfen lesen (app/t/page.tsx, Infos im Turnier)
drop policy if exists "eingeloggt_lesen" on public.tournament_ratings;
create policy "eingeloggt_lesen" on public.tournament_ratings
  for select to authenticated using (true);

-- 3) Eigene Profil-Verknüpfung: jeder eingeloggte Nutzer darf NUR seine eigene Zeile lesen (app/t/PlayersTab.tsx)
drop policy if exists "eigene_verknuepfung_lesen" on public.profile_links;
create policy "eigene_verknuepfung_lesen" on public.profile_links
  for select to authenticated using (auth_user_id = auth.uid());

-- 4) Kontrolle: diese Abfrage sollte KEINE Zeilen mehr liefern (= alle Tabellen haben RLS)
select tablename as "Tabelle ohne RLS"
from pg_tables
where schemaname = 'public' and rowsecurity = false;
