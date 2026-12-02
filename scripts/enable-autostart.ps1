# Activation volontaire du lancement local à l’ouverture de session Windows.
$ErrorActionPreference = 'Stop'
$projectPath = Split-Path -Parent $PSScriptRoot
$taskName = 'SocialPlug-Local'
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
$launcher = Join-Path $PSScriptRoot 'start-local.ps1'
if ($existing -and $existing.Actions.Arguments -notlike ('*' + $launcher + '*')) { throw 'Une tâche du même nom appartient à un autre dossier. Aucune modification.' }
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $launcher + '"') -WorkingDirectory $projectPath
$trigger = New-ScheduledTaskTrigger -AtLogOn -User ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description ('SocialPlug local : ' + $projectPath) -Force | Out-Null
Write-Host 'Démarrage automatique SocialPlug activé pour ce compte Windows.'
