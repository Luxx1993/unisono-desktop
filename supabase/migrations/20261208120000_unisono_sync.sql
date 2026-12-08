-- Unisono: Konto-Sync für Transkripte, Diktate, Glossar und Einstellungen.
--
-- Audio und API-Keys bleiben im Browser und kommen in keine dieser Tabellen.
-- Jede Zeile gehört genau einem Konto (user_id). Row Level Security ist auf jeder Tabelle an:
-- ein angemeldeter Nutzer sieht und ändert nur seine eigenen Zeilen, ohne Anmeldung gibt es
-- keinen Zugriff. Der Browser benutzt nur den Publishable Key; nichts hier setzt den
-- secret/service_role Key voraus.
--
-- Sync-Spalten (von der App so benutzt, siehe js/sync-core.js):
--   version     Stand des Eintrags laut App (Zeit der letzten Bearbeitung). Entscheidet Konflikte.
--   deleted_at  Gelöscht (Grabstein), damit andere Geräte die Löschung übernehmen.
--   updated_at  Serverzeit der letzten Änderung, vom Trigger gesetzt. Die App holt alles, was
--               seit ihrem letzten Abgleich geändert wurde.

-- updated_at bei jedem Schreiben auf die Serverzeit setzen (die Uhr des Geräts zählt nicht).
create or replace function public.unisono_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.updated_at := now();
    return new;
end;
$$;

-- Archiv-Transkripte: der ganze Archiv-Eintrag (Projektdaten mit Segmenten, Sprechern,
-- Merkern, Aufgaben, Zusammenfassung) als JSON. Ohne Audio.
create table public.transcripts (
    user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
    id          text not null check (char_length(id) between 1 and 100),
    version     timestamptz not null,
    entry       jsonb,
    deleted_at  timestamptz,
    updated_at  timestamptz not null default now(),
    primary key (user_id, id),
    -- Ein gelöschter Eintrag trägt keine Daten mehr; ein vorhandener braucht welche.
    constraint transcripts_entry_or_deleted check ((deleted_at is null) = (entry is not null)),
    -- Schutz vor versehentlich riesigen Zeilen (die App lässt die Roh-Antwort des Anbieters vorher weg).
    constraint transcripts_entry_size check (entry is null or pg_column_size(entry) <= 8000000)
);

-- Diktat-Verlauf: ein Eintrag pro Diktat oder Umformulierung (Text, Rohtext, Stil, Dauer).
create table public.dictations (
    user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
    id          text not null check (char_length(id) between 1 and 100),
    version     timestamptz not null,
    entry       jsonb,
    deleted_at  timestamptz,
    updated_at  timestamptz not null default now(),
    primary key (user_id, id),
    constraint dictations_entry_or_deleted check ((deleted_at is null) = (entry is not null)),
    constraint dictations_entry_size check (entry is null or pg_column_size(entry) <= 1000000)
);

-- Glossar: die Fachbegriffe (Text mit Kommentaren und Reihenfolge, so wie sie im Feld stehen)
-- und die Ersetzungsregeln. Je ein Eintrag pro Konto und Art.
create table public.glossary (
    user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
    kind        text not null check (kind in ('terms', 'replacements')),
    content     jsonb not null,
    version     timestamptz not null,
    updated_at  timestamptz not null default now(),
    primary key (user_id, kind),
    constraint glossary_content_size check (pg_column_size(content) <= 2000000)
);

-- Einstellungen: ein Eintrag pro Konto. sections hält je Bereich (Darstellung, Diktat, Stile,
-- Projekte, …) den Wert und den Zeitpunkt der letzten Änderung: {"<bereich>": {"value": …, "at": "…"}}.
-- Keine API-Keys.
create table public.settings (
    user_id     uuid primary key default auth.uid() references auth.users (id) on delete cascade,
    sections    jsonb not null default '{}'::jsonb check (jsonb_typeof(sections) = 'object'),
    updated_at  timestamptz not null default now(),
    constraint settings_size check (pg_column_size(sections) <= 2000000)
);

-- Abgleich: "alles seit Zeitpunkt X" je Konto.
create index transcripts_user_updated_idx on public.transcripts (user_id, updated_at);
create index dictations_user_updated_idx on public.dictations (user_id, updated_at);

create trigger transcripts_touch before insert or update on public.transcripts
    for each row execute function public.unisono_touch_updated_at();
create trigger dictations_touch before insert or update on public.dictations
    for each row execute function public.unisono_touch_updated_at();
create trigger glossary_touch before insert or update on public.glossary
    for each row execute function public.unisono_touch_updated_at();
create trigger settings_touch before insert or update on public.settings
    for each row execute function public.unisono_touch_updated_at();

-- Row Level Security: überall an, nur eigene Zeilen, nur angemeldet.
alter table public.transcripts enable row level security;
alter table public.dictations enable row level security;
alter table public.glossary enable row level security;
alter table public.settings enable row level security;

create policy "transcripts_own_rows" on public.transcripts
    for all to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

create policy "dictations_own_rows" on public.dictations
    for all to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

create policy "glossary_own_rows" on public.glossary
    for all to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

create policy "settings_own_rows" on public.settings
    for all to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

-- Ohne Anmeldung (Rolle anon) gibt es gar keinen Zugriff, auch nicht auf leere Ergebnisse.
revoke all on table public.transcripts, public.dictations, public.glossary, public.settings from anon;
grant select, insert, update, delete on table public.transcripts, public.dictations, public.glossary, public.settings to authenticated;
revoke all on function public.unisono_touch_updated_at() from public, anon, authenticated;
