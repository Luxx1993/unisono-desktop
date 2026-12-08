#!/usr/bin/env bash
# Prüft die Supabase-Migration gegen ein lokales, wegwerfbares Postgres (16+):
#   bash tests/supabase/run.sh
# Die Supabase-Teile, auf die sich die Migration stützt (Rollen anon/authenticated, auth.users,
# auth.uid()), werden hier minimal nachgebaut. Danach laufen die Migration und tests/supabase/rls.test.sql.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
bin="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"
[ -x "$bin/initdb" ] || { echo "Postgres-Server nicht gefunden (/usr/lib/postgresql/*/bin)"; exit 1; }

data="$(mktemp -d)"
port=55432
# Postgres läuft nicht als root: dann als Nutzer postgres starten und stoppen.
run_pg() { if [ "$(id -u)" = 0 ]; then chown -R postgres "$data"; su postgres -c "$*"; else bash -c "$*"; fi; }
cleanup() { run_pg "'$bin/pg_ctl' -D '$data' stop -m immediate" >/dev/null 2>&1 || true; rm -rf "$data"; }
trap cleanup EXIT

run_pg "'$bin/initdb' -D '$data' -U postgres -A trust >/dev/null"
run_pg "'$bin/pg_ctl' -D '$data' -o '-p $port -k /tmp' -l '$data/log' start -w >/dev/null"

psql_() { psql -h /tmp -p "$port" -U postgres -d postgres -v ON_ERROR_STOP=1 -q "$@"; }

psql_ <<'SQL'
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;
-- Wie bei Supabase: neue Tabellen in public sind für anon und authenticated freigegeben,
-- bis die Migration es einschränkt.
alter default privileges in schema public grant all on tables to anon, authenticated;
SQL

for f in "$root"/supabase/migrations/*.sql; do psql_ -f "$f"; done
psql_ -f "$here/rls.test.sql"
