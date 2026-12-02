param([Parameter(Mandatory=$true)][string]$ZipPath)
$ErrorActionPreference = 'Stop'
$projectPath = Split-Path -Parent $PSScriptRoot
$archivePath = (Resolve-Path -LiteralPath $ZipPath).Path
$tlsPath = Join-Path $projectPath '.local/tls'
$temporaryPath = Join-Path $projectPath ('.local/certificate-import-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tlsPath -Force | Out-Null
$accountSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $tlsPath /inheritance:r /grant:r ('*' + $accountSid + ':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Protection du dossier TLS impossible.' }
New-Item -ItemType Directory -Path $temporaryPath | Out-Null
& icacls.exe $temporaryPath /inheritance:r /grant:r ('*' + $accountSid + ':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Protection du dossier temporaire impossible.' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
try {
    $archive = [IO.Compression.ZipFile]::OpenRead($archivePath)
    try {
        foreach ($entry in $archive.Entries) {
            if ($entry.Name -notlike '*.pem') { continue }
            if ($entry.Length -gt 131072) { throw 'Fichier PEM trop volumineux.' }
            # Extraction par nom simple seulement : aucun chemin du ZIP n'est utilisé.
            $destination = Join-Path $temporaryPath ([IO.Path]::GetFileName($entry.FullName))
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $destination, $false)
        }
    } finally { $archive.Dispose() }
    & node.exe (Join-Path $PSScriptRoot 'import-local-certificate.cjs') $temporaryPath
    if ($LASTEXITCODE -ne 0) { throw 'Import du certificat refusé.' }
} finally {
    # Cible créée ci-dessus, contrôlée avant le nettoyage récursif.
    $resolvedTemporary = [IO.Path]::GetFullPath($temporaryPath)
    $expectedPrefix = [IO.Path]::GetFullPath((Join-Path $projectPath '.local/certificate-import-'))
    if (-not $resolvedTemporary.StartsWith($expectedPrefix, [StringComparison]::OrdinalIgnoreCase)) { throw 'Nettoyage refusé.' }
    Remove-Item -LiteralPath $resolvedTemporary -Recurse -Force
}
Write-Host 'Certificat local importé. Le proxy relit le certificat chaque jour et à son redémarrage.'
