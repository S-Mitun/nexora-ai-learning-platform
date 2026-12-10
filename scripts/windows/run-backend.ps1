# Nexora Backend Runner
# Launches FastAPI backend on http://127.0.0.1:8000

$ErrorActionPreference = "Stop"

$repoRoot = Resolve-Path "$PSScriptRoot\..\.."
$backendDir = Join-Path $repoRoot "backend"
$pythonExe = if ($env:NEXORA_PYTHON) { $env:NEXORA_PYTHON } else { "D:\anaconda\envs\nexora-ai\python.exe" }

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "  NEXORA -- Starting FastAPI Backend Server       " -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan

if (-not (Test-Path $pythonExe)) {
    Write-Host "ERROR: Python interpreter not found at $pythonExe" -ForegroundColor Red
    Write-Host "Please ensure the Conda 'nexora-ai' environment is created." -ForegroundColor Yellow
    exit 1
}

if (-not (Test-Path $backendDir)) {
    Write-Host "ERROR: Backend directory not found at $backendDir" -ForegroundColor Red
    exit 1
}

Push-Location $backendDir
try {
    Write-Host "Starting Uvicorn server on http://127.0.0.1:8000 (reload enabled)..." -ForegroundColor Green
    Write-Host "Press Ctrl+C to stop the backend." -ForegroundColor Gray
    & $pythonExe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
} finally {
    Pop-Location
}
