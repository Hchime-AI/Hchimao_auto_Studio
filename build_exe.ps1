# Build both Windows executables sharing one _internal runtime:
#   - Hchimao Studio.exe     (native desktop UI via pywebview)
#   - Hchimao Studio web.exe (local server + default browser WebUI)
param(
    [switch]$SkipSetup,
    [switch]$BundleModel,
    [switch]$ZipRelease,
    [string]$OutDir = "."
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$Py = if (Test-Path ".venv\Scripts\python.exe") {
    (Resolve-Path ".venv\Scripts\python.exe").Path
} else {
    (Get-Command python -ErrorAction Stop).Source
}

if (-not $SkipSetup) {
    & $Py -m pip install --upgrade pyinstaller --quiet
}

if (Test-Path "tools\make_icon.py") {
    & $Py "tools\make_icon.py"
}

$TargetDir = [System.IO.Path]::GetFullPath((Join-Path $Root $OutDir))
New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null

$WorkRoot = Join-Path $env:TEMP ("hchimao_pyi_" + [guid]::NewGuid().ToString("N").Substring(0, 8))
$WorkBuild = Join-Path $WorkRoot "build"
$WorkDist = Join-Path $WorkRoot "dist"
New-Item -ItemType Directory -Path $WorkBuild -Force | Out-Null
New-Item -ItemType Directory -Path $WorkDist -Force | Out-Null

$SpecPath = Join-Path $WorkRoot "HchimaoStudioDual.spec"
$ExtraModelData = if ($BundleModel -and (Test-Path "models\640m.onnx")) {
    "datas.append((r'$Root\models\640m.onnx', 'models'))"
} else {
    ""
}

$SpecContent = @"
# -*- mode: python ; coding: utf-8 -*-
from PyInstaller.utils.hooks import collect_data_files, collect_dynamic_libs

datas = [(r'$Root\app\static', r'app\static')]
datas += collect_data_files('imageio_ffmpeg')
datas += collect_data_files('webview')
$ExtraModelData
binaries = collect_dynamic_libs('onnxruntime')

hiddenimports = [
    'app_paths', 'censor_core', 'media_core', 'yolo_world',
    'auth', 'workspace', 'vision_api', 'native_dialogs',
    'media_jobs', 'desktop', 'server', 'webui', 'web_launcher',
    'tokenizers', 'webview', 'tkinter', 'tkinter.filedialog',
]

a_native = Analysis(
    [r'$Root\app\webui.py'],
    pathex=[r'$Root\app'],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    noarchive=False,
)
a_web = Analysis(
    [r'$Root\app\web_launcher.py'],
    pathex=[r'$Root\app'],
    binaries=[],
    datas=[],
    hiddenimports=hiddenimports,
    noarchive=False,
)

pyz_native = PYZ(a_native.pure)
pyz_web = PYZ(a_web.pure)

exe_native = EXE(
    pyz_native,
    a_native.scripts,
    [],
    exclude_binaries=True,
    name='Hchimao Studio',
    icon=r'$Root\assets\icon.ico',
    console=False,
    disable_windowed_traceback=False,
)
exe_web = EXE(
    pyz_web,
    a_web.scripts,
    [],
    exclude_binaries=True,
    name='Hchimao Studio web',
    icon=r'$Root\assets\icon.ico',
    console=True,
    disable_windowed_traceback=False,
)

coll = COLLECT(
    exe_native,
    exe_web,
    a_native.binaries,
    a_native.datas,
    strip=False,
    upx=False,
    name='bundle_out',
    contents_directory='_internal',
)
"@

Set-Content -Path $SpecPath -Value $SpecContent -Encoding UTF8

try {
    & $Py -m PyInstaller --noconfirm --clean --distpath $WorkDist --workpath $WorkBuild $SpecPath
    if ($LASTEXITCODE -ne 0) { throw "PyInstaller build failed" }

    $BundleOut = Join-Path $WorkDist "bundle_out"
    $InternalDst = Join-Path $TargetDir "_internal"
    if (Test-Path -LiteralPath $InternalDst) {
        & attrib -h -r "$InternalDst" 2>$null
        Remove-Item -LiteralPath $InternalDst -Recurse -Force
    }
    Move-Item -LiteralPath (Join-Path $BundleOut "_internal") -Destination $InternalDst -Force
    foreach ($exeName in @("Hchimao Studio.exe", "Hchimao Studio web.exe")) {
        $dstExe = Join-Path $TargetDir $exeName
        if (Test-Path -LiteralPath $dstExe) { Remove-Item -LiteralPath $dstExe -Force }
        Move-Item -LiteralPath (Join-Path $BundleOut $exeName) -Destination $dstExe -Force
    }

    if ($TargetDir -ne $Root) {
        foreach ($doc in @("README.md", "LICENSE", "THIRD_PARTY.md")) {
            $srcDoc = Join-Path $Root $doc
            if (Test-Path $srcDoc) { Copy-Item $srcDoc (Join-Path $TargetDir $doc) -Force }
        }
    }

    if ($ZipRelease) {
        $DistDir = Join-Path $Root "dist"
        New-Item -ItemType Directory -Path $DistDir -Force | Out-Null
        $ZipPath = Join-Path $DistDir "HchimaoStudio-V3.0.0-win64.zip"
        Compress-Archive -Path @(
            (Join-Path $TargetDir "Hchimao Studio.exe"),
            (Join-Path $TargetDir "Hchimao Studio web.exe"),
            $InternalDst,
            (Join-Path $Root "README.md"),
            (Join-Path $Root "LICENSE")
        ) -DestinationPath $ZipPath -Force
        Write-Host "Release archive -> $ZipPath"
    }
} finally {
    Remove-Item -LiteralPath $WorkRoot -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host "Build complete ->"
Write-Host "  $(Join-Path $TargetDir 'Hchimao Studio.exe')"
Write-Host "  $(Join-Path $TargetDir 'Hchimao Studio web.exe')"
