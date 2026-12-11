# Registers a Windows scheduled task that starts the connector when you sign in,
# hidden in the background, and restarts it if it crashes.
# Run once:  powershell -ExecutionPolicy Bypass -File windows\install-autostart.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node).Source
$action = New-ScheduledTaskAction -Execute $node -Argument "--env-file=.env dist\http.js" -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName "iCloud Mail MCP" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName "iCloud Mail MCP"
Write-Host "Installed and started. Check: http://127.0.0.1:8787/health"
Write-Host "Remove later with: Unregister-ScheduledTask -TaskName 'iCloud Mail MCP'"
