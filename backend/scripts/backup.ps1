<#
  Nightly RestoPulse+ backup for Windows (PostgreSQL 16+).
  Reads DB_* from backend\.env, writes backups\restopulse-YYYYMMDD-HHMM.dump, keeps 14 days.

  Run once:        powershell -ExecutionPolicy Bypass -File scripts\backup.ps1
  Schedule daily:  schtasks /Create /SC DAILY /ST 03:00 /TN RestoPulseBackup ^
                     /TR "powershell -ExecutionPolicy Bypass -File D:\FYP\backend\scripts\backup.ps1"

  Row-level security hides every row from a plain pg_dump, so the dump runs with
  --enable-row-security and app.bypass_rls=on (the same switch the app uses for platform jobs).
#>
param([int]$KeepDays = 14)
$ErrorActionPreference = "Stop"
$backend = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $backend ".env"
$vars = @{}
Get-Content $envFile | Where-Object { $_ -match '^\s*([A-Z_]+)\s*=\s*(.*)$' } | ForEach-Object {
    $vars[$Matches[1]] = $Matches[2].Trim().Trim('"')
}
$pgBin = (Get-ChildItem "C:\Program Files\PostgreSQL" -Directory | Sort-Object Name -Descending | Select-Object -First 1).FullName + "\bin"
$outDir = Join-Path $backend "backups"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$file = Join-Path $outDir ("restopulse-" + (Get-Date -Format "yyyyMMdd-HHmm") + ".dump")

$env:PGPASSWORD = $vars["DB_PASSWORD"]
$env:PGOPTIONS = "-c app.bypass_rls=on"
& "$pgBin\pg_dump.exe" -h $vars["DB_HOST"] -p $vars["DB_PORT"] -U $vars["DB_USER"] --enable-row-security -Fc -f $file $vars["DB_NAME"]
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed" }
Remove-Item Env:PGPASSWORD, Env:PGOPTIONS

Get-ChildItem $outDir -Filter "restopulse-*.dump" | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) } | Remove-Item
Write-Host "Backup written: $file"
