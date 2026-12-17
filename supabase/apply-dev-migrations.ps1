param([switch]$Apply)

$ErrorActionPreference = "Stop"
$ProductionProjectRef = "xsidjoaswwawbckiydjj"
$ProjectRef = ($env:SUPABASE_DEV_PROJECT_REF | ForEach-Object { $_.Trim() })

if ([string]::IsNullOrWhiteSpace($ProjectRef)) {
  throw "Set SUPABASE_DEV_PROJECT_REF to the confirmed development project reference."
}
if ($ProjectRef -eq $ProductionProjectRef) {
  throw "Refusing to link or apply migrations to the production Supabase project."
}

npx --yes supabase link --project-ref $ProjectRef
if ($LASTEXITCODE -ne 0) {
  throw "Supabase CLI could not link the development project (exit code $LASTEXITCODE)."
}

$linkedRefPath = Join-Path $PSScriptRoot ".temp\project-ref"
if (!(Test-Path -LiteralPath $linkedRefPath)) {
  throw "Supabase CLI did not write the expected local project link."
}
$linkedRef = (Get-Content -LiteralPath $linkedRefPath -Raw).Trim()
if ($linkedRef -ne $ProjectRef -or $linkedRef -eq $ProductionProjectRef) {
  throw "Linked project reference does not match the confirmed development project. No migration was applied."
}

npx --yes supabase migration list --remote=$ProjectRef
if ($LASTEXITCODE -ne 0) {
  throw "Could not read the development project's migration history."
}

npx --yes supabase db push --remote=$ProjectRef --dry-run
if ($LASTEXITCODE -ne 0) {
  throw "Development migration dry-run failed."
}

if (!$Apply) {
  Write-Host "Dry-run only. No database changes were applied."
  Write-Host "After reviewing the migration plan, rerun with -Apply and SUPABASE_CONFIRM_DEV_PROJECT_REF set to the same development reference."
  return
}

if ($env:SUPABASE_CONFIRM_DEV_PROJECT_REF -ne $ProjectRef) {
  throw "For explicit confirmation, set SUPABASE_CONFIRM_DEV_PROJECT_REF to the same development reference."
}

npx --yes supabase db push --remote=$ProjectRef
if ($LASTEXITCODE -ne 0) {
  throw "Development migration application failed (exit code $LASTEXITCODE)."
}

Write-Host "Migrations applied to the confirmed development project only."
