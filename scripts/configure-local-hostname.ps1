# Seule l'association locale de ce sous-domaine est modifiée. Aucun DNS public.
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$hostnameValue = 'socialplug.fleetoradz.com'
$projectPath = Split-Path -Parent $PSScriptRoot
$hostsPath = Join-Path $env:SystemRoot 'System32/drivers/etc/hosts'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Ouvrir PowerShell en administrateur puis exécuter ce script. Seule la ligne SocialPlug du fichier hosts est concernée.'
}
$original = [IO.File]::ReadAllBytes($hostsPath)
$text = [Text.Encoding]::UTF8.GetString($original)
$managedLine = '127.0.0.1 socialplug.fleetoradz.com # SocialPlug local HTTPS'
$managedPattern = '(?m)^' + [regex]::Escape($managedLine) + '\r?\n?'
if ($Remove) {
    if ($text -match $managedPattern) {
        $updated = [regex]::Replace($text, $managedPattern, '')
        [IO.File]::WriteAllText($hostsPath, $updated, (New-Object Text.UTF8Encoding($false)))
    }
} else {
    $present = $false
    foreach ($line in ($text -split '\r?\n')) {
        $tokens = (($line -split '#', 2)[0].Trim() -split '\s+')
        if ($tokens.Count -gt 1 -and $tokens[1..($tokens.Count-1)] -contains $hostnameValue) {
            if ($tokens[0] -ne '127.0.0.1') { throw 'Ce sous-domaine possède déjà une autre association locale. Aucune modification.' }
            $present = $true
        }
    }
    if (-not $present) {
        $backupPath = Join-Path $projectPath ('.local/hosts-before-socialplug-' + [guid]::NewGuid().ToString('N') + '.bak')
        [IO.File]::WriteAllBytes($backupPath, $original)
        $prefix = if ($original.Length -gt 0 -and $original[-1] -notin @(10,13)) { "`r`n" } else { '' }
        $addition = [Text.Encoding]::ASCII.GetBytes($prefix + $managedLine + "`r`n")
        $stream = [IO.File]::Open($hostsPath, [IO.FileMode]::Append, [IO.FileAccess]::Write, [IO.FileShare]::Read)
        try { $stream.Write($addition, 0, $addition.Length) } finally { $stream.Dispose() }
    }
}
Clear-DnsClientCache
Write-Host 'Association locale SocialPlug mise à jour. DNS Porkbun et site FleetOra inchangés.'
