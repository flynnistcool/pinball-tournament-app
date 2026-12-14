-- ⭐ Stern-Anbindung: Turnier-Ranglisten automatisch in Abschnitten
-- Ergänzt die Tabelle aus supabase_stern_turniere.sql um vier NEUE Spalten – nichts wird gelöscht.
-- Regel: Eine Stern-Rangliste gilt, bis eine Kombination Spieler + Flipper zum zweiten Mal drankommt;
-- dann beginnt der nächste Abschnitt mit einer neuen Liste.
-- Kann gefahrlos mehrfach ausgeführt werden. Im Supabase SQL-Editor ausführen.

alter table public.stern_tournament_boards add column if not exists segment int;                 -- Abschnitt 1, 2, 3 … (leer = von Hand angelegt)
alter table public.stern_tournament_boards add column if not exists rounds jsonb not null default '[]'; -- [{id, number}] Runden dieses Abschnitts
alter table public.stern_tournament_boards add column if not exists closed_at timestamptz;      -- Abschnitt vorbei: spätere Spiele zählen nicht mehr
alter table public.stern_tournament_boards add column if not exists stern_deleted_at timestamptz; -- bei Stern gelöscht (Scores bleiben hier gespeichert)

-- Je Turnier und Abschnitt höchstens eine Liste
create unique index if not exists stern_tournament_boards_segment
  on public.stern_tournament_boards (tournament_id, segment) where segment is not null;

-- Kontrolle: sollte 4 Zeilen liefern
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'stern_tournament_boards'
  and column_name in ('segment', 'rounds', 'closed_at', 'stern_deleted_at');
