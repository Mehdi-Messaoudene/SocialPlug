param([Parameter(Mandatory=$true)][string]$ZipPath)
$ErrorActionPreference = 'Stop'
$projectPath = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectPath
& (Join-Path $PSScriptRoot 'import-local-certificate.ps1') -ZipPath $ZipPath
if (-not $?) { throw 'Import HTTPS interrompu.' }
$hostsScript = Join-Path $PSScriptRoot 'configure-local-hostname.ps1'
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    & $hostsScript
} else {
    Write-Host 'Windows demande une autorisation pour ajouter uniquement socialplug.fleetoradz.com au fichier hosts.'
    $helper = Start-Process -FilePath 'powershell.exe' -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -File "' + $hostsScript + '"') -Verb RunAs -WindowStyle Hidden -PassThru -Wait
    if ($helper.ExitCode -ne 0) { throw 'Association locale non activée. Le serveur actuel reste disponible.' }
}
$addresses = [Net.Dns]::GetHostAddresses('socialplug.fleetoradz.com')
if (-not ($addresses | Where-Object { [Net.IPAddress]::IsLoopback($_) })) { throw 'Le nom local ne pointe pas sur ce PC.' }
$networkPath = Join-Path $projectPath '.local/network.json'
$networkSettings = @{mode='local-https'; hostname='socialplug.fleetoradz.com'}
if (Test-Path -LiteralPath $networkPath) {
    $previousSettings = Get-Content -LiteralPath $networkPath -Raw | ConvertFrom-Json
    if ($null -ne $previousSettings.upstreamPort) { $networkSettings.upstreamPort = $previousSettings.upstreamPort }
}
$settings = $networkSettings | ConvertTo-Json -Compress
[IO.File]::WriteAllText($networkPath, $settings, (New-Object Text.UTF8Encoding($false)))
& (Join-Path $PSScriptRoot 'start-local.ps1')
if (-not $?) { throw 'Vérifier le démarrage des services.' }
Write-Host 'Adresse locale : https://socialplug.fleetoradz.com'
