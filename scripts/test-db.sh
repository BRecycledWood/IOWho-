#!/usr/bin/env bash
# Runs the Supabase migration and the two-sided SQL tests on a throwaway local
# Postgres database. Needs psql and a running Postgres you can create DBs on.
set -euo pipefail
cd "$(dirname "$0")/.."
DB="iowho_test_$$"
PSQL="${PSQL:-psql}"
$PSQL -q -c "create database $DB" postgres
trap '$PSQL -q -c "drop database if exists $DB" postgres >/dev/null' EXIT
# Roles are cluster-wide; ignore "already exists" from earlier runs.
$PSQL -q -d "$DB" -v ON_ERROR_STOP=0 -f supabase/tests/auth_stub.sql 2>&1 | grep -v 'already exists' || true
$PSQL -q -d "$DB" -v ON_ERROR_STOP=1 -f supabase/tests/auth_stub_schema_check.sql >/dev/null
for f in supabase/migrations/*.sql; do
  $PSQL -q -d "$DB" -v ON_ERROR_STOP=1 -f "$f"
done
$PSQL -q -d "$DB" -v ON_ERROR_STOP=1 -f supabase/tests/two_sided.test.sql
