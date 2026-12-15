<#
  Build Hchimao Studio V2.0.0 Windows executable (.exe) via PyInstaller.
  Usage:
      powershell -ExecutionPolicy Bypass -File build_exe.ps1
      powershell -ExecutionPolicy Bypass -File build_exe.ps1 -OneFile
      powershell -ExecutionPolicy Bypass -File build_exe.ps1 -BundleModel
#>
param(
    [switch]$OneFile,
    [switch]$BundleModel,
    [switch]$ZipRelease
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$py = Join-Path $root ".venv\Scripts\python.exe"
if (-not (Test-Path $py)) {
    throw "Missing .venv\Scripts\python.exe. Run setup.ps1 first."
}

Write-Host "== 1/5 Check PyInstaller ==" -ForegroundColor Cyan
& $py -m PyInstaller --version *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Installing pyinstaller into .venv..."
    & $py -m pip install pyinstaller
    if ($LASTEXITCODE -ne 0) { throw "Failed to install pyinstaller" }
}

Write-Host "== 2/5 Generate icon & version metadata ==" -ForegroundColor Cyan
$icon = Join-Path $root "assets\icon.ico"
if (-not (Test-Path $icon)) {
    & $py (Join-Path $root "tools\make_icon.py")
    if ($LASTEXITCODE -ne 0) { throw "Icon generation failed" }
}

New-Item -ItemType Directory -Force -Path (Join-Path $root "build") | Out-Null
$verFile = Join-Path $root "build\version_info.txt"
$verContent = @'
VSVersionInfo(
  ffi=FixedFileInfo(
    filevers=(2, 0, 0, 0),
    prodvers=(2, 0, 0, 0),
    mask=0x3f,
    flags=0x0,
    OS=0x40004,
    fileType=0x1,
    subtype=0x0,
    date=(0, 0)
  ),
  kids=[
    StringFileInfo([
      StringTable(
        '040904B0',
        [
          StringStruct('CompanyName', 'Hchime-AI'),
          StringStruct('FileDescription', 'Hchimao Studio - Local AI Auto Censor & Media Workbench'),
          StringStruct('FileVersion', '2.0.0.0'),
          StringStruct('InternalName', 'HchimaoStudio'),
          StringStruct('LegalCopyright', 'AGPL-3.0-or-later - Hchime-AI'),
          StringStruct('OriginalFilename', 'HchimaoStudio.exe'),
          StringStruct('ProductName', 'Hchimao Studio'),
          StringStruct('ProductVersion', '2.0.0.0')
        ]
      )
    ]),
    VarFileInfo([VarStruct('Translation', [1033, 1200])])
  ]
)
'@
[System.IO.File]::WriteAllText($verFile, $verContent, [System.Text.UTF8Encoding]::new($false))

Write-Host "== 3/5 Build executable via PyInstaller ==" -ForegroundColor Cyan
$distApp = Join-Path $root "dist\HchimaoStudio"
if (Test-Path $distApp) { Remove-Item $distApp -Recurse -Force }

$pyiArgs = @(
    "-m", "PyInstaller",
    "--noconfirm",
    "--clean",
    "--name", "HchimaoStudio",
    "--paths", (Join-Path $root "app"),
    "--icon", $icon,
    "--version-file", $verFile,
    "--collect-data", "imageio_ffmpeg",
    "--collect-binaries", "onnxruntime",
    "--hidden-import", "app_paths",
    "--hidden-import", "censor_core",
    "--hidden-import", "media_core",
    "--hidden-import", "yolo_world",
    "--hidden-import", "tokenizers"
)
if ($OneFile) {
    $pyiArgs += "--onefile"
} else {
    $pyiArgs += "--onedir"
}
$pyiArgs += (Join-Path $root "app\webui.py")

& $py @pyiArgs
if ($LASTEXITCODE -ne 0) { throw "PyInstaller build failed" }

Write-Host "== 4/5 Copy license & runtime docs ==" -ForegroundColor Cyan
$targetDir = if ($OneFile) { Join-Path $root "dist" } else { $distApp }
foreach ($doc in @("LICENSE", "THIRD_PARTY.md", "README.md", "NOTICE-许可边界.md")) {
    $src = Join-Path $root $doc
    if (Test-Path $src) {
        Copy-Item $src (Join-Path $targetDir $doc) -Force
    }
}

$localModel = Join-Path $root "models\640m.onnx"
if ($BundleModel -and (Test-Path $localModel)) {
    $dstModels = Join-Path $targetDir "models"
    New-Item -ItemType Directory -Force -Path $dstModels | Out-Null
    Copy-Item $localModel (Join-Path $dstModels "640m.onnx") -Force
    Write-Host "  Bundled models\640m.onnx into $dstModels"
}

Write-Host "== 5/5 Package release zip (optional) ==" -ForegroundColor Cyan
if ($ZipRelease -and (-not $OneFile)) {
    $zipPath = Join-Path $root "dist\HchimaoStudio-V2.0.0-win64.zip"
    if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
    Compress-Archive -Path "$distApp\*" -DestinationPath $zipPath
    Write-Host "  Created $zipPath" -ForegroundColor Green
}

$exePath = if ($OneFile) { Join-Path $root "dist\HchimaoStudio.exe" } else { Join-Path $distApp "HchimaoStudio.exe" }
Write-Host "Build succeeded: $exePath" -ForegroundColor Green
