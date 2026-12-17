$ErrorActionPreference = "Stop"
$ProductionProjectRef = "xsidjoaswwawbckiydjj"
$ProjectRef = ($env:SUPABASE_DEV_PROJECT_REF | ForEach-Object { $_.Trim() })

if ([string]::IsNullOrWhiteSpace($ProjectRef)) {
  throw "Set SUPABASE_DEV_PROJECT_REF to the confirmed development project reference before deploying."
}
if ($ProjectRef -eq $ProductionProjectRef) {
  throw "Refusing to deploy Edge Functions to the production Supabase project."
}

$functions = @("staff-login", "admin-staff", "signed-storage-url", "razorpay-payment", "send-notification")
foreach ($fn in $functions) {
  Write-Host "Deploying Edge Function '$fn' to development project '$ProjectRef'..."
  npx --yes supabase functions deploy $fn --project-ref $ProjectRef
  if ($LASTEXITCODE -ne 0) {
    throw "Edge Function deployment failed for '$fn' (exit code $LASTEXITCODE)."
  }
}

Write-Host "All configured Edge Functions deployed to the development project."
