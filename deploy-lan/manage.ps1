<#
  ClipMill LAN deployment helper (Windows / Docker Desktop).

    .\manage.ps1 up         build (if needed) and start, then print the LAN URL
    .\manage.ps1 rebuild    rebuild the image and roll the new bundle into the volume
    .\manage.ps1 down       stop and remove the container (volumes are kept)
    .\manage.ps1 ps         container status
    .\manage.ps1 logs       follow container logs
    .\manage.ps1 cert       show the active certificate (SAN + validity)
    .\manage.ps1 purge      remove container AND persistent volumes (drops certs, bundle, accounts, statistics)
    .\manage.ps1 backup     copy the SQLite database into deploy-lan\backups
    .\manage.ps1 url        print the access URLs
#>
param(
  [ValidateSet("up", "rebuild", "down", "ps", "logs", "cert", "purge", "url", "backup")]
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
  Write-Host "  Local  : https://localhost:$port/" -ForegroundColor Green
  if ($ip) { Write-Host "  LAN    : https://${ip}:$port/  <- share this one" -ForegroundColor Green }
  Write-Host ""
  Write-Host "  Self-signed certificate: the browser shows a warning once, click" -ForegroundColor Yellow
  Write-Host "  'Advanced -> Proceed' (Chrome/Edge) or accept the exception (Firefox)." -ForegroundColor Yellow
  Write-Host "  HTTPS is required for video export (WebCodecs needs a secure context)." -ForegroundColor Yellow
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
    Write-Host "ClipMill stopped. Persistent volumes clipmill_web / clipmill_certs / clipmill_data kept."
  }
  "ps" { docker @compose ps; Show-Url }
  "logs" { docker @compose logs -f --tail 100 }
  "cert" {
    $san = Read-EnvValue "CLIPMILL_CERT_SAN" "(unset)"
    Write-Host "Configured SAN : $san"
    Write-Host "Server-side cert:"
    docker exec clipmill sh -c 'openssl x509 -in /etc/nginx/certs/clipmill.crt -noout -subject -dates -ext subjectAltName' 2>$null
  }
  "purge" {
    docker @compose down -v
    Write-Host "ClipMill removed together with volumes clipmill_web / clipmill_certs / clipmill_data (accounts and statistics)." -ForegroundColor Yellow
  }
  "backup" {
    $ts = Get-Date -Format "yyyyMMdd-HHmmss"
    $remote = "/data/backup-$ts.db"
    New-Item -ItemType Directory -Force "backups" | Out-Null
    docker @compose exec -T api node server/dist/cli.js backup $remote
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    docker cp "clipmill-api:${remote}" "backups/clipmill-$ts.db"
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    docker @compose exec -T api rm -f $remote | Out-Null
    Write-Host "Database backed up to deploy-lan\backups\clipmill-$ts.db" -ForegroundColor Green
    Write-Host "Back up /data/clipmill.secret too if you set no CLIPMILL_SECRET (needed to decrypt the LDAP bind password)." -ForegroundColor Yellow
  }
  "url" { Show-Url }
}
