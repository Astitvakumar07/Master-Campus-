param(
  [Parameter(Mandatory = $true)][ValidatePattern('^[a-z]{20}$')][string]$ProjectRef,
  [Parameter(Mandatory = $true)][string]$BackupRoot,
  [int]$KeepDays = 14
)

$ErrorActionPreference = 'Stop'
if ($KeepDays -lt 1 -or $KeepDays -gt 365) { throw 'KeepDays must be between 1 and 365.' }
if (-not (Get-Command npx -ErrorAction SilentlyContinue)) { throw 'Install Node.js and npm before running this backup script.' }

$resolvedRoot = [IO.Path]::GetFullPath($BackupRoot)
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$relativeBackupRoot = [IO.Path]::GetRelativePath($repoRoot, $resolvedRoot)
if (-not [IO.Path]::IsPathRooted($relativeBackupRoot) -and $relativeBackupRoot -ne '..' -and -not $relativeBackupRoot.StartsWith("..$([IO.Path]::DirectorySeparatorChar)") -and -not $relativeBackupRoot.StartsWith("..$([IO.Path]::AltDirectorySeparatorChar)")) {
  throw 'BackupRoot must be outside the Git repository to prevent student data from being committed.'
}
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupDir = Join-Path $resolvedRoot $stamp
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null

Write-Host "Creating schema and public-data dumps for Supabase project $ProjectRef..."
npx supabase db dump "--remote=$ProjectRef" -f (Join-Path $backupDir 'schema.sql')
if ($LASTEXITCODE -ne 0) { Remove-Item -LiteralPath $backupDir -Recurse -Force; throw 'Schema dump failed; no usable backup was created.' }
npx supabase db dump "--remote=$ProjectRef" --data-only --use-copy -f (Join-Path $backupDir 'data.sql')
if ($LASTEXITCODE -ne 0) { Remove-Item -LiteralPath $backupDir -Recurse -Force; throw 'Data dump failed; the incomplete backup was removed.' }

$files = @('schema.sql', 'data.sql') | ForEach-Object { Join-Path $backupDir $_ }
foreach ($file in $files) {
  if (-not (Test-Path -LiteralPath $file) -or (Get-Item -LiteralPath $file).Length -eq 0) {
    Remove-Item -LiteralPath $backupDir -Recurse -Force
    throw "Backup verification failed for $file; incomplete backup was removed."
  }
}
Get-FileHash -Algorithm SHA256 -LiteralPath $files | ForEach-Object { "$($_.Hash)  $([IO.Path]::GetFileName($_.Path))" } | Set-Content -LiteralPath (Join-Path $backupDir 'SHA256SUMS.txt')

$cutoff = (Get-Date).AddDays(-$KeepDays)
Get-ChildItem -LiteralPath $resolvedRoot -Directory -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -match '^\d{8}-\d{6}$' -and $_.LastWriteTime -lt $cutoff } |
  Remove-Item -Recurse -Force

Write-Host "Verified database backup: $backupDir"
Write-Warning 'This dump excludes Supabase Auth, Storage object files, and Supabase-managed schemas. Back those up separately before relying on full disaster recovery.'
