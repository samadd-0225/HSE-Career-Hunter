#!/usr/bin/env bash
# Builds a throwaway PostgreSQL database the way Neon is set up and tests it:
#  - a non-superuser owner role (like Neon's neondb_owner) runs the migrations
#    through scripts/migrate.mjs,
#  - a stand-in for Neon Auth's neon_auth."user" table,
#  - then the RLS test file runs.
# Usage (as a Postgres superuser, e.g. `su postgres`): scripts/test-db.sh
# Afterwards, test the app's own database layer against the same database:
#   TEST_DATABASE_URL=<printed below> npx vitest run tests/db.integration.test.ts
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ADMIN_URL="${ADMIN_DATABASE_URL:-postgres:///postgres}"
DB="hse_career_hunter_test"
OWNER="hse_test_owner"
PASS="${TEST_OWNER_PASSWORD:-local-test-only-password}"

psql "$ADMIN_URL" -q -v ON_ERROR_STOP=1 <<SQL
drop database if exists $DB;
do \$\$ begin
  if exists (select 1 from pg_roles where rolname = 'app_user') then
    execute 'drop owned by app_user cascade';
  end if;
end \$\$;
drop role if exists app_user;
drop role if exists $OWNER;
create role $OWNER login createrole password '$PASS';
create database $DB owner $OWNER;
SQL
SUPER_URL="${ADMIN_URL%/*}/$DB"
psql "$SUPER_URL" -q -v ON_ERROR_STOP=1 -f "$ROOT/db/tests/neon_auth_stub.sql"
psql "$SUPER_URL" -q -v ON_ERROR_STOP=1 -c "grant usage on schema neon_auth to $OWNER; grant select, insert, delete, references on neon_auth.\"user\" to $OWNER;"

export DATABASE_URL="postgres://$OWNER:$PASS@127.0.0.1:5432/$DB"
node "$ROOT/scripts/migrate.mjs"
node "$ROOT/scripts/migrate.mjs" # second run must be a no-op
psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 -f "$ROOT/db/tests/rls_test.sql"

echo "Test database ready: TEST_DATABASE_URL=$DATABASE_URL"
