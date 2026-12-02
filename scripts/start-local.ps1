$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$env:PM2_HOME = Join-Path (Get-Location) '.local/pm2'
if (Test-Path -LiteralPath '.pgdata/PG_VERSION') {
    node.exe scripts/local-db.mjs status
    if ($LASTEXITCODE -ne 0) { node.exe scripts/local-db.mjs start; if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL local indisponible.' } }
}
node.exe node_modules/pm2/bin/pm2 startOrRestart ecosystem.config.cjs --update-env
if ($LASTEXITCODE -ne 0) { throw 'Le démarrage pm2 a échoué.' }
$networkPath = Join-Path (Get-Location) '.local/network.json'
if (Test-Path -LiteralPath $networkPath) {
    $networkSettings = Get-Content -LiteralPath $networkPath -Raw | ConvertFrom-Json
    Write-Host ('Dashboard : https://' + $networkSettings.hostname)
} else { Write-Host 'Dashboard : http://127.0.0.1:3000' }
Write-Host 'État des services : pnpm exec pm2 list (avec le même PM2_HOME).'
