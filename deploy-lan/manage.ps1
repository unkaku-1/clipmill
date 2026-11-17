<#
  ClipMill LAN deployment helper (Windows / Docker Desktop).

    .\manage.ps1 up         build (if needed) and start, then print the LAN URL
    .\manage.ps1 rebuild    rebuild the image and roll the new bundle into the volume
    .\manage.ps1 down       stop and remove the container (volume is kept)
    .\manage.ps1 ps         container status
    .\manage.ps1 logs       follow container logs
    .\manage.ps1 purge      remove container AND the persistent volume (bundle)
    .\manage.ps1 url        print the access URLs
#>
param(
  [ValidateSet("up", "rebuild", "down", "ps", "logs", "purge", "url")]
  [string]$Action = "up"
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$compose = @("compose")

function Read-EnvValue([string]$key, [string]$default) {
  if (-not (Test-Path ".env")) { return $default }
  $line = Get-Content ".env" | Where-Object { $_ -match "^\s*$([regex]::Escape($key))\s*=" } | Select-Object -Last 1
  if (-not $line) { return $default }
  return (($line -split "=", 2)[1]).Trim()
}

function Get-LanIp {
  $ip = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" -and $_.InterfaceAlias -notlike "*WSL*" } |
    Select-Object -First 1 -ExpandProperty IPAddress
  return $ip
}

$port = [int](Read-EnvValue "CLIPMILL_PORT" "9000")

function Show-Url {
  $ip = Get-LanIp
  Write-Host ""
  Write-Host "  Local  : http://localhost:$port/" -ForegroundColor Green
  if ($ip) { Write-Host "  LAN    : http://${ip}:$port/  <- share this one" -ForegroundColor Green }
  Write-Host ""
  Write-Host "  Plain HTTP: no certificate warning. Note that video export (WebCodecs)" -ForegroundColor Yellow
  Write-Host "  needs a secure context - see deploy-lan/README.md for the trade-off." -ForegroundColor Yellow
  Write-Host ""
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Write-Host "Docker not found. Install Docker Desktop first." -ForegroundColor Red
  exit 1
}

switch ($Action) {
  "up" {
    docker @compose up -d --build
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Start-Sleep -Seconds 3
    docker @compose ps
    Show-Url
  }
  "rebuild" {
    docker @compose up -d --build --force-recreate
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Start-Sleep -Seconds 3
    docker @compose ps
    Show-Url
  }
  "down" {
    docker @compose down
    Write-Host "ClipMill stopped. Persistent volume clipmill_web kept."
  }
  "ps" { docker @compose ps; Show-Url }
  "logs" { docker @compose logs -f --tail 100 }
  "purge" {
    docker @compose down -v
    Write-Host "ClipMill removed together with volume clipmill_web." -ForegroundColor Yellow
  }
  "url" { Show-Url }
}