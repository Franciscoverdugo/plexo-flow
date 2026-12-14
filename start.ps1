# Starts LeanFlow for local use.
#
#   .\start.ps1          start backend + frontend
#   .\start.ps1 -Stop    stop them again
#
# Backend  -> http://localhost:8095   (Django, API only)
# Frontend -> http://localhost:5175   (Vite, this is the one you open)
#
# Only this project's processes are touched: other projects' servers keep running.

param(
    [switch]$Stop
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$logDir = Join-Path $root "logs"
$backendPort = 8095
$frontendPort = 5175

function Get-OwnBackend {
    Get-CimInstance Win32_Process -Filter "Name='python.exe'" |
        Where-Object { $_.CommandLine -like "*manage.py runserver*:$backendPort*" }
}

function Get-OwnFrontend {
    $fe = Join-Path $root "frontend"
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
        Where-Object { $_.CommandLine -like "*vite*" -and $_.CommandLine -like "*$fe*" }
}

function Stop-Own {
    $n = 0
    foreach ($p in @(Get-OwnBackend) + @(Get-OwnFrontend)) {
        try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop; $n++ } catch { }
    }
    return $n
}

if ($Stop) {
    Write-Host "Stopped $(Stop-Own) LeanFlow process(es)." -ForegroundColor Yellow
    return
}

New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$stale = Stop-Own
if ($stale -gt 0) { Write-Host "Stopped $stale old LeanFlow process(es) first." -ForegroundColor Yellow; Start-Sleep -Seconds 2 }

$python = Join-Path $root ".venv\Scripts\python.exe"
if (-not (Test-Path -LiteralPath $python)) {
    throw "No virtualenv at $python. Run: py -3 -m venv .venv; .venv\Scripts\pip install -r backend\requirements\base.txt"
}

# --- Migrations: apply before serving, not after a page fails ---------------------------
Write-Host "Checking migrations..." -ForegroundColor Cyan
Push-Location (Join-Path $root "backend")
$pending = & $python manage.py showmigrations --plan 2>&1 | Select-String "^\[ \]"
if ($pending) {
    Write-Host "  Applying $($pending.Count) migration(s)..." -ForegroundColor Yellow
    & $python manage.py migrate
} else {
    Write-Host "  Up to date." -ForegroundColor Green
}
Pop-Location

# --- Backend --------------------------------------------------------------------------
Write-Host "Starting backend on $backendPort..." -ForegroundColor Cyan
$beLog = Join-Path $logDir "backend.out.log"
Start-Process -FilePath $python `
    -ArgumentList "manage.py", "runserver", "127.0.0.1:$backendPort" `
    -WorkingDirectory (Join-Path $root "backend") `
    -RedirectStandardOutput $beLog -RedirectStandardError "$beLog.err" -WindowStyle Hidden

# --- Frontend -------------------------------------------------------------------------
Write-Host "Starting frontend on $frontendPort..." -ForegroundColor Cyan
$feLog = Join-Path $logDir "frontend.out.log"
$npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npmCmd) { $npmCmd = Get-Command npm -ErrorAction Stop }
Start-Process -FilePath $npmCmd.Source -ArgumentList "run", "dev" `
    -WorkingDirectory (Join-Path $root "frontend") `
    -RedirectStandardOutput $feLog -RedirectStandardError "$feLog.err" -WindowStyle Hidden

# --- Wait and verify --------------------------------------------------------------------
Write-Host "Waiting for both to answer..." -ForegroundColor Cyan
$backendOk = $false; $frontendOk = $false
foreach ($i in 1..40) {
    Start-Sleep -Seconds 1
    if (-not $backendOk) {
        try { if ((Invoke-WebRequest "http://127.0.0.1:$backendPort/api/v1/health/" -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200) { $backendOk = $true } } catch { }
    }
    if (-not $frontendOk) {
        try { if ((Invoke-WebRequest "http://localhost:$frontendPort/" -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200) { $frontendOk = $true } } catch { }
    }
    if ($backendOk -and $frontendOk) { break }
}
if ($backendOk) { Write-Host "  Backend OK" -ForegroundColor Green } else { Write-Host "  Backend did not answer. See $beLog.err" -ForegroundColor Red }
if ($frontendOk) { Write-Host "  Frontend OK" -ForegroundColor Green } else { Write-Host "  Frontend did not answer. See $feLog.err" -ForegroundColor Red }
if ($backendOk -and $frontendOk) {
    Write-Host ""
    Write-Host "Open http://localhost:$frontendPort" -ForegroundColor Green
}
