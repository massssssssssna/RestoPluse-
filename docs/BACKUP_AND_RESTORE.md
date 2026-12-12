# Backup and restore

RestoPulse+ keeps every restaurant in one PostgreSQL database, walled off by row-level security (RLS).
Backups must keep both the data and those walls.

## Take a backup

- Windows: `powershell -ExecutionPolicy Bypass -File backend\scripts\backup.ps1`
- Linux/macOS: `backend/scripts/backup.sh`

Both read `backend/.env`, write `backend/backups/restopulse-YYYYMMDD-HHMM.dump` (custom format) and delete
files older than 14 days. `backend/backups/` is not in git. Copy the newest file somewhere off the laptop
(USB drive or cloud folder) at least weekly.

Schedule it daily at 03:00 (Windows):

```
schtasks /Create /SC DAILY /ST 03:00 /TN RestoPulseBackup /TR "powershell -ExecutionPolicy Bypass -File D:\FYP\backend\scripts\backup.ps1"
```

Why the extra flags: with RLS on, a plain `pg_dump` run as `restopulse_app` stops with
"query would be affected by row-level security policy". The scripts set `app.bypass_rls=on` for the dump
connection only and pass `--enable-row-security`.

## Restore

1. Stop Django.
2. As the `postgres` superuser, create an empty database owned by the app role:
   `CREATE DATABASE restopulse_restored OWNER restopulse_app;`
3. Restore as the app role with the same bypass:

```
set PGOPTIONS=-c app.bypass_rls=on
pg_restore -h 127.0.0.1 -U restopulse_app -d restopulse_restored --no-owner --exit-on-error backups\restopulse-20261212-0300.dump
```

4. Point `DB_NAME` in `backend/.env` at the restored database (or rename databases) and start Django.
5. Check: `python manage.py migrate --check` prints nothing to apply, and the app shows today's orders.

The dump includes the RLS policies (21) and the append-only history triggers (10), so the restored
database has the same walls. Tested on 12 Dec 2026: a restored copy showed 769 orders with the bypass
and 0 without it.
