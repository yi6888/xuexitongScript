$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$node = 'C:\Program Files\nodejs\node.exe'
if (-not (Test-Path $node)) { $node = Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe' }
if (-not (Test-Path $node)) { $node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source }
if (-not $node) { Write-Host 'Node.js not found. Install Node.js first.'; Read-Host 'Press Enter'; exit 1 }

function Test-Port([int]$port) {
  return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

# 1) watchdog (single instance lock inside watchdog.mjs)
$wd = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'watchdog\.mjs' }
if (-not $wd) {
  Start-Process -FilePath $node -ArgumentList 'tools\watchdog.mjs' -WorkingDirectory $root -WindowStyle Hidden
}

# 2) wait for bridge(37842) + deepseek(37841), up to 25s
for ($i = 0; $i -lt 50; $i++) {
  if ((Test-Port 37842) -and (Test-Port 37841)) { break }
  Start-Sleep -Milliseconds 500
}

# 3) still down -> start directly
if (-not (Test-Port 37842)) {
  Start-Process -FilePath $node -ArgumentList 'serve-script.mjs' -WorkingDirectory $root -WindowStyle Hidden
  Start-Sleep -Seconds 2
}
if (-not (Test-Port 37841)) {
  Start-Process -FilePath $node -ArgumentList 'deepseek-local.mjs' -WorkingDirectory (Join-Path $root 'deepseek-console') -WindowStyle Hidden
  Start-Sleep -Seconds 3
}

# 4) open the control panel
if (Test-Port 37842) {
  Start-Process 'http://127.0.0.1:37842/ui'
} else {
  Write-Host 'Bridge is not reachable on 37842. Start failed - check Node.js and try running as administrator.'
  Read-Host 'Press Enter'
}
