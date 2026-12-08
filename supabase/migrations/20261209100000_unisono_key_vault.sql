-- Unisono: verschlüsselte API-Keys im Konto (freiwillig, mit eigenem Sync-Passwort).
--
-- Der Browser verschlüsselt jeden Key, bevor er hierher kommt (js/key-vault-core.js):
-- AES-GCM-256 mit einem Schlüssel, der per PBKDF2 (SHA-256) aus dem Sync-Passwort abgeleitet wird.
-- Hier liegen nur Salt, Rundenzahl, ein verschlüsselter Prüfwert und die Chiffretexte. Das
-- Sync-Passwort, der abgeleitete Schlüssel und die Keys im Klartext verlassen den Browser nie,
-- auch nicht in Richtung Supabase.
--
-- Ein Eintrag pro Konto. Row Level Security wie bei den anderen Tabellen: nur angemeldet,
-- nur die eigene Zeile, ohne Anmeldung kein Zugriff.

create table public.key_vault (
    user_id         uuid primary key default auth.uid() references auth.users (id) on delete cascade,
    -- Salt (16 Byte, Base64) und Runden für PBKDF2: nötig, um auf einem neuen Gerät denselben
    -- Schlüssel aus dem Sync-Passwort abzuleiten. Beides ist kein Geheimnis.
    kdf_salt        text not null check (char_length(kdf_salt) between 16 and 64),
    kdf_iterations  integer not null check (kdf_iterations >= 100000),
    -- Ein bekannter Text, verschlüsselt ({"iv": …, "ct": …}): erkennt ein falsches Sync-Passwort.
    verifier        jsonb not null check (jsonb_typeof(verifier) = 'object'),
    -- Anbieter → {"iv": …, "ct": …, "at": …} oder {"deleted": true, "at": …}
    keys            jsonb not null default '{}'::jsonb check (jsonb_typeof(keys) = 'object'),
    updated_at      timestamptz not null default now(),
    constraint key_vault_keys_size check (pg_column_size(keys) <= 200000)
);

create trigger key_vault_touch before insert or update on public.key_vault
    for each row execute function public.unisono_touch_updated_at();

alter table public.key_vault enable row level security;

create policy "key_vault_own_row" on public.key_vault
    for all to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

revoke all on table public.key_vault from anon;
grant select, insert, update, delete on table public.key_vault to authenticated;
