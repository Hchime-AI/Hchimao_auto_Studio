# Hchimao Studio - Local Python virtual environment setup
param(
    [switch]$Force,
    [string]$Python = "py"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$venv  = Join-Path $root ".venv"
$pyExe = Join-Path $venv "Scripts\python.exe"
$req   = Join-Path $root "requirements.txt"

Write-Host "== 1/3 Checking Python 3.11" -ForegroundColor Cyan
& $Python -3.11 -V
if ($LASTEXITCODE -ne 0) { Write-Host "Python 3.11 not found; pass -Python <path> if needed." -ForegroundColor Yellow }

Write-Host "== 2/3 Preparing virtual environment" -ForegroundColor Cyan
if ((Test-Path $pyExe) -and (-not $Force)) {
    Write-Host "  Reusing existing $venv (use -Force to recreate)"
} else {
    if (Test-Path $venv) { Remove-Item $venv -Recurse -Force }
    & $Python -3.11 -m venv $venv
}

Write-Host "== 3/3 Installing dependencies" -ForegroundColor Cyan
& $pyExe -m pip install --upgrade pip --quiet
& $pyExe -m pip install -r $req

Write-Host "== Verifying imports" -ForegroundColor Cyan
& $pyExe -c "import numpy, onnxruntime, cv2, PIL; print('numpy', numpy.__version__); print('onnxruntime', onnxruntime.__version__); print('opencv', cv2.__version__)"
if (Test-Path (Join-Path $root "app\selftest.py")) {
    & $pyExe (Join-Path $root "app\selftest.py") --quick
}

Write-Host "Done. Launch Hchimao Studio.exe or Hchimao Studio web.exe." -ForegroundColor Green
