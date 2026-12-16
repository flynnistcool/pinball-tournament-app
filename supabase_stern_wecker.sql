-- ⏰ Stern-Wecker: Supabase weckt die App alle 5 Minuten (dann muss keine Seite mehr offen sein)
--
-- Vorher in Vercel: Umgebungsvariable CRON_SECRET anlegen (ein selbst ausgedachtes Kennwort, mind. 12 Zeichen,
-- nur Buchstaben und Zahlen) und neu deployen.
--
-- Dann hier im Supabase SQL-Editor:
--   1. In der Zeile  pw text := ...  den Platzhalter (zwischen den Hochkommas) durch dasselbe Kennwort ersetzen
--      (nur im Editor – diese Datei NICHT damit speichern!)
--   2. Alles ausführen („Run“). Mehrmals ausführen schadet nicht (Kennwort/Zeitplan werden einfach erneuert).
--
-- Die App fragt Stern nur, wenn „▶ Spielen“ an ist oder eine Turnier-Liste läuft; sonst tut ein Weckruf nichts.

-- Wecker (pg_cron) und „Internetadresse aufrufen“ (pg_net) einschalten
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Kennwort sicher im Supabase-Tresor (Vault) ablegen
do $$
declare
  pw text := 'HIER_DEIN_KENNWORT';
  sid uuid;
begin
  if pw like 'HIER%' or length(pw) < 12 then
    raise exception 'Bitte zuerst in der Zeile "pw text := ..." den Platzhalter durch dein Kennwort ersetzen (mind. 12 Zeichen, wie CRON_SECRET in Vercel)';
  end if;
  select id into sid from vault.secrets where name = 'stern_cron_secret';
  if sid is null then
    perform vault.create_secret(pw, 'stern_cron_secret', 'Kennwort für /api/public/stern-cron');
  else
    perform vault.update_secret(sid, pw);
  end if;
end $$;

-- Zeitplan: alle 5 Minuten die App wecken
select cron.schedule(
  'stern-wecker',
  '*/5 * * * *',
  $cron$
  select net.http_post(
    url := 'https://pinball-tournament-app.vercel.app/api/public/stern-cron',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'stern_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $cron$
);

-- ───────────── Nachsehen / Ausschalten (bei Bedarf einzeln ausführen) ─────────────
-- Läuft der Wecker?            select jobname, schedule, active from cron.job;
-- Letzte Weckrufe:             select start_time, status, return_message from cron.job_run_details order by start_time desc limit 5;
-- Antworten der App:           select created, status_code, left(content::text, 300) from net._http_response order by created desc limit 5;
-- Wecker ausschalten:          select cron.unschedule('stern-wecker');
