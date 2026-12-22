# ==============================================================================
# Generador Automático de APK Android - Hospital Regional Rezola
# 1. Detecta automáticamente la IP Wi-Fi de esta PC para embeberla en el APK
# 2. Compila frontend (Vite) -> sincroniza Capacitor -> compila APK con Gradle
# ==============================================================================
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$frontendDir = Join-Path $root "frontend"
$androidDir = Join-Path $frontendDir "android"

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "   [REZOLA] COMPILANDO APK ANDROID (CAPACITOR + GRADLE)     " -ForegroundColor Yellow -BackgroundColor DarkBlue
Write-Host "============================================================" -ForegroundColor Cyan

# 1. Detectar IP Wi-Fi / LAN de esta PC (ignorando adaptadores virtuales WSL/Hyper-V/VPN)
$detectorRedScript = Join-Path $root "scripts\detectar_red.js"
$ipLocal = $null
$redNombre = $null
if (Test-Path $detectorRedScript) {
    try {
        $redJson = node "`"$detectorRedScript`"" --sync 2>$null
        if ($redJson) {
            $redInfo = $redJson | ConvertFrom-Json
            $ipLocal = $redInfo.ip
            $redNombre = $redInfo.red
        }
    } catch {
        $ipLocal = $null
    }
}

if ($ipLocal) {
    $env:VITE_API_URL = "http://${ipLocal}:3000/api"
    Write-Host " [OK] Red detectada: $redNombre" -ForegroundColor Green
    Write-Host " [OK] IP embebida en el APK: $env:VITE_API_URL" -ForegroundColor Green
} else {
    Write-Host " [!] No se detectó IP LAN/Wi-Fi; la app usará autodetección de subred al abrir." -ForegroundColor Yellow
}

# 2. Seleccionar JDK 17 (requerido por Gradle / Android Gradle Plugin 8)
if (Test-Path "C:\Program Files\Java\jdk-17") {
    $env:JAVA_HOME = "C:\Program Files\Java\jdk-17"
    $env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
    Write-Host " [OK] Usando JAVA_HOME = $env:JAVA_HOME" -ForegroundColor Green
}

# 3. Asegurar Android SDK en local.properties
$sdkPath = "$env:LOCALAPPDATA\Android\Sdk"
if (Test-Path $sdkPath) {
    $env:ANDROID_HOME = $sdkPath
    $escapedSdk = $sdkPath.Replace("\", "\\").Replace(":", "\:")
    Set-Content -Path (Join-Path $androidDir "local.properties") -Value "sdk.dir=$escapedSdk" -Encoding ASCII
    Write-Host " [OK] Usando ANDROID_HOME = $sdkPath" -ForegroundColor Green
} else {
    Write-Host " [ERROR] No se encontró Android SDK en $sdkPath." -ForegroundColor Red
    exit 1
}

# 4. Compilar Frontend y sincronizar con Android
Write-Host " [1/3] Compilando Frontend React + Vite..." -ForegroundColor Cyan
Push-Location $frontendDir
npm run build
if ($LASTEXITCODE -ne 0) { Pop-Location; exit $LASTEXITCODE }

Write-Host " [2/3] Sincronizando archivos web hacia Capacitor Android..." -ForegroundColor Cyan
npx cap sync android
if ($LASTEXITCODE -ne 0) { Pop-Location; exit $LASTEXITCODE }
Pop-Location

# 5. Compilar APK con Gradle
Write-Host " [3/3] Compilando APK con Gradle (assembleDebug)..." -ForegroundColor Cyan
Push-Location $androidDir
.\gradlew.bat assembleDebug
$gradleExit = $LASTEXITCODE
Pop-Location

if ($gradleExit -ne 0) {
    Write-Host " [ERROR] Falló la compilación de Gradle." -ForegroundColor Red
    exit $gradleExit
}

$apkOrigen = Join-Path $androidDir "app\build\outputs\apk\debug\app-debug.apk"
$apkDestino = Join-Path $root "RezolaAccesos.apk"
Copy-Item $apkOrigen $apkDestino -Force

Write-Host ""
Write-Host "============================================================" -ForegroundColor Green
Write-Host "   [OK] APK GENERADO EXITOSAMENTE                           " -ForegroundColor Black -BackgroundColor Green
Write-Host "============================================================" -ForegroundColor Green
Write-Host " Archivo listo para pasar al celular:" -ForegroundColor White
Write-Host "   -> $apkDestino" -ForegroundColor Yellow
Write-Host ""
