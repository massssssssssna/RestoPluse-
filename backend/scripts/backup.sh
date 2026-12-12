#!/usr/bin/env bash
# RestoPulse+ backup for Linux/macOS. Reads DB_* from backend/.env, keeps 14 days.
# Cron: 0 3 * * * /path/to/backend/scripts/backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
mkdir -p backups
file="backups/restopulse-$(date +%Y%m%d-%H%M).dump"
# Row-level security hides rows from a plain pg_dump; bypass it for the dump only.
PGPASSWORD="$DB_PASSWORD" PGOPTIONS="-c app.bypass_rls=on" \
  pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" --enable-row-security -Fc -f "$file" "$DB_NAME"
find backups -name 'restopulse-*.dump' -mtime +14 -delete
echo "Backup written: $file"
