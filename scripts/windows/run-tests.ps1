# Nexora Test Suite Runner
# Runs both backend (pytest) and frontend (Vitest / typecheck / lint) verification

$ErrorActionPreference = "Continue"

$repoRoot = Resolve-Path "$PSScriptRoot\..\.."
$backendDir = Join-Path $repoRoot "backend"
$frontendDir = Join-Path $repoRoot "frontend"
$pythonExe = if ($env:NEXORA_PYTHON) { $env:NEXORA_PYTHON } else { "D:\anaconda\envs\nexora-ai\python.exe" }
$AllPassed = $true

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "  NEXORA -- Full-Stack Test Suite Execution       " -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan

# 1. Backend Linting
Write-Host "`n[1/5] Running Backend Ruff linter..." -ForegroundColor Yellow
if (Test-Path $backendDir) {
    Push-Location $backendDir
    & $pythonExe -m ruff check .
    if ($LASTEXITCODE -ne 0) { $AllPassed = $false; Write-Host "Backend linting failed." -ForegroundColor Red }
    Pop-Location
}

# 2. Backend Unit Tests
Write-Host "`n[2/5] Running Backend pytest suite..." -ForegroundColor Yellow
if (Test-Path $backendDir) {
    Push-Location $backendDir
    & $pythonExe -m pytest -v
    if ($LASTEXITCODE -ne 0) { $AllPassed = $false; Write-Host "Backend pytest failed." -ForegroundColor Red }
    Pop-Location
}

# 3. Frontend Type Check
Write-Host "`n[3/5] Running Frontend TypeScript typecheck..." -ForegroundColor Yellow
if (Test-Path $frontendDir) {
    Push-Location $frontendDir
    npm run typecheck
    if ($LASTEXITCODE -ne 0) { $AllPassed = $false; Write-Host "Frontend typecheck failed." -ForegroundColor Red }
    Pop-Location
}

# 4. Frontend Lint
Write-Host "`n[4/5] Running Frontend ESLint..." -ForegroundColor Yellow
if (Test-Path $frontendDir) {
    Push-Location $frontendDir
    npm run lint
    if ($LASTEXITCODE -ne 0) { $AllPassed = $false; Write-Host "Frontend lint failed." -ForegroundColor Red }
    Pop-Location
}

# 5. Frontend Unit Tests
Write-Host "`n[5/5] Running Frontend Vitest suite..." -ForegroundColor Yellow
if (Test-Path $frontendDir) {
    Push-Location $frontendDir
    npm run test -- --run
    if ($LASTEXITCODE -ne 0) { $AllPassed = $false; Write-Host "Frontend Vitest failed." -ForegroundColor Red }
    Pop-Location
}

Write-Host "`n--------------------------------------------------" -ForegroundColor Cyan
if ($AllPassed) {
    Write-Host "ALL TEST SUITES PASSED." -ForegroundColor Green
    exit 0
} else {
    Write-Host "TEST EXECUTION FAILED: One or more suites returned non-zero exit codes." -ForegroundColor Red
    exit 1
}
