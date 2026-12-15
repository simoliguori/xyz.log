# Build the RELEASE Windows widget and update the installed copy in one step.
#
# Usage:
#   ./build-install.ps1            build release exe + update the installed app + relaunch
#   ./build-install.ps1 -Installer build a full NSIS installer and run it instead
#   ./build-install.ps1 -NoBuild   skip the build, just reinstall the last release exe
#
# Why this exists: `npm run tauri dev` runs the DEBUG exe, which loads the Vite
# dev server at http://localhost:5177. Use dev only while coding. This script
# produces the self-contained RELEASE exe (frontend embedded) that works with no
# dev server, and drops it into %LOCALAPPDATA%\xyz.log where Windows autostart
# expects it — so the app keeps working after every reboot.
#
# Note: the default path builds with `--no-bundle` (just the exe). The full
# `tauri build` also makes an NSIS installer and tries to sign updater artifacts,
# which fails locally because the private key isn't on this machine — so we skip
# bundling unless -Installer is passed (for a real release, set TAURI_SIGNING_PRIVATE_KEY).
param([switch]$NoBuild, [switch]$Installer)

$ErrorActionPreference = "Stop"
$here       = Split-Path -Parent $MyInvocation.MyCommand.Path
$relExe     = Join-Path $here "src-tauri\target\release\xyzlog-widget.exe"
$installDir = Join-Path $env:LOCALAPPDATA "xyz.log"
$installExe = Join-Path $installDir "xyzlog-widget.exe"
$bundleDir  = Join-Path $here "src-tauri\target\release\bundle\nsis"

$buildStart = Get-Date
if (-not $NoBuild) {
    Push-Location $here
    try {
        if ($Installer) {
            Write-Host "== Building release + NSIS installer ==" -ForegroundColor Cyan
            npm run tauri build
        } else {
            Write-Host "== Building release exe (no bundle) ==" -ForegroundColor Cyan
            npm run tauri build -- --no-bundle
        }
    } finally { Pop-Location }
    # Don't trust the exit code alone: a benign updater-signing error makes
    # `tauri build` exit non-zero even when the exe built fine. Instead, require
    # the artifact we need to exist AND be freshly written by this run.
}

Write-Host "== Closing the running widget (if any) ==" -ForegroundColor Cyan
Get-Process xyzlog-widget -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 400

if ($Installer) {
    $setup = Get-ChildItem $bundleDir -Filter "*-setup.exe" -ErrorAction SilentlyContinue |
             Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $setup) { throw "No NSIS installer found in $bundleDir. Did the build fail? Check the log above." }
    if (-not $NoBuild -and $setup.LastWriteTime -lt $buildStart) { throw "Installer is stale - the build likely failed. Check the log above." }
    Write-Host "== Running installer: $($setup.Name) ==" -ForegroundColor Cyan
    Start-Process -FilePath $setup.FullName -Wait
} else {
    if (-not (Test-Path $relExe)) { throw "Release exe not found at $relExe. Did the build fail? Check the log above." }
    if (-not $NoBuild -and (Get-Item $relExe).LastWriteTime -lt $buildStart) { throw "Release exe is stale - the build likely failed. Check the log above." }
    if (-not (Test-Path $installDir)) {
        Write-Host "Install dir not found - run once with -Installer to do a first install." -ForegroundColor Yellow
        throw "Not installed yet."
    }
    Write-Host "== Updating installed app ==" -ForegroundColor Cyan
    Copy-Item $relExe $installExe -Force
}

Write-Host "== Launching ==" -ForegroundColor Cyan
Start-Process -FilePath $installExe
Write-Host "Done. The installed release app re-registers Windows autostart on launch." -ForegroundColor Green
