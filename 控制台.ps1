$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$node = 'C:\Program Files\nodejs\node.exe'
if (-not (Test-Path $node)) {
  $node = Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
}
if (-not (Test-Path $node)) {
  $node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
}

$listen = Get-NetTCPConnection -LocalPort 37842 -State Listen -ErrorAction SilentlyContinue
if (-not $listen -and $node) {
  Start-Process -FilePath $node -ArgumentList 'tools\watchdog.mjs' -WorkingDirectory $root -WindowStyle Hidden
  Start-Sleep -Seconds 3
}

Start-Process 'http://127.0.0.1:37842/ui'
