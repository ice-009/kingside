#!/bin/sh
# Runs once, on first start (empty data directory). Not part of any migration:
# migrations (#368) own the schema; this only prepares the databases.
set -eu

# A second database so tests can truncate freely without touching dev data.
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<-SQL
	CREATE DATABASE kingside_test OWNER "$POSTGRES_USER";
SQL

# pg_trgm powers fuzzy player and event name search (ARCHITECTURE: name search).
for db in "$POSTGRES_DB" kingside_test; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$db" \
    -c 'CREATE EXTENSION IF NOT EXISTS pg_trgm;'
done
