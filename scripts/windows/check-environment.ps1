# Nexora Windows Environment Checker
# Verifies all local system prerequisites for development

$ErrorActionPreference = "Continue"
$ScriptFailed = $false

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "  NEXORA -- Development Environment Validation    " -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan

# 1. Check Git
Write-Host "[1/5] Checking Git... " -NoNewline
try {
    $gitVer = git --version
    Write-Host "PASS ($gitVer)" -ForegroundColor Green
} catch {
    Write-Host "FAIL (Git not found in PATH)" -ForegroundColor Red
    $ScriptFailed = $true
}

# 2. Check Node.js and npm
Write-Host "[2/5] Checking Node.js and npm... " -NoNewline
try {
    $nodeVer = node --version
    $npmVer = npm --version
    Write-Host "PASS (Node: $nodeVer, npm: $npmVer)" -ForegroundColor Green
} catch {
    Write-Host "FAIL (Node.js or npm missing)" -ForegroundColor Red
    $ScriptFailed = $true
}

# 3. Check Python (nexora-ai environment)
Write-Host "[3/5] Checking Python (nexora-ai Conda environment)... " -NoNewline
$pythonExe = if ($env:NEXORA_PYTHON) { $env:NEXORA_PYTHON } else { "D:\anaconda\envs\nexora-ai\python.exe" }
if (Test-Path $pythonExe) {
    try {
        $pyVer = & $pythonExe --version
        Write-Host "PASS ($pyVer)" -ForegroundColor Green
    } catch {
        Write-Host "FAIL (Failed to execute $pythonExe)" -ForegroundColor Red
        $ScriptFailed = $true
    }
} else {
    Write-Host "FAIL (Target python interpreter not found at $pythonExe)" -ForegroundColor Red
    $ScriptFailed = $true
}

# 4. Check External Data Directory
$dataDir = if ($env:NEXORA_DATA_DIR) { $env:NEXORA_DATA_DIR } else { "D:\NexoraData" }
Write-Host "[4/5] Checking External Data Directory ($dataDir)... " -NoNewline
if (Test-Path $dataDir) {
    $subdirs = Get-ChildItem $dataDir -Directory | Measure-Object
    Write-Host "PASS (Found $($subdirs.Count) directories)" -ForegroundColor Green
} else {
    Write-Host "FAIL ($dataDir does not exist)" -ForegroundColor Red
    $ScriptFailed = $true
}

# 5. Check Conda Availability in PATH
Write-Host "[5/5] Checking Conda command in PowerShell... " -NoNewline
try {
    $condaVer = conda --version 2>$null
    if ($condaVer) {
        Write-Host "PASS ($condaVer)" -ForegroundColor Green
    } else {
        Write-Host "WARNING (conda command not active in current session - run conda init powershell)" -ForegroundColor Yellow
    }
} catch {
    Write-Host "WARNING (conda command not in PATH - use D:\anaconda\envs\nexora-ai\python.exe directly)" -ForegroundColor Yellow
}

Write-Host "--------------------------------------------------" -ForegroundColor Cyan
if ($ScriptFailed) {
    Write-Host "PREFLIGHT FAILED: Please fix the reported errors above." -ForegroundColor Red
    exit 1
} else {
    Write-Host "PREFLIGHT PASSED: Environment is ready for Nexora development." -ForegroundColor Green
    exit 0
}
