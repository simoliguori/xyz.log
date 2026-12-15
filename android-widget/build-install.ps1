# Build the debug APK, install it on the connected phone, and launch it.
# Usage:  ./build-install.ps1            (build + install + launch)
#         ./build-install.ps1 -NoBuild  (skip the Gradle build, just install the last APK)
#         ./build-install.ps1 -Logs     (also stream crash logs after launch)
param([switch]$NoBuild, [switch]$Logs)

$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$adb  = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
$apk  = Join-Path $here "app\build\outputs\apk\debug\app-debug.apk"
$pkg  = "dev.simol.xyzlog"

if (-not (Test-Path $adb)) { throw "adb not found at $adb - check your Android SDK location." }

if (-not $NoBuild) {
    # The full app hosts the same web UI as the Windows widget. Build it and copy
    # the bundle into the app assets so the WebView serves the current version.
    Write-Host "== Building the shared web UI ==" -ForegroundColor Cyan
    $web = Join-Path $here "..\apps\windows-widget"
    Push-Location $web
    try { & "npm.cmd" run build }
    finally { Pop-Location }
    if ($LASTEXITCODE -ne 0) { throw "Web UI build failed." }
    $webui = Join-Path $here "app\src\main\assets\webui"
    if (Test-Path $webui) { Remove-Item -Recurse -Force $webui }
    New-Item -ItemType Directory -Force -Path $webui | Out-Null
    Copy-Item -Path (Join-Path $web "dist\*") -Destination $webui -Recurse -Force

    Write-Host "== Building debug APK ==" -ForegroundColor Cyan
    $env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
    # Run Gradle from the module root so it finds settings.gradle.kts regardless
    # of the caller's current directory.
    Push-Location $here
    try { & (Join-Path $here "gradlew.bat") :app:assembleDebug }
    finally { Pop-Location }
    if ($LASTEXITCODE -ne 0) { throw "Gradle build failed." }
}

Write-Host "== Waiting for a phone (USB debugging authorized) ==" -ForegroundColor Cyan
$dev = (& $adb devices) -split "`n" | Where-Object { $_ -match "\tdevice$" }
if (-not $dev) {
    Write-Host "No authorized device. Plug in the phone, enable USB debugging, tap Allow, then rerun." -ForegroundColor Yellow
    exit 1
}

Write-Host "== Installing ==" -ForegroundColor Cyan
& $adb install -r -g "$apk"

Write-Host "== Launching ==" -ForegroundColor Cyan
& $adb shell am start -n "$pkg/.MainActivity" | Out-Null
Write-Host "Done. Open the app on your phone." -ForegroundColor Green

if ($Logs) {
    Write-Host "== Crash log (Ctrl+C to stop) ==" -ForegroundColor Cyan
    & $adb logcat "*:S" "AndroidRuntime:E" "$pkg`:V"
}
