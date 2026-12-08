-- Row-Level-Security-Test für supabase/migrations/*_unisono_sync.sql.
-- Läuft gegen ein lokales Postgres mit einem kleinen Nachbau der Supabase-Rollen
-- (tests/supabase/run.sh). Jede Prüfung bricht mit einer Fehlermeldung ab, wenn sie scheitert.

\set ON_ERROR_STOP on
\o /dev/null

-- Zwei Konten
insert into auth.users (id) values
    ('11111111-1111-1111-1111-111111111111'),
    ('22222222-2222-2222-2222-222222222222');

-- Nutzer A schreibt in jede Tabelle
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
insert into public.transcripts (id, version, entry) values ('ar-1', now(), '{"title":"A"}');
insert into public.dictations (id, version, entry) values ('d-1', now(), '{"text":"Hallo"}');
insert into public.glossary (kind, content, version) values ('terms', '"Estrich"', now());
insert into public.settings (sections) values ('{"appearance":{"value":"dark","at":"2026-12-08T10:00:00Z"}}');
insert into public.key_vault (kdf_salt, kdf_iterations, verifier, keys)
    values ('AAAAAAAAAAAAAAAAAAAAAA==', 600000, '{"iv":"x","ct":"y"}', '{"gladia":{"iv":"a","ct":"b","at":"2026-12-09T10:00:00Z"}}');

do $$ begin
    if (select count(*) from public.transcripts) <> 1 then raise exception 'A sieht sein Transkript nicht'; end if;
    if (select user_id from public.transcripts where id = 'ar-1') <> '11111111-1111-1111-1111-111111111111'
        then raise exception 'user_id wurde nicht aus auth.uid() gesetzt'; end if;
    if (select updated_at from public.transcripts where id = 'ar-1') is null then raise exception 'updated_at fehlt'; end if;
end $$;

-- Nutzer B sieht nichts von A und kann nichts von A ändern oder löschen
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$ begin
    if (select count(*) from public.transcripts) <> 0 then raise exception 'B sieht Transkripte von A'; end if;
    if (select count(*) from public.dictations) <> 0 then raise exception 'B sieht Diktate von A'; end if;
    if (select count(*) from public.glossary) <> 0 then raise exception 'B sieht das Glossar von A'; end if;
    if (select count(*) from public.settings) <> 0 then raise exception 'B sieht Einstellungen von A'; end if;
    if (select count(*) from public.key_vault) <> 0 then raise exception 'B sieht den Key-Tresor von A'; end if;
end $$;
update public.key_vault set keys = '{}' where user_id = '11111111-1111-1111-1111-111111111111';
update public.transcripts set entry = '{"title":"gehackt"}' where id = 'ar-1';
delete from public.dictations where id = 'd-1';

-- B darf keine Zeile im Namen von A anlegen
do $$ begin
    begin
        insert into public.transcripts (user_id, id, version, entry)
            values ('11111111-1111-1111-1111-111111111111', 'ar-x', now(), '{}');
        raise exception 'B konnte eine Zeile für A anlegen';
    exception when insufficient_privilege then null;  -- erwartet: RLS lehnt ab
    end;
end $$;

-- B schreibt eigene Daten unter derselben id: getrennt von A (Schlüssel ist user_id + id)
insert into public.transcripts (id, version, entry) values ('ar-1', now(), '{"title":"B"}');

-- A: eigene Daten unverändert
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$ begin
    if (select entry->>'title' from public.transcripts where id = 'ar-1') <> 'A' then raise exception 'B hat das Transkript von A geändert'; end if;
    if (select count(*) from public.dictations) <> 1 then raise exception 'B hat ein Diktat von A gelöscht'; end if;
    if (select keys ? 'gladia' from public.key_vault) is not true then raise exception 'B hat den Key-Tresor von A geändert'; end if;
end $$;

-- Grabstein: gelöscht ohne Daten ist erlaubt, gelöscht mit Daten nicht
update public.transcripts set entry = null, deleted_at = now() where id = 'ar-1';
do $$ begin
    begin
        update public.dictations set deleted_at = now() where id = 'd-1';
        raise exception 'Grabstein mit Daten wurde angenommen';
    exception when check_violation then null;
    end;
end $$;

-- Ohne Anmeldung: kein Zugriff
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
    begin
        perform count(*) from public.transcripts;
        raise exception 'anon kann Transkripte lesen';
    exception when insufficient_privilege then null;
    end;
    begin
        insert into public.settings (user_id, sections) values ('11111111-1111-1111-1111-111111111111', '{}');
        raise exception 'anon kann schreiben';
    exception when insufficient_privilege then null;
    end;
    begin
        perform count(*) from public.key_vault;
        raise exception 'anon kann den Key-Tresor lesen';
    exception when insufficient_privilege then null;
    end;
end $$;
reset role;

-- Konto löschen löscht alle Zeilen (on delete cascade)
delete from auth.users where id = '11111111-1111-1111-1111-111111111111';
do $$ begin
    if (select count(*) from public.transcripts where user_id = '11111111-1111-1111-1111-111111111111') <> 0
        then raise exception 'Zeilen bleiben nach dem Löschen des Kontos'; end if;
    if (select count(*) from public.key_vault where user_id = '11111111-1111-1111-1111-111111111111') <> 0
        then raise exception 'Key-Tresor bleibt nach dem Löschen des Kontos'; end if;
end $$;

\echo 'RLS-Test bestanden'
