$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$env:PM2_HOME = Join-Path (Get-Location) '.local/pm2'
node.exe node_modules/pm2/bin/pm2 install pm2-logrotate
if ($LASTEXITCODE -ne 0) { throw 'Installation de la rotation échouée.' }
node.exe node_modules/pm2/bin/pm2 set pm2-logrotate:max_size 10M
node.exe node_modules/pm2/bin/pm2 set pm2-logrotate:retain 7
node.exe node_modules/pm2/bin/pm2 set pm2-logrotate:compress true
