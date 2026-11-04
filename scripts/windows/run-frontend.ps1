# Nexora Frontend Runner
# Launches Vite frontend dev server on http://localhost:5173

$ErrorActionPreference = "Stop"

$repoRoot = Resolve-Path "$PSScriptRoot\..\.."
$frontendDir = Join-Path $repoRoot "frontend"

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "  NEXORA -- Starting Vite React Frontend          " -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan

if (-not (Test-Path $frontendDir)) {
    Write-Host "ERROR: Frontend directory not found at $frontendDir" -ForegroundColor Red
    exit 1
}

$nodeModules = Join-Path $frontendDir "node_modules"
if (-not (Test-Path $nodeModules)) {
    Write-Host "Dependencies not found in frontend. Running npm install..." -ForegroundColor Yellow
    Push-Location $frontendDir
    try {
        npm install
    } finally {
        Pop-Location
    }
}

Push-Location $frontendDir
try {
    Write-Host "Starting Vite server on http://localhost:5173..." -ForegroundColor Green
    Write-Host "Press Ctrl+C to stop the frontend." -ForegroundColor Gray
    npm run dev
} finally {
    Pop-Location
}
