$ErrorActionPreference = 'Stop'
$launcher = Join-Path $PSScriptRoot 'start-local.ps1'
$existing = Get-ScheduledTask -TaskName 'SocialPlug-Local' -ErrorAction SilentlyContinue
if ($existing -and $existing.Actions.Arguments -like ('*' + $launcher + '*')) { Unregister-ScheduledTask -TaskName 'SocialPlug-Local' -Confirm:$false; Write-Host 'Démarrage automatique SocialPlug retiré.' }
elseif ($existing) { throw 'Cette tâche appartient à un autre dossier. Aucune modification.' }
