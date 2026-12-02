$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$env:PM2_HOME = Join-Path (Get-Location) '.local/pm2'
node.exe node_modules/pm2/bin/pm2 delete ecosystem.config.cjs
