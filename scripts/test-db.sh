#!/usr/bin/env bash
# Applies all migrations to a throwaway PostgreSQL database (with a minimal
# Supabase auth/storage stub) and runs the RLS test file.
# Usage: DATABASE_URL=postgres://... scripts/test-db.sh   (database is dropped and recreated)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ADMIN_URL="${ADMIN_DATABASE_URL:-postgres:///postgres}"
DB="hse_career_hunter_test"
psql "$ADMIN_URL" -qc "drop database if exists $DB" -c "create database $DB"
URL="${ADMIN_URL%/*}/$DB"
psql "$URL" -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/supabase_stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "applying $(basename "$f")"
  psql "$URL" -q -v ON_ERROR_STOP=1 -f "$f"
done
psql "$URL" -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/rls_test.sql"
